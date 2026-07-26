import { describe, expect, it } from "vitest";
import {
  extractBullets,
  reconstructWithBullets,
  buildBulletUserPrompt,
  buildBulletResultSchema,
  BULLET_SYSTEM_PROMPT,
} from "./bulletExtractor.js";
import { validateStructure } from "./structuralValidator.js";

const TEX = `\\documentclass{article}
\\usepackage{geometry}
\\begin{document}
\\section{Experience}
\\begin{itemize}
\\item[$\\bullet$] Led a team of 5 engineers to deliver a \\$2M project.
\\item Reduced latency by 40\\%,
  spanning multiple services.
\\end{itemize}
\\section{Education}
\\end{document}
`;

describe("extractBullets", () => {
  it("extracts each \\item's text, with or without a [label], joining multi-line content", () => {
    const bullets = extractBullets(TEX);
    expect(bullets).toHaveLength(2);
    expect(bullets[0].prefix).toBe("\\item[$\\bullet$]");
    expect(bullets[0].text).toBe("Led a team of 5 engineers to deliver a \\$2M project.");
    expect(bullets[1].prefix).toBe("\\item");
    expect(bullets[1].text).toBe("Reduced latency by 40\\%, spanning multiple services.");
  });

  it("never includes structural tokens (\\begin/\\end/\\section) in a bullet's span", () => {
    const bullets = extractBullets(TEX);
    for (const b of bullets) {
      expect(b.text).not.toMatch(/\\(begin|end|section)\b/);
    }
  });

  it("correctly finds the full \\item[...] marker when its optional argument contains a NESTED bracket group", () => {
    // Regression case from a real user resume: a custom colored-bullet
    // marker "\item[{\color[RGB]{10,0,254}$\bullet$}]" nests a "[RGB]"
    // bracket group INSIDE the item's own "[...]" argument. A naive
    // "\[[^\]]*\]" regex stops at the first "]" — the inner one closing
    // "[RGB]" — truncating the marker to "\item[{\color[RGB]" and leaking
    // "{10,0,254}$\bullet$}]" into the bullet's "text" as a stray,
    // unbalanced fragment. That fragment then gets discarded the moment
    // the bullet is rewritten, corrupting the marker and unbalancing the
    // document — this is what produced real "N unclosed braces" failures.
    const nestedBracketTex = `\\begin{itemize}
\\item[{\\color[RGB]{10,0,254}$\\bullet$}] \\noindent Support students with programming.
\\end{itemize}
`;
    const bullets = extractBullets(nestedBracketTex);
    expect(bullets).toHaveLength(1);
    expect(bullets[0].prefix).toBe("\\item[{\\color[RGB]{10,0,254}$\\bullet$}]");
    expect(bullets[0].text).toBe("\\noindent Support students with programming.");

    const rewrites = [{ id: 0, text: "Supported students with core CS coursework." }];
    const { tex } = reconstructWithBullets(nestedBracketTex, bullets, rewrites);
    expect(tex).toContain("\\item[{\\color[RGB]{10,0,254}$\\bullet$}] Supported students with core CS coursework.");

    const result = validateStructure(nestedBracketTex, tex);
    expect(result.passed).toBe(true);
    expect(result.issues).toEqual([]);
  });

  it("skips (leaves untouched) a bullet with a nested sub-bullet list, rather than swallowing the nested \\begin/\\item/\\end as prose", () => {
    // Regression case: a bullet followed by an indented sub-list (a common
    // resume pattern — "Led the migration:" with indented sub-points).
    // The old implementation had no nesting awareness: it would swallow
    // the nested \begin{itemize} into this bullet's plain-text "content"
    // (silently deleting that structural token the moment the bullet got
    // rewritten), mistake the nested \item lines for sibling top-level
    // bullets, and lose the true next top-level bullet entirely because
    // the outer listDepth desynced from the nested \end{itemize} it never
    // independently saw. This produced real-world "N unclosed braces"
    // structural-validation failures on resumes with nested bullet lists.
    const nestedTex = `\\begin{itemize}
\\item Led the migration project:
  \\begin{itemize}
  \\item Migrated 12 services
  \\item Reduced downtime by 40\\%
  \\end{itemize}
\\item Mentored two junior engineers.
\\end{itemize}
`;

    const bullets = extractBullets(nestedTex);

    // Only the TRUE second top-level bullet is extracted; the one with
    // the nested list, and the nested sub-bullets themselves, are all
    // left alone.
    expect(bullets).toHaveLength(1);
    expect(bullets[0].text).toBe("Mentored two junior engineers.");
    expect(bullets.some((b) => b.text.includes("\\begin{itemize}"))).toBe(false);
  });

  it("labels each bullet with its nearest preceding heading, distinguishing which role/project it belongs to", () => {
    // Without this, the LLM has no way to know a bullet is under "Teaching
    // Assistant" vs "Data Analyst Intern" vs a named project — needed so
    // BULLET_SYSTEM_PROMPT's generic-role reframing rule has something to
    // judge by, and so it doesn't apply the same latitude everywhere.
    const multiRoleTex = `\\textbf{\\large Teaching Assistant}| \\normalfont{Douglas College} \\hfill {Apr 2026}
\\begin{itemize}
\\item Supported students with programming.
\\end{itemize}
\\textbf{\\large Data Analyst Intern}| \\normalfont{Evoit} \\hfill {Jan 2024}
\\begin{itemize}
\\item Designed ETL pipelines.
\\end{itemize}
`;
    const bullets = extractBullets(multiRoleTex);
    expect(bullets).toHaveLength(2);
    expect(bullets[0].heading).toContain("Teaching Assistant");
    expect(bullets[1].heading).toContain("Data Analyst Intern");
    expect(bullets[0].heading).not.toContain("Data Analyst");
  });

  it("doesn't let trailing spacing/formatting lines between a role heading and \\begin{itemize} overwrite the real heading", () => {
    // Regression case from a real user resume: the role heading line is
    // followed by \vspace{.6mm} and \\[-0.6cm] before \begin{itemize} —
    // both non-list lines, so both used to overwrite lastHeadingText with
    // their bracketed spacing argument ("-0.6cm", ".6mm"), losing "Teaching
    // Assistant" entirely by the time a bullet was reached.
    const texWithSpacingLines = `\\textbf{\\large Teaching Assistant}| \\normalfont{Douglas College} \\hfill {Apr 2026}
\\vspace{.6mm}
\\\\[-0.4cm]
\\\\[-0.6cm]
\\begin{itemize}
\\item Supported students with programming.
\\end{itemize}
`;
    const bullets = extractBullets(texWithSpacingLines);
    expect(bullets).toHaveLength(1);
    expect(bullets[0].heading).toContain("Teaching Assistant");
    expect(bullets[0].heading).not.toMatch(/^-?\.?\d/); // not a bare spacing value like ".6mm" or "-0.6cm"
  });
});

