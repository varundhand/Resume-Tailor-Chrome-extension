import fs from "node:fs";
import path from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { crx } from "@crxjs/vite-plugin";
import manifest from "./src/manifest.js";

const SCRAPE_SCRIPT_OUTPUT = "content-scripts/scrapeJobPosting.js";

// scrapeJobPosting.js is injected on demand via
// chrome.scripting.executeScript({ files: [...] }) every time the user
// clicks "Scan this page" — unlike a declaratively registered content
// script (which Chrome dedupes automatically), executeScript has no
// built-in protection against injecting the same file into the same page
// more than once. Rollup's plain ES-module-style output leaves this file's
// top-level `const`/`function` declarations in the page's persistent
// per-extension isolated-world scope, so a second injection into the same
// (unreloaded) page throws "Identifier '...' has already been declared"
// and aborts before scrapeJobPosting() ever runs.
//
// Fix: wrap the built file in a plain block `{ ... }`, NOT a function IIFE.
// A block lexically scopes `const`/`let` (preventing the redeclaration
// crash on re-injection) while still propagating the completion value of
// its last statement as the overall script's result — which is exactly
// what chrome.scripting.executeScript reads back as the scrape result.
// A function-call IIFE would silently swallow that return value instead
// (verified: `(function(){ ...; f(); })()` evaluates to undefined even
// when f() returns something, because there's no explicit `return`) —
// that would have "fixed" the crash while permanently breaking every scan.
function wrapContentScriptInBlock() {
  return {
    name: "wrap-content-script-in-block",
    writeBundle(options) {
      const outDir = options.dir ?? "dist";
      const filePath = path.join(outDir, SCRAPE_SCRIPT_OUTPUT);
      if (!fs.existsSync(filePath)) return;
      const code = fs.readFileSync(filePath, "utf8");
      if (code.trimStart().startsWith("{")) return; // already wrapped
      fs.writeFileSync(filePath, `{\n${code}\n}\n`);
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), crx({ manifest }), wrapContentScriptInBlock()],
  server: {
    port: 5173,
    strictPort: true,
    hmr: {
      port: 5173,
    },
  },
  build: {
    rollupOptions: {
      input: {
        editor: "src/editor/index.html",
        scrapeJobPosting: "src/content-scripts/scrapeJobPosting.js",
      },
      output: {
        // Give the on-demand content script a stable, unhashed filename so
        // background/index.js can reference it by a fixed path in
        // chrome.scripting.executeScript({ files: [...] }) — everything
        // else keeps Rollup's normal hashed naming.
        entryFileNames: (chunkInfo) =>
          chunkInfo.name === "scrapeJobPosting"
            ? "content-scripts/scrapeJobPosting.js"
            : "assets/[name]-[hash].js",
      },
    },
  },
});
