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
});