describe("reconstructWithBullets", () => {
  it("splices rewritten text back in place, leaving everything else byte-identical", () => {
    const bullets = extractBullets(TEX);
    const rewrites = [
      { id: 0, text: "Directed a 5-person engineering team on a \\$2M initiative." },
      { id: 1, text: "Cut latency 40\\% across multiple services." },
    ];

    const { tex, fallbackIds } = reconstructWithBullets(TEX, bullets, rewrites);

    expect(fallbackIds).toEqual([]);
    expect(tex).toContain("Directed a 5-person engineering team on a \\$2M initiative.");
    expect(tex).toContain("Cut latency 40\\% across multiple services.");

    // Structure must be provably unaffected by construction.
    const result = validateStructure(TEX, tex);
    expect(result.passed).toBe(true);
    expect(result.issues).toEqual([]);
  });

  it("falls back to the original bullet text when a rewrite has an unbalanced brace", () => {
    const bullets = extractBullets(TEX);
    const rewrites = [
      { id: 0, text: "Directed a 5-person \\textbf{engineering team on a \\$2M initiative." }, // missing closing }
      { id: 1, text: "Cut latency 40\\% across multiple services." },
    ];

    const { tex, fallbackIds } = reconstructWithBullets(TEX, bullets, rewrites);

    expect(fallbackIds).toEqual([0]);
    expect(tex).toContain("Led a team of 5 engineers to deliver a \\$2M project."); // original kept
    expect(tex).toContain("Cut latency 40\\% across multiple services."); // safe rewrite still applied

    const result = validateStructure(TEX, tex);
    expect(result.passed).toBe(true);
  });

  it("falls back to the original bullet text when a rewrite has an orphaned brace (e.g. \\textbf mangled into extbf) — a real observed LLM failure that braceImbalance alone can't catch", () => {
    // The corrupted text is still perfectly brace-balanced (one { and one
    // }), just missing the leading "\t" of "\textbf" — this is exactly
    // why braceImbalance() alone isn't sufficient and hasOrphanedBrace()
    // exists as a second check.
    const bullets = extractBullets(TEX);
    const rewrites = [
      { id: 0, text: "Directed a 5-person extbf{engineering} team on a \\$2M initiative." },
      { id: 1, text: "Cut latency 40\\% across multiple services." },
    ];

    const { tex, fallbackIds } = reconstructWithBullets(TEX, bullets, rewrites);

    expect(fallbackIds).toEqual([0]);
    expect(tex).toContain("Led a team of 5 engineers to deliver a \\$2M project."); // original kept
    expect(tex).not.toContain("extbf");
    expect(validateStructure(TEX, tex).passed).toBe(true);
  });

  it("falls back to the original bullet text when a rewrite has a control-character artifact from an under-escaped LaTeX command with no brace involved (e.g. \\bullet -> backspace + ullet)", () => {
    // hasOrphanedBrace() can't catch this one — there's no "{" at all, so
    // the corruption needs the more general control-character check.
    const bullets = extractBullets(TEX);
    const corrupted = JSON.parse('"Reduced latency $\\bullet$ 40% across services."');
    const rewrites = [
      { id: 0, text: "Directed a 5-person engineering team on a \\$2M initiative." },
      { id: 1, text: corrupted },
    ];

    const { tex, fallbackIds } = reconstructWithBullets(TEX, bullets, rewrites);

    expect(fallbackIds).toEqual([1]);
    expect(tex).toContain("Reduced latency by 40\\%, spanning multiple services."); // original kept
    expect(validateStructure(TEX, tex).passed).toBe(true);
  });

  it("falls back to the original bullet text when a rewrite is missing or empty", () => {
    const bullets = extractBullets(TEX);
    const rewrites = [{ id: 1, text: "Cut latency 40\\% across multiple services." }]; // id 0 missing

    const { tex, fallbackIds } = reconstructWithBullets(TEX, bullets, rewrites);

    expect(fallbackIds).toEqual([0]);
    expect(tex).toContain("Led a team of 5 engineers to deliver a \\$2M project.");
  });

  it("preserves item count and env/section sequence even with all rewrites applied", () => {
    const bullets = extractBullets(TEX);
    const rewrites = bullets.map((b) => ({ id: b.id, text: `Rewritten: ${b.text}` }));
    const { tex } = reconstructWithBullets(TEX, bullets, rewrites);

    expect(extractBullets(tex)).toHaveLength(bullets.length);
    expect(validateStructure(TEX, tex).passed).toBe(true);
  });

  it("round-trips a document with a nested sub-bullet list untouched, with structure fully preserved", () => {
    const nestedTex = `\\documentclass{article}
\\begin{document}
\\begin{itemize}
\\item Led the migration project:
  \\begin{itemize}
  \\item Migrated 12 services
  \\item Reduced downtime by 40\\%
  \\end{itemize}
\\item Mentored two junior engineers.
\\end{itemize}
\\end{document}
`;
    const bullets = extractBullets(nestedTex);
    const rewrites = bullets.map((b) => ({ id: b.id, text: `Rewritten: ${b.text}` }));
    const { tex } = reconstructWithBullets(nestedTex, bullets, rewrites);

    expect(tex).toContain("Migrated 12 services"); // nested content untouched
    expect(tex).toContain("Rewritten: Mentored two junior engineers.");

    const result = validateStructure(nestedTex, tex);
    expect(result.passed).toBe(true);
    expect(result.issues).toEqual([]);
  });
});

