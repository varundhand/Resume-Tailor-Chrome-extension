import { useEffect, useRef, useState } from "react";
import { getBaseResumeMeta, getBaseResumeTex, setBaseResume } from "../shared/storage.js";
import { inventoryLatexSource, isKnownUnsupported } from "../shared/latexInventory.js";
import { Alert } from "../shared/ui/Alert.jsx";
import { Badge } from "../shared/ui/Badge.jsx";
import { Button } from "../shared/ui/Button.jsx";
import { Card, CardDescription, CardHeader, CardTitle } from "../shared/ui/Card.jsx";
import { FileInput, Textarea } from "../shared/ui/FormField.jsx";
import { CheckCircleIcon } from "../shared/ui/Icons.jsx";

export function ResumeUpload() {
  const [tex, setTex] = useState("");
  const [meta, setMeta] = useState(/** @type {import('../shared/types.js').BaseResumeMeta | null} */ (null));
  const [saved, setSaved] = useState(false);
  const fileInputRef = useRef(/** @type {HTMLInputElement | null} */ (null));

  useEffect(() => {
    Promise.all([getBaseResumeTex(), getBaseResumeMeta()]).then(([savedTex, savedMeta]) => {
      if (savedTex) setTex(savedTex);
      if (savedMeta) setMeta(savedMeta);
    });
  }, []);

  const inventory = tex.trim() ? inventoryLatexSource(tex) : null;

  async function handleFileChange(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setTex(text);
    setSaved(false);
  }

  async function handleSave() {
    const { documentClass, packages, unsupportedPackages } = inventoryLatexSource(tex);
    const filename = fileInputRef.current?.files?.[0]?.name ?? meta?.filename ?? "resume.tex";
    /** @type {import('../shared/types.js').BaseResumeMeta} */
    const newMeta = {
      filename,
      uploadedAt: new Date().toISOString(),
      documentClass,
      packages,
      unsupportedPackages,
    };
    await setBaseResume(tex, newMeta);
    setMeta(newMeta);
    setSaved(true);
  }

  return (
    <Card padding="lg">
      <CardHeader>
        <CardTitle>Base resume</CardTitle>
        <CardDescription>
          Upload or paste your base .tex resume. This is the source the LLM will tailor — it never
          rewrites structural LaTeX, only the wording inside your bullet points and summary.
        </CardDescription>
      </CardHeader>

      <FileInput ref={fileInputRef} type="file" accept=".tex" onChange={handleFileChange} className="mb-4" />

      <Textarea
        value={tex}
        onChange={(e) => {
          setTex(e.target.value);
          setSaved(false);
        }}
        placeholder="Paste your .tex source here, or upload a file above."
        rows={14}
        className="font-mono text-xs leading-relaxed"
      />

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Button onClick={handleSave} disabled={!tex.trim()}>
          Save base resume
        </Button>
        {saved && (
          <span className="inline-flex items-center gap-1.5 text-sm font-medium text-success-text">
            <CheckCircleIcon className="size-4" />
            Saved
          </span>
        )}
        {meta && !saved && (
          <span className="text-xs text-text-muted">
            Current: <strong className="font-medium text-text">{meta.filename}</strong>
          </span>
        )}
      </div>

      {inventory && (
        <div className="mt-6 space-y-3 border-t border-border pt-6">
          <h3 className="text-sm font-semibold text-text">LaTeX inventory</h3>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-lg bg-surface-muted px-3 py-2.5">
              <p className="text-xs font-medium uppercase tracking-wide text-text-muted">Document class</p>
              <p className="mt-0.5 text-sm font-medium text-text">{inventory.documentClass ?? "(not found)"}</p>
            </div>
            <div className="rounded-lg bg-surface-muted px-3 py-2.5">
              <p className="text-xs font-medium uppercase tracking-wide text-text-muted">Packages</p>
              <p className="mt-0.5 text-sm font-medium text-text">
                {inventory.packages.length ? inventory.packages.join(", ") : "(none found)"}
              </p>
            </div>
          </div>

          {inventory.unsupportedPackages.length > 0 && (
            <Alert variant="warning" title="Requires XeTeX/LuaTeX — won't compile here">
              <ul className="mt-1 list-inside list-disc space-y-0.5 text-sm">
                {inventory.unsupportedPackages.map((entry) => (
                  <li key={entry}>
                    {entry}
                    {!isKnownUnsupported(entry) && (
                      <Badge variant="default" className="ml-1.5">
                        unverified
                      </Badge>
                    )}
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-sm opacity-90">
                This extension always compiles with pdflatex, so packages that require XeTeX or LuaTeX
                specifically won't work. Remove or replace them before tailoring.
              </p>
            </Alert>
          )}
        </div>
      )}
    </Card>
  );
}
