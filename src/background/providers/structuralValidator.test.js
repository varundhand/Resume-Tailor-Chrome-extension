import { describe, expect, it } from "vitest";
import {
  advisoryFactCheck,
  buildCorrectiveInstruction,
  validateStructure,
  hasControlCharacterArtifact,
} from "./structuralValidator.js";

const BASE_TEX = `\\documentclass[11pt]{article}
\\usepackage{geometry}
\\usepackage{enumitem}
\\begin{document}
\\section{Experience}
\\begin{itemize}
\\item Led a team of 5 engineers to deliver a $2M project.
\\item Reduced latency by 40%.
\\end{itemize}
\\section{Education}
\\end{document}
`;

describe("validateStructure", () => {
  it("passes on a literal no-op (output identical to input), even when the base document's own brace balance isn't exactly zero", () => {
    // Regression case from a real user resume: a spacing macro used as
    // "\hfill{{\href{URL}{\underline{Project Link} }} " (one section
    // heading style, repeated per project) leaves the RAW document with a
    // non-zero brace count by this scanner's count, despite compiling
    // fine for the user. Comparing the OUTPUT's balance against an
    // absolute zero — rather than against the INPUT's own balance — meant
    // this template could never pass validation even with ZERO edits,
    // which can never be correct: a no-op must always validate.
    const quirkyBaseline = BASE_TEX.replace(
      "\\section{Education}",
      "\\hfill{{\\href{https://example.com}{\\underline{Link} }} \n\\section{Education}",
    );
    const result = validateStructure(quirkyBaseline, quirkyBaseline);
    expect(result.passed).toBe(true);
    expect(result.issues).toEqual([]);
  });

  it("still fails when an edit introduces NEW unclosed braces beyond whatever the input's own baseline already had", () => {
    const quirkyBaseline = BASE_TEX.replace(
      "\\section{Education}",
      "\\hfill{{\\href{https://example.com}{\\underline{Link} }} \n\\section{Education}",
    );
    const output = quirkyBaseline.replace("Reduced latency by 40%.", "Reduced \\textbf{latency by 40%.");
    const result = validateStructure(quirkyBaseline, output);
    expect(result.passed).toBe(false);
    expect(result.issues.some((i) => i.includes("more unclosed brace"))).toBe(true);
  });

  it("passes when only bullet text changes", () => {
    const output = BASE_TEX
      .replace("Led a team of 5 engineers to deliver a $2M project.", "Directed a 5-person engineering team on a $2M initiative.")
      .replace("Reduced latency by 40%.", "Cut system latency by 40% through targeted optimization.");

    const result = validateStructure(BASE_TEX, output);
    expect(result.passed).toBe(true);
    expect(result.issues).toEqual([]);
  });

  it("fails when a \\usepackage line is dropped", () => {
    const output = BASE_TEX.replace("\\usepackage{enumitem}\n", "");
    const result = validateStructure(BASE_TEX, output);
    expect(result.passed).toBe(false);
    expect(result.issues.some((i) => i.includes("Protected command count changed"))).toBe(true);
  });

  it("does not flag a \\usepackage whose [opts]{arg} was joined onto one line from a wrapped source", () => {
    // Real bug this reproduces: a base resume with \usepackage and its
    // argument split across two source lines (valid LaTeX — an
    // intra-paragraph newline is just whitespace to TeX) got flagged as
    // "changed" when the LLM naturally reformatted it onto one line.
    const wrapped = BASE_TEX.replace("\\usepackage{geometry}", "\\usepackage\n[utf8]{inputenc}");
    const joined = wrapped.replace("\\usepackage\n[utf8]{inputenc}", "\\usepackage[utf8]{inputenc}");
    const result = validateStructure(wrapped, joined);
    expect(result.passed).toBe(true);
    expect(result.issues).toEqual([]);
  });

  it("still fails when a joined-looking \\usepackage actually has a different argument", () => {
    const wrapped = BASE_TEX.replace("\\usepackage{geometry}", "\\usepackage\n[utf8]{inputenc}");
    const changed = wrapped.replace("\\usepackage\n[utf8]{inputenc}", "\\usepackage[latin1]{inputenc}");
    const result = validateStructure(wrapped, changed);
    expect(result.passed).toBe(false);
    expect(result.issues.some((i) => i.includes("Protected command #"))).toBe(true);
  });

  it("does not flag a \\usepackage whose arguments are separated from the command by a commented-out alternative", () => {
    // Regression case from a real user resume: "\usepackage\n%[ansinew]\n
    // [utf8]\n{inputenc}" — a commented-out alternative encoding sitting
    // between the command and its real arguments. TeX treats an unescaped
    // "%" as consuming the rest of its line (including the newline),
    // exactly like whitespace — so this is semantically IDENTICAL to
    // "\usepackage[utf8]{inputenc}", and an output that reflows it onto
    // one line (dropping the now-pointless comment) must not be flagged
    // as a changed declaration.
    const withComment = BASE_TEX.replace(
      "\\usepackage{geometry}",
      "\\usepackage\n%[ansinew]\n[utf8]\n{inputenc}",
    );
    const reflowed = withComment.replace("\\usepackage\n%[ansinew]\n[utf8]\n{inputenc}", "\\usepackage[utf8]{inputenc}");
    const result = validateStructure(withComment, reflowed);
    expect(result.passed).toBe(true);
    expect(result.issues).toEqual([]);
  });

  it("still fails when the arguments after a commented-out alternative actually differ", () => {
    const withComment = BASE_TEX.replace(
      "\\usepackage{geometry}",
      "\\usepackage\n%[ansinew]\n[utf8]\n{inputenc}",
    );
    const changed = withComment.replace("\\usepackage\n%[ansinew]\n[utf8]\n{inputenc}", "\\usepackage[latin1]{inputenc}");
    const result = validateStructure(withComment, changed);
    expect(result.passed).toBe(false);
    expect(result.issues.some((i) => i.includes("Protected command #"))).toBe(true);
  });

  it("fails when \\documentclass options change", () => {
    const output = BASE_TEX.replace("\\documentclass[11pt]{article}", "\\documentclass[12pt]{article}");
    const result = validateStructure(BASE_TEX, output);
    expect(result.passed).toBe(false);
  });

  it("fails when a \\definecolor declaration's spec is changed", () => {
    const withColor = BASE_TEX.replace(
      "\\usepackage{enumitem}\n",
      "\\usepackage{enumitem}\n\\definecolor{accent}{RGB}{0,102,204}\n",
    );
    const output = withColor.replace("\\definecolor{accent}{RGB}{0,102,204}", "\\definecolor{accent}{RGB}{204,102,0}");
    const result = validateStructure(withColor, output);
    expect(result.passed).toBe(false);
    expect(result.issues.some((i) => i.includes("Protected command #"))).toBe(true);
  });

  it("fails when a section is renamed", () => {
    const output = BASE_TEX.replace("\\section{Education}", "\\section{Academic Background}");
    const result = validateStructure(BASE_TEX, output);
    expect(result.passed).toBe(false);
    expect(result.issues.some((i) => i.includes("Section label sequence changed"))).toBe(true);
  });

  it("fails when an environment is not closed (begin/end drift)", () => {
    const output = BASE_TEX.replace("\\end{itemize}\n", "");
    const result = validateStructure(BASE_TEX, output);
    expect(result.passed).toBe(false);
    expect(result.issues.some((i) => i.includes("Environment"))).toBe(true);
  });

  it("catches an adversarial rewrite that invents a new employer/section while keeping macros intact", () => {
    const adversarial = BASE_TEX.replace(
      "\\section{Experience}",
      "\\section{Experience}\n\\section{Awards}",
    );
    const result = validateStructure(BASE_TEX, adversarial);
    expect(result.passed).toBe(false);
  });

  it("fails when the output has an unclosed brace, even if structure otherwise matches", () => {
    // Mirrors the real failure this catches: an LLM rewrite that opens
    // \textsc{{\textbf{...} in a skills table and never closes the extra
    // brace — pdflatex fails with "Runaway argument" / "File ended while
    // scanning use of \@argdef" and produces no PDF at all.
    const output = BASE_TEX.replace(
      "Led a team of 5 engineers to deliver a $2M project.",
      "Led a team of {5 engineers to deliver a $2M project.",
    );
    const result = validateStructure(BASE_TEX, output);
    expect(result.passed).toBe(false);
    expect(result.issues.some((i) => i.includes("unclosed brace"))).toBe(true);
  });

  it("fails when the output has an extra closing brace", () => {
    const output = BASE_TEX.replace("Reduced latency by 40%.", "Reduced latency by 40%}.");
    const result = validateStructure(BASE_TEX, output);
    expect(result.passed).toBe(false);
    expect(result.issues.some((i) => i.includes("extra closing brace"))).toBe(true);
  });

  it("ignores escaped literal braces (\\{ \\}) when checking balance", () => {
    const output = BASE_TEX.replace("Reduced latency by 40%.", "Reduced latency by 40\\% \\{on average\\}.");
    const result = validateStructure(BASE_TEX, output);
    expect(result.issues.some((i) => i.includes("brace"))).toBe(false);
  });

  it("fails when a bullet is deleted from inside a preserved itemize block", () => {
    // Regression case: the itemize \begin/\end pair survives (so
    // envSequence looks identical) but a bullet was quietly dropped from
    // inside it — envSequence alone can't catch this.
    const output = BASE_TEX.replace("\\item Reduced latency by 40%.\n", "");
    const result = validateStructure(BASE_TEX, output);
    expect(result.passed).toBe(false);
    expect(result.issues.some((i) => i.includes("Bullet item count changed"))).toBe(true);
  });

  it("fails when a bullet is added inside a preserved itemize block", () => {
    const output = BASE_TEX.replace(
      "\\item Reduced latency by 40%.\n",
      "\\item Reduced latency by 40%.\n\\item Shipped a new feature.\n",
    );
    const result = validateStructure(BASE_TEX, output);
    expect(result.passed).toBe(false);
    expect(result.issues.some((i) => i.includes("Bullet item count changed"))).toBe(true);
  });

  it("does not miscount a real grouping brace that follows a \\\\ line break", () => {
    // Real bug this reproduces: resumes use \\ constantly for line breaks.
    // A naive "preceded by one backslash = escaped" check treats the {
    // right after \\ as escaped too (wrong — \\ is a complete, separate
    // command; the { after it is an ordinary grouping brace), which threw
    // off the balance count on real resumes and produced false rejections.
    const output = BASE_TEX.replace(
      "\\section{Experience}",
      "\\section{Experience}\nJordan Candidate \\\\\n{\\small jordan@example.com}",
    );
    const result = validateStructure(BASE_TEX, output);
    expect(result.issues.some((i) => i.includes("brace"))).toBe(false);
  });
});

