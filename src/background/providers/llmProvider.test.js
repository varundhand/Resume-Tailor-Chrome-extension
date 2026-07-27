import { describe, expect, it, vi } from "vitest";
import { runTailorPipeline } from "./llmProvider.js";

const BASE_TEX = `\\documentclass{article}
\\usepackage{geometry}
\\begin{document}
\\section{Experience}
\\begin{itemize}
\\item Built things.
\\end{itemize}
\\end{document}
`;

// Same as BASE_TEX but with a header title/tech-stack line too, so the
// fields pass has something to find alongside the bullet pass.
const TEX_WITH_HEADER = BASE_TEX.replace(
  "\\begin{document}",
  "\\begin{document}\nFULL STACK DEVELOPER $|$ REACT $\\cdot$ NODE.JS",
);

// A header line with NO bullets at all — isolates the fields pass so the
// bullet pass is trivially "nothing to do" (handled: true) regardless of
// whether the provider implements rewriteBullets.
const TEX_HEADER_ONLY = `\\documentclass{article}
\\usepackage{geometry}
\\begin{document}
FULL STACK DEVELOPER $|$ REACT $\\cdot$ NODE.JS
\\section{Education}
B.S. in Computer Science.
\\end{document}
`;

const baseParams = {
  apiKey: "fake-key",
  model: "fake-model",
  currentTex: BASE_TEX,
  jobDescriptionText: "Looking for someone who builds things.",
  instruction: null,
};

