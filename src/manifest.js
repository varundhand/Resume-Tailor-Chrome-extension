import { defineManifest } from "@crxjs/vite-plugin";
import pkg from "../package.json";

export default defineManifest({
  manifest_version: 3,
  name: "Resume Tailor",
  description:
    "Tailors your base LaTeX resume to a job posting using an LLM, with a live split-screen editor and PDF preview.",
  version: pkg.version,
  icons: {
    16: "public/icons/16.png",
    48: "public/icons/48.png",
    128: "public/icons/128.png",
  },
  action: {
    default_popup: "src/popup/index.html",
  },
  options_page: "src/options/index.html",
  background: {
    service_worker: "src/background/index.js",
    type: "module",
  },
  permissions: ["storage", "scripting", "activeTab", "tabs"],
  host_permissions: [
    "https://api.anthropic.com/*",
    "https://generativelanguage.googleapis.com/*",
    // Compiles .tex -> PDF server-side (LaTeX-on-HTTP) — see
    // src/editor/compileEngine.js for why the in-browser WASM engine was
    // replaced.
    "https://latex.ytotech.com/*",
  ],
});
