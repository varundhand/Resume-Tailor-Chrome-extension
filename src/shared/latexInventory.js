// Parses a .tex source for \documentclass and \usepackage declarations and
// flags anything that's a genuine, structural incompatibility with this
// extension's compile backend — not "might be missing a package". Compiling
// now runs against a real, full TeX Live install server-side (see
// src/editor/compileEngine.js), so any package or class actually on CTAN
// resolves fine; there's no bundled subset to fall outside of anymore. The
// one failure mode that's still real: this extension always compiles with
// pdflatex, so anything that requires the XeTeX or LuaTeX engine won't
// work no matter what's installed on the server.

const KNOWN_UNSUPPORTED_PACKAGES = new Set([
  "fontspec", // XeTeX/LuaTeX only
  "polyglossia", // XeTeX/LuaTeX only
]);

const KNOWN_UNSUPPORTED_CLASSES = new Set([]);

/**
 * @param {string} tex
 * @returns {{ documentClass: string | null, packages: string[], unsupportedPackages: string[] }}
 */
export function inventoryLatexSource(tex) {
  const documentClassMatch = tex.match(/\\documentclass(?:\[[^\]]*\])?\{([^}]+)\}/);
  const documentClass = documentClassMatch ? documentClassMatch[1] : null;

  const packages = [];
  const usepackageRe = /\\usepackage(?:\[[^\]]*\])?\{([^}]+)\}/g;
  let match;
  while ((match = usepackageRe.exec(tex)) !== null) {
    // \usepackage{a,b,c} declares multiple packages in one command.
    for (const name of match[1].split(",")) {
      packages.push(name.trim());
    }
  }

  const unsupportedPackages = packages.filter((name) => KNOWN_UNSUPPORTED_PACKAGES.has(name));

  if (documentClass && KNOWN_UNSUPPORTED_CLASSES.has(documentClass)) {
    unsupportedPackages.push(`documentclass:${documentClass}`);
  }

  return { documentClass, packages, unsupportedPackages };
}

/**
 * @param {string} packageOrClassEntry - Either a bare package name, or a
 *   "documentclass:<name>" entry as produced by inventoryLatexSource.
 */
export function isKnownUnsupported(packageOrClassEntry) {
  const name = packageOrClassEntry.startsWith("documentclass:")
    ? packageOrClassEntry.slice("documentclass:".length)
    : packageOrClassEntry;
  return KNOWN_UNSUPPORTED_PACKAGES.has(name) || KNOWN_UNSUPPORTED_CLASSES.has(name);
}
