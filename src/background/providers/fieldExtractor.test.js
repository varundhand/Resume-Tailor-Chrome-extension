import { describe, expect, it } from "vitest";
import {
  extractHeaderLine,
  resolveHeaderText,
  buildHeaderReplacement,
  extractSkillRows,
  resolveSkillRowText,
  buildSkillRowReplacement,
  extractSummary,
  resolveSummaryText,
  buildSummaryReplacement,
  applyFieldReplacements,
  FIELDS_SYSTEM_PROMPT,
  buildFieldsResultSchema,
} from "./fieldExtractor.js";
import { validateStructure } from "./structuralValidator.js";

const FULL_TEX = `\\documentclass{article}
\\usepackage{geometry}
\\begin{document}
FULL STACK DEVELOPER $|$ REACT $\\cdot$ NODE.JS
\\section{Summary}
Experienced engineer who builds reliable systems.
\\section{Technical Skills}
\\begin{tabular}{ll}
\\textbf{Languages} & Python, Java \\\\
\\textbf{Frontend} & React, Vue \\\\
\\end{tabular}
\\section{Experience}
\\begin{itemize}
\\item Built things.
\\end{itemize}
\\end{document}
`;

const NO_FIELDS_TEX = `\\documentclass{article}
\\begin{document}
Jordan Candidate
\\section{Experience}
\\begin{itemize}
\\item Built things.
\\end{itemize}
\\end{document}
`;

describe("extractHeaderLine", () => {
  it("finds the header title/tech-stack line by its $|$ delimiter", () => {
    const header = extractHeaderLine(FULL_TEX);
    expect(header).not.toBeNull();
    expect(header.text).toBe("FULL STACK DEVELOPER $|$ REACT $\\cdot$ NODE.JS");
  });

  it("returns null when no line contains the $|$ delimiter", () => {
    expect(extractHeaderLine(NO_FIELDS_TEX)).toBeNull();
  });

  it("splits off a trailing \\\\ line break (plus anything after it) as an immutable suffix, not part of the editable text", () => {
    // Regression case from a real user resume: the header line ends in
    // "...REST APIs\\ \vspace{1pt}" — the whole line used to be sent to
    // the LLM as "rewritable," and it silently dropped the "\\" while
    // retargeting the title, merging the header onto the SAME line as the
    // contact-info icons that follow it instead of getting its own line.
    const texWithTrailingBreak = FULL_TEX.replace(
      "FULL STACK DEVELOPER $|$ REACT $\\cdot$ NODE.JS",
      "SOFTWARE ENGINEER $|$ FULL STACK $\\cdot$ REACT $\\cdot$ NODE.JS\\\\ \\vspace{1pt}",
    );
    const header = extractHeaderLine(texWithTrailingBreak);
    expect(header.text).toBe("SOFTWARE ENGINEER $|$ FULL STACK $\\cdot$ REACT $\\cdot$ NODE.JS");
    expect(header.suffix).toBe(" \\\\ \\vspace{1pt}");
  });

  it("leaves suffix empty when there's no trailing line break", () => {
    const header = extractHeaderLine(FULL_TEX);
    expect(header.suffix).toBe("");
  });
});

