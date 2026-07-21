import { useEffect, useState } from "react";
import { getBaseResumeMeta } from "../shared/storage.js";
import { AppHeader } from "../shared/ui/AppHeader.jsx";
import { Alert } from "../shared/ui/Alert.jsx";
import { Badge } from "../shared/ui/Badge.jsx";
import { Button } from "../shared/ui/Button.jsx";
import { Card, CardDescription, CardHeader, CardTitle } from "../shared/ui/Card.jsx";
import { Textarea } from "../shared/ui/FormField.jsx";
import { CheckCircleIcon, FileIcon, ScanIcon, SettingsIcon, SparklesIcon } from "../shared/ui/Icons.jsx";

export function Popup() {
  const [resumeMeta, setResumeMeta] = useState(/** @type {import('../shared/types.js').BaseResumeMeta | null} */ (null));
  const [loading, setLoading] = useState(true);
  const [scraping, setScraping] = useState(false);
  const [jobPosting, setJobPosting] = useState(/** @type {import('../shared/types.js').JobPosting | null} */ (null));
  const [scrapeError, setScrapeError] = useState(/** @type {string | null} */ (null));
  const [manualText, setManualText] = useState("");
  const [tailoring, setTailoring] = useState(false);
  const [tailorError, setTailorError] = useState(/** @type {string | null} */ (null));

  useEffect(() => {
    getBaseResumeMeta()
      .then(setResumeMeta)
      .finally(() => setLoading(false));
  }, []);

  async function handleScrape() {
    setScraping(true);
    setScrapeError(null);
    setJobPosting(null);
    try {
      const response = await chrome.runtime.sendMessage({ type: "SCRAPE_ACTIVE_TAB" });
      if (response?.jobPosting) {
        setJobPosting(response.jobPosting);
      } else {
        setScrapeError(response?.reason ?? "Could not extract a job description from this page.");
      }
    } catch (err) {
      setScrapeError(err instanceof Error ? err.message : String(err));
    } finally {
      setScraping(false);
    }
  }

  function useManualText() {
    if (!manualText.trim()) return;
    setJobPosting({
      title: null,
      company: null,
      descriptionText: manualText.trim(),
      sourceUrl: "",
      extractionMethod: "manual",
    });
    setScrapeError(null);
  }

  async function handleTailor() {
    if (!jobPosting) return;
    setTailoring(true);
    setTailorError(null);
    try {
      const response = await chrome.runtime.sendMessage({ type: "START_TAILORING", jobPosting });
      if (response?.ok) {
        window.close();
      } else {
        setTailorError(response?.error ?? "Tailoring failed for an unknown reason.");
      }
    } catch (err) {
      setTailorError(err instanceof Error ? err.message : String(err));
    } finally {
      setTailoring(false);
    }
  }

  return (
    <div className="popup-shell flex flex-col">
      <AppHeader
        compact
        title="Resume Tailor"
        subtitle="Tailor your LaTeX resume to any job"
        actions={
          <button
            type="button"
            onClick={openOptions}
            className="rounded-lg p-2 text-text-muted transition-colors hover:bg-surface-muted hover:text-text"
            aria-label="Open settings"
          >
            <SettingsIcon className="size-4" />
          </button>
        }
      />

      <div className="flex flex-col gap-3 p-4">
        {loading ? (
          <Card padding="md">
            <div className="flex items-center gap-3 text-sm text-text-muted">
              <span className="size-4 animate-spin rounded-full border-2 border-brand-500 border-r-transparent" />
              Loading your setup…
            </div>
          </Card>
        ) : resumeMeta ? (
          <Card padding="sm" className="border-brand-200 bg-brand-50/50">
            <div className="flex items-start gap-3">
              <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-brand-100 text-brand-700">
                <FileIcon className="size-4" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-medium uppercase tracking-wide text-brand-700">Base resume</p>
                <p className="truncate text-sm font-medium text-text">{resumeMeta.filename}</p>
              </div>
              <CheckCircleIcon className="size-5 shrink-0 text-success-text" />
            </div>
          </Card>
        ) : (
          <Alert variant="warning" title="No base resume yet">
            <button type="button" onClick={openOptions} className="font-medium underline underline-offset-2">
              Upload one in settings
            </button>{" "}
            before tailoring.
          </Alert>
        )}

        <Button
          size="lg"
          disabled={!resumeMeta || scraping}
          loading={scraping}
          icon={!scraping ? <ScanIcon className="size-4" /> : undefined}
          onClick={handleScrape}
        >
          {scraping ? "Scanning page…" : "Scan this page for a job posting"}
        </Button>

        {jobPosting && (
          <Card padding="md">
            <CardHeader className="mb-3">
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle as="h3">Job description</CardTitle>
                <Badge variant="brand">{jobPosting.extractionMethod}</Badge>
              </div>
              {jobPosting.title && (
                <CardDescription className="mt-1 font-medium text-text">{jobPosting.title}</CardDescription>
              )}
            </CardHeader>

            <Textarea
              readOnly={jobPosting.extractionMethod !== "manual"}
              value={jobPosting.descriptionText}
              onChange={(e) => setJobPosting({ ...jobPosting, descriptionText: e.target.value })}
              rows={6}
              className="font-mono text-xs leading-relaxed"
            />

            <Button
              size="lg"
              className="mt-3"
              disabled={!resumeMeta || tailoring}
              loading={tailoring}
              icon={!tailoring ? <SparklesIcon className="size-4" /> : undefined}
              onClick={handleTailor}
            >
              {tailoring ? "Tailoring… (this can take a moment)" : "Tailor for this job"}
            </Button>

            {tailorError && (
              <Alert variant="error" className="mt-3">
                {tailorError}
              </Alert>
            )}
          </Card>
        )}

        {scrapeError && !jobPosting && (
          <Card padding="md">
            <Alert variant="error" title="Couldn't extract a job posting">
              {scrapeError}
            </Alert>

            <p className="mb-2 mt-4 text-sm text-text-muted">Paste the job description manually instead:</p>
            <Textarea
              value={manualText}
              onChange={(e) => setManualText(e.target.value)}
              rows={6}
              placeholder="Paste job description here…"
              className="text-xs leading-relaxed"
            />
            <Button
              size="lg"
              variant="secondary"
              className="mt-3"
              onClick={useManualText}
              disabled={!manualText.trim()}
            >
              Use this text
            </Button>
          </Card>
        )}
      </div>
    </div>
  );
}

function openOptions(e) {
  e.preventDefault();
  chrome.runtime.openOptionsPage();
}
