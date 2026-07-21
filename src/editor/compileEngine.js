// Compiles LaTeX by calling the public LaTeX-on-HTTP compile API
// (https://github.com/YtoTech/latex-on-http) rather than an in-browser WASM
// engine. The previously-vendored SwiftLaTeX WASM engine depended on a
// third-party file server (texlive2.swiftlatex.com) for every package it
// didn't ship inline; that server is dead — TLS handshake succeeds but it
// never answers the actual file request — which made every compile fail
// regardless of the document. This endpoint runs a real, full TeX Live
// install server-side, so no per-package fetching is needed and every
// standard package just works.
//
// Tradeoff: the resume's TEXT is now sent to a remote server to compile,
// which the WASM-based architecture explicitly avoided (see the removed
// public/vendor/swiftlatex/VENDORED_FROM.md for that design note). This
// endpoint is open-source and self-hostable — see COMPILE_ENDPOINT below
// to point at a self-hosted instance instead.

const COMPILE_ENDPOINT = "https://latex.ytotech.com/builds/sync";

/**
 * @typedef {Object} CompileOutcome
 * @property {boolean} ok
 * @property {Uint8Array | null} pdf
 * @property {string} log
 * @property {number} status
 */

/**
 * Compiles a single .tex document (no auxiliary files) and returns the
 * resulting PDF bytes, or the compile log on failure. A compile "failure"
 * is itself a validation signal — see the architecture plan's
 * anti-hallucination strategy: a broken document surfaces the TeX log to
 * the user rather than being silently accepted.
 *
 * @param {string} tex
 * @returns {Promise<CompileOutcome>}
 */
export async function compileTex(tex) {
  console.log("[resume-tailor] compileTex: sending request", { texLength: tex.length });

  let response;
  try {
    response = await fetch(COMPILE_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        compiler: "pdflatex",
        resources: [{ main: true, content: tex }],
      }),
    });
  } catch (err) {
    console.error("[resume-tailor] compileTex: fetch itself failed (network error)", err);
    return {
      ok: false,
      pdf: null,
      log: `Network error contacting the compile service: ${err instanceof Error ? err.message : String(err)}`,
      status: 0,
    };
  }

  console.log("[resume-tailor] compileTex: response received", {
    status: response.status,
    ok: response.ok,
    contentType: response.headers.get("content-type"),
  });

  if (response.ok) {
    const buffer = await response.arrayBuffer();
    console.log("[resume-tailor] compileTex: PDF bytes received", { byteLength: buffer.byteLength });
    if (buffer.byteLength === 0) {
      console.error("[resume-tailor] compileTex: HTTP was ok but the response body was empty");
      return { ok: false, pdf: null, log: "Compile service returned an empty response body.", status: response.status };
    }
    return { ok: true, pdf: new Uint8Array(buffer), log: "Compiled successfully.", status: 0 };
  }

  const log = await extractErrorLog(response);
  console.error("[resume-tailor] compileTex: compile failed", { status: response.status, log });
  return { ok: false, pdf: null, log, status: response.status };
}

/** @param {Response} response */
async function extractErrorLog(response) {
  const rawText = await response.text();
  console.log("[resume-tailor] compileTex: raw error response body (first 2000 chars):", rawText.slice(0, 2000));

  if (!rawText) {
    return `Compile request failed with HTTP ${response.status} and an empty response body.`;
  }

  try {
    const body = JSON.parse(rawText);
    const mainLog = body.log_files ? Object.values(body.log_files)[0] : null;
    return /** @type {string} */ (mainLog || body.logs || body.error || rawText);
  } catch (err) {
    console.error("[resume-tailor] compileTex: error response body was not valid JSON", err);
    return `Compile request failed with HTTP ${response.status}. Raw response: ${rawText.slice(0, 2000)}`;
  }
}

/**
 * Debounced compile-on-edit helper. Call scheduleCompile(tex, onResult)
 * on every Monaco change; only the most recent call within `delayMs` of
 * quiet time actually triggers a compile.
 *
 * @param {number} [delayMs]
 * @returns {(tex: string, onResult: (outcome: CompileOutcome | { ok: false, error: string }) => void) => void}
 */
export function createDebouncedCompiler(delayMs = 800) {
  /** @type {ReturnType<typeof setTimeout> | null} */
  let timer = null;
  let generation = 0;

  return (tex, onResult) => {
    if (timer) clearTimeout(timer);
    const thisGeneration = ++generation;

    timer = setTimeout(async () => {
      try {
        const outcome = await compileTex(tex);
        // Discard stale results if a newer edit superseded this compile
        // while it was running.
        if (thisGeneration === generation) onResult(outcome);
      } catch (err) {
        if (thisGeneration === generation) {
          onResult({ ok: false, error: err instanceof Error ? err.message : String(err) });
        }
      }
    }, delayMs);
  };
}