describe("resolveHeaderText / buildHeaderReplacement", () => {
  const header = extractHeaderLine(FULL_TEX);

  it("accepts a balanced candidate and splices it in place", () => {
    const { finalText, usedFallback } = resolveHeaderText(header, "BACKEND ENGINEER $|$ NODE.JS $\\cdot$ REACT");
    expect(usedFallback).toBe(false);
    const replacement = buildHeaderReplacement(header, finalText);
    const tex = applyFieldReplacements(FULL_TEX, [replacement]);
    expect(tex).toContain("BACKEND ENGINEER $|$ NODE.JS $\\cdot$ REACT");
    expect(validateStructure(FULL_TEX, tex).passed).toBe(true);
  });

  it("falls back to the original text when the candidate has an odd number of $", () => {
    const { finalText, usedFallback } = resolveHeaderText(header, "BACKEND ENGINEER $|$ NODE.JS $\\cdot REACT");
    expect(usedFallback).toBe(true);
    expect(finalText).toBe(header.text);
  });

  it("falls back to the original text when the candidate has an unbalanced brace", () => {
    const { finalText, usedFallback } = resolveHeaderText(header, "\\textbf{BACKEND ENGINEER $|$ NODE.JS");
    expect(usedFallback).toBe(true);
    expect(finalText).toBe(header.text);
  });

  it("falls back to the original text when the candidate is meaningfully longer than the original — the header line doesn't wrap, so a longer rewrite would overflow the page margin", () => {
    // header.text is 47 chars; pad well past the small growth tolerance.
    const tooLong = `${header.text} AND ALSO SOME EXTRA TECHNOLOGIES THAT MAKE THIS MUCH LONGER`;
    const { finalText, usedFallback } = resolveHeaderText(header, tooLong);
    expect(usedFallback).toBe(true);
    expect(finalText).toBe(header.text);
  });

  it("accepts a candidate that's shorter than or about the same length as the original", () => {
    const shorter = "BACKEND ENGINEER $|$ NODE.JS";
    expect(shorter.length).toBeLessThan(header.text.length);
    const { finalText, usedFallback } = resolveHeaderText(header, shorter);
    expect(usedFallback).toBe(false);
    expect(finalText).toBe(shorter);
  });

  it("falls back to the original text when the candidate has an orphaned brace (e.g. \\textbf mangled into extbf)", () => {
    const { finalText, usedFallback } = resolveHeaderText(header, "BACKEND extbf{ENGINEER} $|$ NODE.JS");
    expect(usedFallback).toBe(true);
    expect(finalText).toBe(header.text);
  });

  it("falls back to the original text when the candidate has a control-character artifact — reproduces the exact real-world bug: \\bullet substituted for \\cdot and then under-escaped into a backspace + 'ullet'", () => {
    // The reported production bug: "DATA ANALYST $|$ SQL $ullet$ PYTHON
    // $ullet$ AZURE ..." — every "$\bullet$" the model used in place of
    // the original "$\cdot$" delimiter came back missing its leading
    // "\b" because JSON.parse reads a raw, under-escaped "\b" as a
    // backspace escape.
    const corrupted = JSON.parse('"DATA ANALYST $|$ SQL $\\bullet$ PYTHON $\\bullet$ AZURE"');
    const { finalText, usedFallback } = resolveHeaderText(header, corrupted);
    expect(usedFallback).toBe(true);
    expect(finalText).toBe(header.text);
  });

  it("keeps the trailing \\\\ line-break suffix intact through a full rewrite, even though the LLM candidate never mentions it", () => {
    // The exact production bug: the LLM's candidate is a clean rewrite of
    // just the title/tech-stack text — it has no idea a "\\" needs to
    // survive, because the suffix was never part of what it was given.
    const texWithTrailingBreak = FULL_TEX.replace(
      "FULL STACK DEVELOPER $|$ REACT $\\cdot$ NODE.JS",
      "SOFTWARE ENGINEER $|$ FULL STACK $\\cdot$ REACT $\\cdot$ NODE.JS\\\\ \\vspace{1pt}",
    );
    const headerWithBreak = extractHeaderLine(texWithTrailingBreak);
    const { finalText } = resolveHeaderText(headerWithBreak, "FRONTEND DEVELOPER $|$ REACT $\\cdot$ REDUX");
    const replacement = buildHeaderReplacement(headerWithBreak, finalText);
    const tex = applyFieldReplacements(texWithTrailingBreak, [replacement]);

    expect(tex).toContain("FRONTEND DEVELOPER $|$ REACT $\\cdot$ REDUX \\\\ \\vspace{1pt}");
    expect(validateStructure(texWithTrailingBreak, tex).passed).toBe(true);
  });
});

