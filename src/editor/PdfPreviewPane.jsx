import { useEffect, useRef, useState } from "react";
import * as pdfjsLib from "pdfjs-dist";
// Vite's ?url suffix gives us the built worker file's local URL so pdf.js
// never tries to fetch a worker from a CDN — required under MV3's CSP,
// which forbids loading remote code even where wasm-unsafe-eval is
// permitted for same-extension WASM.
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.mjs?url";
import { Button } from "../shared/ui/Button.jsx";
import { Alert } from "../shared/ui/Alert.jsx";
import { DownloadIcon } from "../shared/ui/Icons.jsx";

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

/**
 * @param {Object} props
 * @param {Uint8Array | null} props.pdfBytes
 * @param {string} [props.downloadFilename]
 */
export function PdfPreviewPane({ pdfBytes, downloadFilename = "resume.pdf" }) {
  const canvasRef = useRef(/** @type {HTMLCanvasElement | null} */ (null));
  // Only page 1 is ever rendered onto the canvas below, so without this the
  // preview looks identical whether the resume compiled to 1 page or spilled
  // onto a 2nd/3rd — the exact "preview looked fine, downloaded PDF wasn't"
  // gap. Surfacing numPages here means overflow is caught the moment it
  // compiles, regardless of what caused it.
  const [pageCount, setPageCount] = useState(/** @type {number | null} */ (null));

  useEffect(() => {
    if (!pdfBytes || !canvasRef.current) {
      setPageCount(null);
      return;
    }

    let cancelled = false;
    // pdf.js detaches/transfers the buffer it's given, so pass a copy —
    // otherwise a second render of the same bytes (e.g. StrictMode
    // double-invoke) would hand it an already-neutered ArrayBuffer.
    const loadingTask = pdfjsLib.getDocument({ data: pdfBytes.slice() });

    loadingTask.promise
      .then((pdf) => {
        if (cancelled) return null;
        setPageCount(pdf.numPages);
        return pdf.getPage(1);
      })
      .then((page) => {
        if (cancelled || !page || !canvasRef.current) return;
        const viewport = page.getViewport({ scale: 1.5 });
        const canvas = canvasRef.current;
        const context = canvas.getContext("2d");
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        return page.render({ canvasContext: context, viewport }).promise;
      })
      .catch((err) => {
        if (!cancelled) console.error("[resume-tailor] PDF render failed:", err);
      });

    return () => {
      cancelled = true;
      loadingTask.destroy();
    };
  }, [pdfBytes]);

  function downloadPdf() {
    if (!pdfBytes) return;
    const blob = new Blob([pdfBytes], { type: "application/pdf" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = downloadFilename;
    link.click();
    URL.revokeObjectURL(url);
  }

  if (!pdfBytes) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center">
        <div className="flex size-14 items-center justify-center rounded-2xl bg-white shadow-[var(--shadow-card)]">
          <svg viewBox="0 0 24 24" className="size-7 text-text-subtle" fill="none" aria-hidden="true">
            <path
              d="M7 3h7l5 5v13a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinejoin="round"
            />
            <path d="M14 3v5h5" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
          </svg>
        </div>
        <div>
          <p className="text-sm font-medium text-text">No PDF preview yet</p>
          <p className="mt-1 text-xs text-text-muted">Edit the LaTeX on the left — preview updates automatically.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-border bg-white px-4 py-2.5">
        <p className="text-xs font-medium uppercase tracking-wide text-text-muted">PDF preview</p>
        <Button size="sm" variant="secondary" icon={<DownloadIcon className="size-3.5" />} onClick={downloadPdf}>
          Download
        </Button>
      </div>
      {pageCount !== null && pageCount > 1 && (
        <div className="border-b border-border px-4 py-2.5">
          <Alert variant="warning" title={`This resume is ${pageCount} pages`}>
            Only page 1 is shown below. Trim content or shorten bullets so it fits on a single page before
            downloading.
          </Alert>
        </div>
      )}
      <div className="flex-1 overflow-auto bg-[#525659] p-6">
        <canvas ref={canvasRef} className="mx-auto block shadow-[0_4px_24px_rgba(0,0,0,0.35)]" />
      </div>
    </div>
  );
}