describe("BULLET_SYSTEM_PROMPT", () => {
  it("requires \\textbf emphasis to be kept, not just permitted, when the original bullet had it", () => {
    // Regression guard: an earlier wording ("if you're not confident,
    // leave it as plain wording") gave the model an easy, always-safe way
    // to just drop bold formatting entirely, which it did — the model
    // has no way to fail this specific instruction wrong by omission, so
    // this only checks the instruction still reads as a requirement, not
    // that a future wording tweak preserves this exact phrase.
    expect(BULLET_SYSTEM_PROMPT).toMatch(/MUST also contain exactly one/i);
    expect(BULLET_SYSTEM_PROMPT).not.toMatch(/if you're not confident/i);
  });

  it("permits substituting a different subject/technology for broad, subject-flexible roles like Teaching Assistant or Open Source Contributor", () => {
    expect(BULLET_SYSTEM_PROMPT).toMatch(/Teaching Assistant/);
    expect(BULLET_SYSTEM_PROMPT).toMatch(/Open-Source Contributor|Open Source Contributor/);
    expect(BULLET_SYSTEM_PROMPT).toMatch(/you may substitute a DIFFERENT specific/i);
  });

  it("discourages defaulting to a barely-reworded, near-identical rewrite across different job descriptions", () => {
    expect(BULLET_SYSTEM_PROMPT).toMatch(/do not default to a lightly-reworded/i);
  });
});

describe("buildBulletUserPrompt", () => {
  it("includes each bullet's section label so the LLM can judge whether the generic-role rule applies", () => {
    const bullets = [
      { id: 0, text: "Supported students.", heading: "Teaching Assistant, Douglas College", maxLines: 1 },
      { id: 1, text: "Designed ETL pipelines.", heading: "Data Analyst Intern, Evoit", maxLines: 1 },
    ];
    const prompt = buildBulletUserPrompt(bullets, "Looking for a data analyst.");
    expect(prompt).toContain("[section: Teaching Assistant, Douglas College]");
    expect(prompt).toContain("[section: Data Analyst Intern, Evoit]");
  });

  it("falls back to a placeholder label when a bullet has no heading", () => {
    const bullets = [{ id: 0, text: "Supported students.", heading: "", maxLines: 1 }];
    const prompt = buildBulletUserPrompt(bullets, "Job description.");
    expect(prompt).toContain("[section: unknown]");
  });
});

describe("buildBulletResultSchema", () => {
  it("pins the bullets array to exactly the given count via minItems/maxItems", () => {
    // Regression case: an unconstrained array schema lets the model's
    // response omit or duplicate ids despite the prompt's "cover every id
    // given" instruction — schema-constrained decoding only enforces each
    // ITEM's shape, never the array's length, so a short response still
    // validated fine and only got caught after the fact, forcing an
    // unnecessary (and riskier) fall back to the full-document pass.
    const schema = buildBulletResultSchema(7);
    expect(schema.properties.bullets.minItems).toBe(7);
    expect(schema.properties.bullets.maxItems).toBe(7);
  });
});