describe("extractSkillRows", () => {
  it("extracts each single-line, two-column row inside the first tabular block", () => {
    const rows = extractSkillRows(FULL_TEX);
    expect(rows).toHaveLength(2);
    expect(rows[0].text).toBe("Python, Java");
    expect(rows[1].text).toBe("React, Vue");
    expect(rows[0].prefix).toBe("\\textbf{Languages} & ");
  });

  it("returns [] when there's no tabular block", () => {
    expect(extractSkillRows(NO_FIELDS_TEX)).toEqual([]);
  });

  it("finds the SKILLS tabular, not an earlier unrelated one (e.g. an Education table), by scoping to a section labeled skills", () => {
    // Regression case from a real user resume: an Education table (3+
    // columns) appears BEFORE the Technical Skills table. The old
    // implementation always used "the first tabular in the whole
    // document" — which was the Education table — so it never even
    // looked at the real skills table.
    const texWithEducationTableFirst = `\\documentclass{article}
\\begin{document}
\\section{Education}
\\begin{tabular}{lll}
Computer Science & State University & 2020 \\\\
\\end{tabular}
\\section{Technical Skills}
\\begin{tabular}{ll}
\\textbf{Languages} & Python, Java \\\\
\\end{tabular}
\\end{document}
`;
    const rows = extractSkillRows(texWithEducationTableFirst);
    expect(rows).toHaveLength(1);
    expect(rows[0].text).toBe("Python, Java");
  });

  it("finds the skills section even when its \\section title has a NESTED brace group (a styled heading)", () => {
    // Regression case: "\section*{{\LARGE \color{myblue}Technical
    // Skills}\xfilll[0pt]{0.5pt}}" — a naive `\{([^}]*)\}` regex for the
    // section label truncates at the first "}", which closes
    // "{myblue}", and never sees "Technical Skills" at all.
    const styledHeadingTex = `\\documentclass{article}
\\begin{document}
\\section*{{\\LARGE \\color{myblue}Technical Skills}\\xfilll[0pt]{0.5pt}}
\\begin{tabular}{ll}
\\textbf{Languages} & Python, Java \\\\
\\end{tabular}
\\end{document}
`;
    const rows = extractSkillRows(styledHeadingTex);
    expect(rows).toHaveLength(1);
    expect(rows[0].text).toBe("Python, Java");
  });

  it("splits at the first UNESCAPED &, not an escaped \\& inside the category name", () => {
    // Regression case: "\textbf{Testing \& Quality} & Unit Testing, ..." —
    // a naive split lands on the escaped "\&" inside the category name
    // (a very common category style: "X & Y"), corrupting where the
    // immutable prefix ends and the editable content begins.
    const texWithAmpersandCategory = `\\documentclass{article}
\\begin{document}
\\section{Technical Skills}
\\begin{tabular}{ll}
\\textbf{Testing \\& Quality} & Unit Testing, TDD, Jest \\\\
\\end{tabular}
\\end{document}
`;
    const rows = extractSkillRows(texWithAmpersandCategory);
    expect(rows).toHaveLength(1);
    expect(rows[0].prefix).toBe("\\textbf{Testing \\& Quality} & ");
    expect(rows[0].text).toBe("Unit Testing, TDD, Jest");
  });

  it("extracts the LAST row even when it omits the trailing \\\\ row terminator", () => {
    const texWithNoTrailingBreak = `\\documentclass{article}
\\begin{document}
\\section{Technical Skills}
\\begin{tabular}{ll}
\\textbf{Languages} & Python, Java \\\\
\\textbf{Tools} & Jira, Figma
\\end{tabular}
\\end{document}
`;
    const rows = extractSkillRows(texWithNoTrailingBreak);
    expect(rows).toHaveLength(2);
    expect(rows[1].text).toBe("Jira, Figma");
    expect(rows[1].suffix).toBe("");
  });
});

describe("resolveSkillRowText / buildSkillRowReplacement", () => {
  const rows = extractSkillRows(FULL_TEX);

  it("accepts a clean candidate and splices it in place, keeping the category untouched", () => {
    const { finalText, usedFallback } = resolveSkillRowText(rows[0], "Python, Go");
    expect(usedFallback).toBe(false);
    const replacement = buildSkillRowReplacement(rows[0], finalText);
    const tex = applyFieldReplacements(FULL_TEX, [replacement]);
    expect(tex).toContain("\\textbf{Languages} & Python, Go \\\\");
    expect(validateStructure(FULL_TEX, tex).passed).toBe(true);
  });

  it("falls back to the original row when the candidate introduces a literal &", () => {
    const { finalText, usedFallback } = resolveSkillRowText(rows[0], "Python & Go");
    expect(usedFallback).toBe(true);
    expect(finalText).toBe("Python, Java");
  });

  it("falls back to the original row when the candidate has an unbalanced brace", () => {
    const { finalText, usedFallback } = resolveSkillRowText(rows[0], "\\textbf{Python, Go");
    expect(usedFallback).toBe(true);
    expect(finalText).toBe("Python, Java");
  });

  it("falls back to the original row when the candidate has an orphaned brace (e.g. \\textbf mangled into extbf)", () => {
    const { finalText, usedFallback } = resolveSkillRowText(rows[0], "extbf{Python}, Go");
    expect(usedFallback).toBe(true);
    expect(finalText).toBe("Python, Java");
  });

  it("falls back to the original row when the candidate is meaningfully longer — a table cell doesn't wrap, so a longer rewrite runs past the page margin", () => {
    // Regression case from a real user screenshot: a "Full Stack" skills
    // row ran off the right edge of the page. rows[0].text is "Python,
    // Java" (12 chars); pad well past the small growth tolerance.
    const tooLong = "Python, Java, TypeScript, JavaScript, Go, Rust, C++, Kotlin, Swift";
    const { finalText, usedFallback } = resolveSkillRowText(rows[0], tooLong);
    expect(usedFallback).toBe(true);
    expect(finalText).toBe("Python, Java");
  });

  it("accepts a candidate that's shorter than or about the same length as the original", () => {
    const { finalText, usedFallback } = resolveSkillRowText(rows[0], "Python, Go");
    expect(usedFallback).toBe(false);
    expect(finalText).toBe("Python, Go");
  });

  it("reproduces the real overflow: a same-length reorder is accepted, but swapping in a longer stack of technologies is rejected and the original (working) row is kept", () => {
    // The exact row from the screenshot: original had 9 comma-separated
    // items ending in "...Vite, Webpack"; the tailored version swapped a
    // couple of entries for job-relevant ones but ran the same length —
    // which was ALREADY at the page's right margin. This shows the safety
    // net's actual boundary: same-length-or-shorter is let through (it
    // can't be less safe than the original, which is known to have
    // rendered), longer is rejected outright.
    const fullStackRow = {
      id: 0,
      startLine: 0,
      endLine: 1,
      prefix: "\\textbf{Full Stack} & ",
      suffix: " \\\\",
      text: "React, Next.js, Node.js, Express.js, Redux Toolkit, CSS3, Tailwind, REST APIs, Vite, Webpack",
    };
    const sameLength =
      "React, Next.js, Node.js, NestJS, ReactQuery/TanStack Query, REST APIs, Tailwind, Vite, Webpack";
    const longer = `${fullStackRow.text}, GraphQL, Docker, Kubernetes`;

    const sameLengthResult = resolveSkillRowText(fullStackRow, sameLength);
    expect(sameLengthResult.usedFallback).toBe(false);

    const longerResult = resolveSkillRowText(fullStackRow, longer);
    expect(longerResult.usedFallback).toBe(true);
    expect(longerResult.finalText).toBe(fullStackRow.text);
  });
});

