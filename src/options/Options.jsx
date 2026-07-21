import { ResumeUpload } from "./ResumeUpload.jsx";
import { ProviderSettings } from "./ProviderSettings.jsx";
import { AppHeader } from "../shared/ui/AppHeader.jsx";

export function Options() {
  return (
    <div className="app-shell min-h-screen">
      <AppHeader title="Resume Tailor" subtitle="Settings & configuration" />

      <main className="options-shell space-y-6">
        <ResumeUpload />
        <ProviderSettings />
      </main>
    </div>
  );
}