describe("buildCorrectiveInstruction", () => {
  it("includes each issue in the corrective prompt", () => {
    const instruction = buildCorrectiveInstruction(["issue one", "issue two"]);
    expect(instruction).toContain("issue one");
    expect(instruction).toContain("issue two");
  });
});

describe("advisoryFactCheck", () => {
  it("does not flag numbers present in the source", () => {
    const output = BASE_TEX.replace("Reduced latency by 40%.", "Achieved a 40% reduction in latency.");
    const warnings = advisoryFactCheck(BASE_TEX, "", output);
    expect(warnings).toEqual([]);
  });

  it("flags a fabricated metric not present in source or job description", () => {
    const output = BASE_TEX.replace("$2M project", "$2M project, boosting revenue by 250%");
    const warnings = advisoryFactCheck(BASE_TEX, "", output);
    expect(warnings.some((w) => w.includes("250%"))).toBe(true);
  });

  it("does not flag a number that came from the job description", () => {
    const output = BASE_TEX.replace("40%", "40% and targeting the role's 3 years requirement");
    const warnings = advisoryFactCheck(BASE_TEX, "3 years of experience required", output);
    expect(warnings.some((w) => w.includes("3 years"))).toBe(false);
  });
});

describe("hasControlCharacterArtifact", () => {
  it("detects the exact real-world corruption: an under-escaped \\bullet parsed as JSON, eating the leading \\b as a backspace escape", () => {
    // Reproduces the actual failure: the model emits a raw single
    // backslash before "bullet" in JSON output. "\b" is the JSON escape
    // for backspace, so JSON.parse silently consumes it instead of
    // producing a literal backslash — this is exactly what JSON.parse
    // does to that raw text; not a hand-crafted string.
    const parsed = JSON.parse('"DATA ANALYST $|$ SQL $\\bullet$ PYTHON"');
    expect(parsed).toBe("DATA ANALYST $|$ SQL $\bullet$ PYTHON"); // literal backspace char between $ and ullet
    expect(hasControlCharacterArtifact(parsed)).toBe(true);
  });

  it("detects the same failure for other JSON-escape-letter commands (\\textbf -> TAB + extbf, \\noindent -> LF + oindent)", () => {
    expect(hasControlCharacterArtifact(JSON.parse('"\\textbf{X} is bold"'))).toBe(true);
    expect(hasControlCharacterArtifact(JSON.parse('"\\noindent Some text"'))).toBe(true);
  });

  it("does not flag correctly-escaped, clean text", () => {
    expect(hasControlCharacterArtifact("DATA ANALYST $|$ SQL $\\cdot$ PYTHON")).toBe(false);
    expect(hasControlCharacterArtifact("Built \\textbf{scalable systems}.")).toBe(false);
    expect(hasControlCharacterArtifact("Plain sentence, no LaTeX at all.")).toBe(false);
  });
});