describe("extractSummary", () => {
  it("finds the paragraph under a Summary/Objective/Profile section", () => {
    const summary = extractSummary(FULL_TEX);
    expect(summary).not.toBeNull();
    expect(summary.text).toBe("Experienced engineer who builds reliable systems.");
  });

  it("returns null when there's no summary/objective/profile section", () => {
    expect(extractSummary(NO_FIELDS_TEX)).toBeNull();
  });

  it("finds the summary section even when its \\section title has a NESTED brace group (a styled heading)", () => {
    const styledHeadingTex = `\\documentclass{article}
\\begin{document}
\\section*{{\\LARGE \\color{myblue}Profile}\\xfilll[0pt]{0.5pt}}
Backend-focused engineer who ships reliable systems.
\\section{Experience}
\\end{document}
`;
    const summary = extractSummary(styledHeadingTex);
    expect(summary).not.toBeNull();
    expect(summary.text).toBe("Backend-focused engineer who ships reliable systems.");
  });
});

describe("resolveSummaryText / buildSummaryReplacement", () => {
  const summary = extractSummary(FULL_TEX);

  it("accepts a balanced candidate and splices it in place", () => {
    const { finalText, usedFallback } = resolveSummaryText(summary, "Backend-focused engineer who ships reliable APIs.");
    expect(usedFallback).toBe(false);
    const replacement = buildSummaryReplacement(summary, finalText);
    const tex = applyFieldReplacements(FULL_TEX, [replacement]);
    expect(tex).toContain("Backend-focused engineer who ships reliable APIs.");
    expect(validateStructure(FULL_TEX, tex).passed).toBe(true);
  });

  it("falls back to the original text when the candidate has an unbalanced brace", () => {
    const { finalText, usedFallback } = resolveSummaryText(summary, "\\textbf{Backend-focused engineer.");
    expect(usedFallback).toBe(true);
    expect(finalText).toBe(summary.text);
  });

  it("falls back to the original text when the candidate has an orphaned brace (e.g. \\textbf mangled into extbf)", () => {
    const { finalText, usedFallback } = resolveSummaryText(summary, "extbf{Backend-focused} engineer.");
    expect(usedFallback).toBe(true);
    expect(finalText).toBe(summary.text);
  });
});