describe("runTailorPipeline", () => {
  it("returns the provider's result unchanged when structure is preserved", async () => {
    const goodTex = BASE_TEX.replace("Built things.", "Built and shipped production systems.");
    const provider = { tailorResume: vi.fn().mockResolvedValue({ tex: goodTex, explanation: "Reworded bullet." }) };

    const result = await runTailorPipeline(provider, baseParams);

    expect(provider.tailorResume).toHaveBeenCalledTimes(1);
    expect(result.tex).toBe(goodTex);
    expect(result.validation.passed).toBe(true);
  });

  it("retries once with a corrective instruction when structure drifts, and succeeds", async () => {
    const brokenTex = BASE_TEX.replace("\\usepackage{geometry}\n", "");
    const fixedTex = BASE_TEX.replace("Built things.", "Built things, well.");

    const tailorResume = vi
      .fn()
      .mockResolvedValueOnce({ tex: brokenTex, explanation: "first attempt" })
      .mockResolvedValueOnce({ tex: fixedTex, explanation: "corrected attempt" });
    const provider = { tailorResume };

    const result = await runTailorPipeline(provider, baseParams);

    expect(tailorResume).toHaveBeenCalledTimes(2);
    // Second call's instruction should reference the corrective prompt.
    const secondCallArgs = tailorResume.mock.calls[1][0];
    expect(secondCallArgs.instruction).toContain("failed structural validation");
    expect(result.tex).toBe(fixedTex);
    expect(result.validation.passed).toBe(true);
  });

  it("rejects outright and preserves the original tex if the retry also fails structurally", async () => {
    const brokenTex = BASE_TEX.replace("\\usepackage{geometry}\n", "");
    const stillBrokenTex = BASE_TEX.replace("\\section{Experience}", "\\section{Career}");

    const tailorResume = vi
      .fn()
      .mockResolvedValueOnce({ tex: brokenTex, explanation: "first attempt" })
      .mockResolvedValueOnce({ tex: stillBrokenTex, explanation: "still broken" });
    const provider = { tailorResume };

    const result = await runTailorPipeline(provider, baseParams);

    expect(tailorResume).toHaveBeenCalledTimes(2);
    expect(result.tex).toBe(BASE_TEX); // original, untouched
    expect(result.validation.passed).toBe(false);
    expect(result.explanation).toContain("failed structural validation twice");
  });

  it("auto-repairs a fixable extra closing brace instead of rejecting or retrying", async () => {
    // Reproduces the real failure this exists to prevent: the LLM emits an
    // otherwise-good rewrite with one stray extra closing brace (a common,
    // mechanically-fixable slip). It must be silently repaired and pass on
    // the FIRST attempt — not burn a second API call, and not get rejected.
    const texWithOrphanedBrace = BASE_TEX.replace("Built things.", "Built \\textsc{things}} well.");
    const provider = {
      tailorResume: vi.fn().mockResolvedValue({ tex: texWithOrphanedBrace, explanation: "reworded" }),
    };

    const result = await runTailorPipeline(provider, baseParams);

    expect(provider.tailorResume).toHaveBeenCalledTimes(1);
    expect(result.validation.passed).toBe(true);
    expect(result.tex).toContain("\\textsc{things} well.");
    expect(result.tex).not.toContain("things}}");
  });

  it("appends advisory fact-check warnings without failing validation", async () => {
    const texWithFabricatedMetric = BASE_TEX.replace("Built things.", "Built things, boosting revenue by 999%.");
    const provider = {
      tailorResume: vi.fn().mockResolvedValue({ tex: texWithFabricatedMetric, explanation: "added a metric" }),
    };

    const result = await runTailorPipeline(provider, baseParams);

    expect(result.validation.passed).toBe(true); // structure is fine
    expect(result.validation.issues.some((i) => i.includes("999%"))).toBe(true);
  });

  it("preserves the user's instruction alongside the corrective note on retry", async () => {
    const brokenTex = BASE_TEX.replace("\\usepackage{geometry}\n", "");
    const fixedTex = BASE_TEX.replace("Built things.", "Built things concisely.");
    const tailorResume = vi
      .fn()
      .mockResolvedValueOnce({ tex: brokenTex, explanation: "first" })
      .mockResolvedValueOnce({ tex: fixedTex, explanation: "second" });

    await runTailorPipeline({ tailorResume }, { ...baseParams, instruction: "make it shorter" });

    const secondCallArgs = tailorResume.mock.calls[1][0];
    expect(secondCallArgs.instruction).toContain("make it shorter");
    expect(secondCallArgs.instruction).toContain("failed structural validation");
  });

  it("a reprompt (instruction !== null) always runs the document pass, even when bullets/fields are fully handled", async () => {
    const rewriteBullets = vi.fn().mockResolvedValue({
      bullets: [{ id: 0, text: "Shipped production systems end to end." }],
      explanation: "Reworded the bullet.",
    });
    const tailorResume = vi.fn().mockImplementation(async ({ currentTex }) => ({
      tex: currentTex,
      explanation: "Handled the reprompt.",
    }));
    const provider = { tailorResume, rewriteBullets };

    const result = await runTailorPipeline(provider, { ...baseParams, instruction: "also fix the dates" });

    expect(rewriteBullets).toHaveBeenCalledTimes(1);
    expect(tailorResume).toHaveBeenCalledTimes(1);
    const documentCallArgs = tailorResume.mock.calls[0][0];
    expect(documentCallArgs.instruction).toContain("also fix the dates");
    expect(documentCallArgs.instruction).toContain("has ALREADY been tailored");
    expect(result.validation.passed).toBe(true);
  });

  describe("bullet pass", () => {
    it("runs bullets through rewriteBullets and, when nothing else needs tailoring, skips the document pass entirely", async () => {
      const rewriteBullets = vi.fn().mockResolvedValue({
        bullets: [{ id: 0, text: "Shipped production systems end to end." }],
        explanation: "Reworded the bullet for the job description.",
      });
      const tailorResume = vi.fn();
      const provider = { tailorResume, rewriteBullets };

      const result = await runTailorPipeline(provider, baseParams);

      expect(rewriteBullets).toHaveBeenCalledTimes(1);
      const bulletCallArgs = rewriteBullets.mock.calls[0][0];
      expect(bulletCallArgs.bullets).toEqual([expect.objectContaining({ id: 0, text: "Built things." })]);

      expect(tailorResume).not.toHaveBeenCalled();
      expect(result.validation.passed).toBe(true);
      expect(result.tex).toContain("Shipped production systems end to end.");
      expect(result.explanation).toContain("Reworded the bullet for the job description.");
    });

    it("force-restores pass 1's bullet text even when the fallback pass corrupts it despite the instruction — the real failure this exists to prevent", async () => {
      // Includes a header line (which this provider can't handle — no
      // rewriteFields) so the fallback (document) pass still has to run
      // even though bullets were fully handled by the bullet pass.
      const texWithFormatting = TEX_WITH_HEADER.replace(
        "\\item Built things.",
        "\\item Built \\textbf{scalable} things.",
      );

      const rewriteBullets = vi.fn().mockResolvedValue({
        bullets: [{ id: 0, text: "Shipped \\textbf{scalable} production systems." }],
        explanation: "Reworded bullet.",
      });
      // The fallback pass "disobeys" the do-not-touch-bullets instruction
      // and, while re-transcribing the FULL document (rule 8), drops the
      // closing brace on \textbf — the exact class of verbatim-copy slip
      // that produced "Output has 3 unclosed braces" in production,
      // because the pass still has to reproduce every bullet byte-for-byte
      // even when told not to reword them.
      const tailorResume = vi.fn().mockImplementation(async ({ currentTex }) => ({
        tex: currentTex.replace(
          "\\textbf{scalable} production systems.",
          "\\textbf{scalable production systems.", // dropped closing brace
        ),
        explanation: "Retargeted the header title.",
      }));
      const provider = { tailorResume, rewriteBullets };

      const result = await runTailorPipeline(provider, { ...baseParams, currentTex: texWithFormatting });

      // Restoration happens on attempt 1's own output, so this never needs
      // the corrective retry at all.
      expect(tailorResume).toHaveBeenCalledTimes(1);
      expect(result.validation.passed).toBe(true);
      expect(result.tex).toContain("Shipped \\textbf{scalable} production systems.");
      expect(result.tex).not.toContain("\\textbf{scalable production systems.");
    });

    it("reconciles by id instead of discarding the whole batch when rewriteBullets returns a mismatched count — a missing id just keeps that bullet's own original text", async () => {
      // Regression test: an earlier version treated ANY count mismatch as
      // a hard failure and threw the whole response away, falling back to
      // the full-document pass for the ENTIRE resume. That was overly
      // broad — resolveBulletEmphasis()/reconstructWithBullets() already
      // reconcile missing/extra ids gracefully per-bullet, so a mismatched
      // count should degrade to "this one bullet keeps its original text,"
      // not "abandon this pass and re-run everything through the weaker
      // fallback pass."
      const rewriteBullets = vi.fn().mockResolvedValue({ bullets: [], explanation: "" }); // wrong count (expected 1, got 0)
      const tailorResume = vi.fn().mockResolvedValue({
        tex: BASE_TEX.replace("Built things.", "Built and shipped production systems."),
        explanation: "Reworded bullet.",
      });
      const provider = { tailorResume, rewriteBullets };

      const result = await runTailorPipeline(provider, baseParams);

      expect(rewriteBullets).toHaveBeenCalledTimes(1);
      // Bullet pass still reports handled: true (id 0 fell back to its own
      // original text) and, with no fields to tailor either, the
      // full-document pass is skipped entirely rather than re-doing
      // everything through it.
      expect(tailorResume).not.toHaveBeenCalled();
      expect(result.tex).toBe(BASE_TEX);
      expect(result.validation.passed).toBe(true);
    });

    it("falls back gracefully when rewriteBullets throws", async () => {
      const rewriteBullets = vi.fn().mockRejectedValue(new Error("network error"));
      const tailorResume = vi.fn().mockResolvedValue({
        tex: BASE_TEX.replace("Built things.", "Built and shipped production systems."),
        explanation: "Reworded bullet.",
      });
      const provider = { tailorResume, rewriteBullets };

      const result = await runTailorPipeline(provider, baseParams);

      expect(result.validation.passed).toBe(true);
      expect(tailorResume.mock.calls[0][0].currentTex).toBe(BASE_TEX);
    });
  });

  describe("fields pass", () => {
    it("runs the header through rewriteFields and, when nothing else needs tailoring, skips the document pass entirely", async () => {
      const rewriteFields = vi.fn().mockResolvedValue({
        header: "BACKEND ENGINEER $|$ NODE.JS $\\cdot$ REACT",
        skillRows: [],
        summary: "",
        explanation: "Retargeted the header.",
      });
      const tailorResume = vi.fn();
      const provider = { tailorResume, rewriteFields };

      const result = await runTailorPipeline(provider, { ...baseParams, currentTex: TEX_HEADER_ONLY });

      expect(rewriteFields).toHaveBeenCalledTimes(1);
      const fieldsCallArgs = rewriteFields.mock.calls[0][0];
      expect(fieldsCallArgs.header).toEqual(
        expect.objectContaining({ text: "FULL STACK DEVELOPER $|$ REACT $\\cdot$ NODE.JS" }),
      );

      expect(tailorResume).not.toHaveBeenCalled();
      expect(result.validation.passed).toBe(true);
      expect(result.tex).toContain("BACKEND ENGINEER $|$ NODE.JS $\\cdot$ REACT");
      expect(result.explanation).toContain("Retargeted the header.");
    });

    it("skips the document pass entirely when BOTH bullets and fields are fully handled", async () => {
      const rewriteBullets = vi.fn().mockResolvedValue({
        bullets: [{ id: 0, text: "Shipped production systems end to end." }],
        explanation: "Reworded the bullet.",
      });
      const rewriteFields = vi.fn().mockResolvedValue({
        header: "BACKEND ENGINEER $|$ NODE.JS $\\cdot$ REACT",
        skillRows: [],
        summary: "",
        explanation: "Retargeted the header.",
      });
      const tailorResume = vi.fn();
      const provider = { tailorResume, rewriteBullets, rewriteFields };

      const result = await runTailorPipeline(provider, { ...baseParams, currentTex: TEX_WITH_HEADER });

      expect(tailorResume).not.toHaveBeenCalled();
      expect(result.validation.passed).toBe(true);
      expect(result.tex).toContain("Shipped production systems end to end.");
      expect(result.tex).toContain("BACKEND ENGINEER $|$ NODE.JS $\\cdot$ REACT");
      expect(result.explanation).toContain("Reworded the bullet.");
      expect(result.explanation).toContain("Retargeted the header.");
    });

    it("force-restores pass 2's header text even when the fallback pass reverts it despite the instruction", async () => {
      // No rewriteBullets on this provider — the bullet exists but can't be
      // handled by the bullet pass, so the fallback (document) pass still
      // runs even though the header was fully handled by the fields pass.
      const rewriteFields = vi.fn().mockResolvedValue({
        header: "BACKEND ENGINEER $|$ NODE.JS $\\cdot$ REACT",
        skillRows: [],
        summary: "",
        explanation: "Retargeted the header.",
      });
      const tailorResume = vi.fn().mockImplementation(async ({ currentTex }) => ({
        tex: currentTex.replace(
          "BACKEND ENGINEER $|$ NODE.JS $\\cdot$ REACT",
          "FULL STACK DEVELOPER $|$ REACT $\\cdot$ NODE.JS", // "disobeys" and reverts to the untailored header
        ),
        explanation: "Reworded the bullet.",
      }));
      const provider = { tailorResume, rewriteFields };

      const result = await runTailorPipeline(provider, { ...baseParams, currentTex: TEX_WITH_HEADER });

      expect(tailorResume).toHaveBeenCalledTimes(1);
      expect(result.validation.passed).toBe(true);
      expect(result.tex).toContain("BACKEND ENGINEER $|$ NODE.JS $\\cdot$ REACT");
      expect(result.tex).not.toContain("FULL STACK DEVELOPER $|$ REACT $\\cdot$ NODE.JS");
    });

    it("falls back to the document pass handling everything when the provider has no rewriteFields", async () => {
      const tailorResume = vi.fn().mockResolvedValue({
        tex: TEX_WITH_HEADER.replace(
          "FULL STACK DEVELOPER $|$ REACT $\\cdot$ NODE.JS",
          "BACKEND ENGINEER $|$ NODE.JS $\\cdot$ REACT",
        ),
        explanation: "Retargeted everything.",
      });
      const provider = { tailorResume };

      const result = await runTailorPipeline(provider, { ...baseParams, currentTex: TEX_WITH_HEADER });

      expect(tailorResume).toHaveBeenCalledTimes(1);
      expect(tailorResume.mock.calls[0][0].currentTex).toBe(TEX_WITH_HEADER);
      expect(tailorResume.mock.calls[0][0].instruction).toBeNull();
      expect(result.validation.passed).toBe(true);
    });
  });
});
