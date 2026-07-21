import { useEffect, useMemo, useRef, useState } from "react";
import { createDebouncedCompiler } from "./compileEngine.js";
import { PdfPreviewPane } from "./PdfPreviewPane.jsx";
import { Alert } from "../shared/ui/Alert.jsx";
import { Badge } from "../shared/ui/Badge.jsx";
import { AppHeader } from "../shared/ui/AppHeader.jsx";
import { LoaderIcon } from "../shared/ui/Icons.jsx";

// Used when the editor tab is opened directly (no ?sessionId=...), so the
// compile pipeline can be exercised in isolation — this is the Phase 5
// demo scenario from the build plan, before Monaco/session wiring lands
// in Phase 6.
const SAMPLE_TEX = `\\documentclass[11pt]{article}
\\usepackage[margin=1in]{geometry}
\\usepackage{enumitem}
\\pagestyle{empty}
\\begin{document}

\\begin{center}
{\\LARGE Jordan Candidate} \\\\
jordan@example.com \\quad \\textbullet \\quad (555) 123-4567
\\end{center}

\\section*{Experience}
\\textbf{Software Engineer}, Example Corp \\hfill 2022--Present
\\begin{itemize}[leftmargin=*]
\\item Built and shipped a resume-tailoring browser extension.
\\item Reduced build times by 40\\% through pipeline optimization.
\\end{itemize}

\\section*{Education}
B.S. in Computer Science, State University \\hfill 2018--2022

\\end{document}
`;

export function EditorApp() {
  const [tex, setTex] = useState(SAMPLE_TEX);
  const [sessionId, setSessionId] = useState(/** @type {string | null} */ (null));
  const [pdfBytes, setPdfBytes] = useState(/** @type {Uint8Array | null} */ (null));
  const [compiling, setCompiling] = useState(false);
  const [compileLog, setCompileLog] = useState("");
  const [compileError, setCompileError] = useState(/** @type {string | null} */ (null));
  const [lastTailorEntry, setLastTailorEntry] = useState(
    /** @type {import('../shared/types.js').HistoryEntry | null} */ (null),
  );
  const [pdfFilename, setPdfFilename] = useState(/** @type {string | null} */ (null));

  const debouncedCompile = useMemo(() => createDebouncedCompiler(800), []);
  const hasCompiledOnce = useRef(false);

  // Load a real session's tex, if opened with ?sessionId=... (Phase 6+
  // flow). Falls back to SAMPLE_TEX for standalone testing.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const id = params.get("sessionId");
    if (!id) return;
    setSessionId(id);
    chrome.runtime.sendMessage({ type: "GET_SESSION", sessionId: id }).then((response) => {
      if (response?.ok && response.session) {
        setTex(response.session.currentTex);
        setPdfFilename(response.session.pdfFilename ?? null);
        const history = response.session.history;
        if (history?.length) setLastTailorEntry(history[history.length - 1]);
      }
    });
  }, []);

  useEffect(() => {
    setCompiling(true);
    setCompileError(null);
    debouncedCompile(tex, (outcome) => {
      setCompiling(false);
      hasCompiledOnce.current = true;
      if ("error" in outcome) {
        setCompileError(outcome.error);
        return;
      }
      setCompileLog(outcome.log);
      if (outcome.ok) {
        setPdfBytes(outcome.pdf);
      } else {
        setCompileError("Compile failed — see log below.");
      }
    });
  }, [tex, debouncedCompile]);

  const sessionLabel = sessionId
    ? `Session ${sessionId.slice(0, 8)}…`
    : "Standalone test (sample resume)";

  return (
    <div className="editor-shell">
      <AppHeader
        compact
        title="Resume Editor"
        subtitle="Live LaTeX editing with PDF preview"
        actions={
          <div className="flex items-center gap-2">
            <Badge variant="default">{sessionLabel}</Badge>
            {compiling && (
              <span className="inline-flex items-center gap-1.5 text-xs text-text-muted">
                <LoaderIcon className="size-3.5" />
                Compiling…
              </span>
            )}
          </div>
        }
      />

      <div className="flex min-h-0 flex-1">
        <div className="flex w-1/2 min-w-0 flex-col border-r border-border bg-editor-bg">
          {lastTailorEntry && (
            <div className="border-b border-editor-border px-4 py-3">
              <Alert
                variant={lastTailorEntry.validationPassed ? "success" : "error"}
                title={
                  lastTailorEntry.validationPassed
                    ? "Tailoring applied"
                    : "AI rewrite rejected — nothing was changed"
                }
              >
                {lastTailorEntry.explanation}
                {!lastTailorEntry.validationPassed && lastTailorEntry.validationIssues?.length > 0 && (
                  <details className="mt-2">
                    <summary className="cursor-pointer text-xs font-medium underline underline-offset-2">
                      Why it was rejected
                    </summary>
                    <pre className="mt-2 max-h-32 overflow-auto whitespace-pre-wrap rounded-md bg-black/5 p-2 text-xs">
                      {lastTailorEntry.validationIssues.join("\n\n")}
                    </pre>
                  </details>
                )}
                {lastTailorEntry.validationPassed && lastTailorEntry.grammarIssues?.length > 0 && (
                  <details className="mt-2">
                    <summary className="cursor-pointer text-xs font-medium underline underline-offset-2">
                      Grammar/formatting cleanup ({lastTailorEntry.grammarIssues.length})
                    </summary>
                    <pre className="mt-2 max-h-32 overflow-auto whitespace-pre-wrap rounded-md bg-black/5 p-2 text-xs">
                      {lastTailorEntry.grammarIssues.join("\n")}
                    </pre>
                  </details>
                )}
              </Alert>
            </div>
          )}

          <textarea
            value={tex}
            onChange={(e) => setTex(e.target.value)}
            spellCheck={false}
            className="min-h-0 flex-1 resize-none border-0 bg-transparent p-4 font-mono text-[13px] leading-relaxed text-editor-text outline-none selection:bg-brand-500/30"
            aria-label="LaTeX source editor"
          />

          {compileError && (
            <div className="border-t border-editor-border px-4 py-3">
              <Alert variant="error">{compileError}</Alert>
            </div>
          )}

          {compileLog && (
            <details className="border-t border-editor-border text-editor-muted">
              <summary className="cursor-pointer px-4 py-2 text-xs font-medium hover:text-editor-text">
                Compile log
              </summary>
              <pre className="max-h-40 overflow-auto bg-editor-surface px-4 py-3 text-[11px] leading-relaxed text-editor-text">
                {compileLog}
              </pre>
            </details>
          )}
        </div>

        <div className="flex w-1/2 min-w-0 flex-col bg-surface-muted">
          <PdfPreviewPane pdfBytes={pdfBytes} downloadFilename={pdfFilename ?? undefined} />
        </div>
      </div>
    </div>
  );
}