describe("applyFieldReplacements", () => {
  it("applies header, skill row, and summary replacements together without corrupting each other's line offsets", () => {
    const header = extractHeaderLine(FULL_TEX);
    const rows = extractSkillRows(FULL_TEX);
    const summary = extractSummary(FULL_TEX);

    const replacements = [
      buildHeaderReplacement(header, "BACKEND ENGINEER $|$ NODE.JS $\\cdot$ REACT"),
      buildSkillRowReplacement(rows[0], "Python, Go"),
      buildSkillRowReplacement(rows[1], "React, Next.js"),
      buildSummaryReplacement(summary, "Backend-focused engineer who ships reliable APIs."),
    ];
    const tex = applyFieldReplacements(FULL_TEX, replacements);

    expect(tex).toContain("BACKEND ENGINEER $|$ NODE.JS $\\cdot$ REACT");
    expect(tex).toContain("\\textbf{Languages} & Python, Go \\\\");
    expect(tex).toContain("\\textbf{Frontend} & React, Next.js \\\\");
    expect(tex).toContain("Backend-focused engineer who ships reliable APIs.");
    expect(tex).toContain("\\item Built things."); // untouched

    const result = validateStructure(FULL_TEX, tex);
    expect(result.passed).toBe(true);
    expect(result.issues).toEqual([]);
  });

  it("keeps replacements positionally correct even when one of them changes the document's line count", () => {
    // A multi-line source summary collapses to a single output line —
    // this shifts every line number below it. Applying the skills-table
    // replacement (which comes AFTER the summary in the source) together
    // in one batch, sorted bottom-to-top, must not let that shift corrupt
    // where the skills-table replacement lands.
    const texWithWrappedSummary = FULL_TEX.replace(
      "Experienced engineer who builds reliable systems.",
      "Experienced engineer\nwho builds reliable systems.",
    );

    const header = extractHeaderLine(texWithWrappedSummary);
    const rows = extractSkillRows(texWithWrappedSummary);
    const summary = extractSummary(texWithWrappedSummary);
    expect(summary.endLine - summary.startLine).toBe(2); // spans 2 source lines

    const replacements = [
      buildHeaderReplacement(header, "BACKEND ENGINEER $|$ NODE.JS $\\cdot$ REACT"),
      buildSkillRowReplacement(rows[0], "Python, Go"),
      buildSkillRowReplacement(rows[1], "React, Next.js"),
      buildSummaryReplacement(summary, "Backend-focused engineer."),
    ];
    const tex = applyFieldReplacements(texWithWrappedSummary, replacements);

    expect(tex).toContain("BACKEND ENGINEER $|$ NODE.JS $\\cdot$ REACT");
    expect(tex).toContain("Backend-focused engineer.");
    expect(tex).toContain("\\textbf{Languages} & Python, Go \\\\");
    expect(tex).toContain("\\textbf{Frontend} & React, Next.js \\\\");
    expect(tex).toContain("\\item Built things.");

    const result = validateStructure(FULL_TEX, tex);
    expect(result.passed).toBe(true);
  });
});

describe("FIELDS_SYSTEM_PROMPT", () => {
  it("requires the rewritten header to match the original's ALL CAPS casing, and the co-op-stripping example is explicit", () => {
    expect(FIELDS_SYSTEM_PROMPT).toMatch(/ALL CAPS/);
    expect(FIELDS_SYSTEM_PROMPT).toMatch(/Software Development Co-op/i);
    expect(FIELDS_SYSTEM_PROMPT).toMatch(/SOFTWARE DEVELOPER/);
  });

  it("forbids substituting a different delimiter symbol (e.g. \\bullet in place of \\cdot)", () => {
    expect(FIELDS_SYSTEM_PROMPT).toMatch(/never substitute a different symbol/i);
    expect(FIELDS_SYSTEM_PROMPT).toContain("\\bullet");
  });
});

describe("buildFieldsResultSchema", () => {
  it("never sets maxItems, and minItems is only ever 0 or 1 — Anthropic's structured-output schema rejects anything else with a 400", () => {
    // Regression case: an earlier version pinned minItems/maxItems on
    // skillRows to the exact row count. Anthropic's structured-output
    // schema subset doesn't support maxItems at all, and only supports
    // minItems of 0 or 1 — for any resume with more than one skill row,
    // that schema was invalid, and EVERY rewriteFields call was silently
    // rejected with a 400 error, falling back to the full-document pass
    // for the entire resume on every single request.
    const manyRows = buildFieldsResultSchema(5);
    expect(manyRows.properties.skillRows.minItems).toBe(1);
    expect(manyRows.properties.skillRows.maxItems).toBeUndefined();

    const noRows = buildFieldsResultSchema(0);
    expect(noRows.properties.skillRows.minItems).toBe(0);
    expect(noRows.properties.skillRows.maxItems).toBeUndefined();

    // header/summary stay plain, unconstrained strings — not arrays.
    expect(manyRows.properties.header).toEqual({ type: "string" });
    expect(manyRows.properties.summary).toEqual({ type: "string" });
  });
});
