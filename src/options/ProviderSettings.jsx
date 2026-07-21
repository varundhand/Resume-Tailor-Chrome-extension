import { useEffect, useState } from "react";
import { getProviderSettings, setProviderSettings } from "../shared/storage.js";
import { ANTHROPIC_MODELS, GEMINI_MODELS } from "../shared/modelCatalog.js";
import { Badge } from "../shared/ui/Badge.jsx";
import { Button } from "../shared/ui/Button.jsx";
import { Card, CardDescription, CardHeader, CardTitle } from "../shared/ui/Card.jsx";
import { FormField, Input, Select } from "../shared/ui/FormField.jsx";
import { CheckCircleIcon } from "../shared/ui/Icons.jsx";

/** @type {import('../shared/types.js').ProviderSettings} */
const DEFAULT_SETTINGS = {
  activeProvider: "anthropic",
  anthropic: { apiKey: "", model: ANTHROPIC_MODELS[0] },
  gemini: { apiKey: "", model: GEMINI_MODELS[0] },
};

export function ProviderSettings() {
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    getProviderSettings().then((existing) => {
      if (existing) setSettings(existing);
    });
  }, []);

  function updateProvider(providerId, patch) {
    setSettings((prev) => ({
      ...prev,
      [providerId]: { ...prev[providerId], ...patch },
    }));
    setSaved(false);
  }

  async function handleSave() {
    await setProviderSettings(settings);
    setSaved(true);
  }

  return (
    <Card padding="lg">
      <CardHeader>
        <CardTitle>LLM provider</CardTitle>
        <CardDescription>
          Both Anthropic (pay-as-you-go, roughly $0.01–0.05 per tailoring request) and Gemini (free tier)
          are supported. Keys are stored locally in this browser and sent only directly to the selected
          provider.
        </CardDescription>
      </CardHeader>

      <fieldset className="mb-6 rounded-xl border border-border bg-surface-muted/60 p-4">
        <legend className="px-1 text-sm font-medium text-text">Active provider</legend>
        <div className="mt-2 flex flex-wrap gap-3">
          <ProviderOption
            id="anthropic"
            label="Anthropic (Claude)"
            description="Best quality"
            checked={settings.activeProvider === "anthropic"}
            onChange={() => {
              setSettings((prev) => ({ ...prev, activeProvider: "anthropic" }));
              setSaved(false);
            }}
          />
          <ProviderOption
            id="gemini"
            label="Google Gemini"
            description="Free tier available"
            checked={settings.activeProvider === "gemini"}
            onChange={() => {
              setSettings((prev) => ({ ...prev, activeProvider: "gemini" }));
              setSaved(false);
            }}
          />
        </div>
      </fieldset>

      <div className="space-y-6">
        <ProviderFields
          title="Anthropic"
          active={settings.activeProvider === "anthropic"}
          apiKeyHref="https://console.anthropic.com/settings/keys"
          models={ANTHROPIC_MODELS}
          value={settings.anthropic}
          onChange={(patch) => updateProvider("anthropic", patch)}
        />

        <ProviderFields
          title="Google Gemini"
          active={settings.activeProvider === "gemini"}
          apiKeyHref="https://aistudio.google.com/app/apikey"
          models={GEMINI_MODELS}
          value={settings.gemini}
          onChange={(patch) => updateProvider("gemini", patch)}
        />
      </div>

      <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-border pt-6">
        <Button onClick={handleSave}>Save provider settings</Button>
        {saved && (
          <span className="inline-flex items-center gap-1.5 text-sm font-medium text-success-text">
            <CheckCircleIcon className="size-4" />
            Saved
          </span>
        )}
      </div>
    </Card>
  );
}

/**
 * @param {{
 *   id: string;
 *   label: string;
 *   description: string;
 *   checked: boolean;
 *   onChange: () => void;
 * }} props
 */
function ProviderOption({ id, label, description, checked, onChange }) {
  return (
    <label
      htmlFor={id}
      className={`flex min-w-[180px] flex-1 cursor-pointer items-start gap-3 rounded-lg border px-3 py-3 transition-colors ${
        checked
          ? "border-brand-400 bg-brand-50 ring-2 ring-brand-500/20"
          : "border-border bg-white hover:border-border-strong"
      }`}
    >
      <input
        id={id}
        type="radio"
        name="activeProvider"
        checked={checked}
        onChange={onChange}
        className="mt-1 accent-brand-600"
      />
      <span>
        <span className="block text-sm font-medium text-text">{label}</span>
        <span className="block text-xs text-text-muted">{description}</span>
      </span>
    </label>
  );
}

/**
 * @param {{
 *   title: string;
 *   active: boolean;
 *   apiKeyHref: string;
 *   models: string[];
 *   value: { apiKey: string; model: string };
 *   onChange: (patch: Partial<{ apiKey: string; model: string }>) => void;
 * }} props
 */
function ProviderFields({ title, active, apiKeyHref, models, value, onChange }) {
  return (
    <div className={`rounded-xl border p-4 transition-opacity ${active ? "border-brand-200 bg-brand-50/30" : "border-border opacity-80"}`}>
      <div className="mb-4 flex items-center gap-2">
        <h3 className="text-sm font-semibold text-text">{title}</h3>
        {active && <Badge variant="brand">Active</Badge>}
      </div>

      <div className="space-y-4">
        <FormField
          label="API key"
          hint={
            <>
              Get one at{" "}
              <a
                href={apiKeyHref}
                target="_blank"
                rel="noreferrer"
                className="font-medium text-brand-600 underline underline-offset-2 hover:text-brand-700"
              >
                {new URL(apiKeyHref).hostname}
              </a>
            </>
          }
        >
          <Input
            type="password"
            value={value.apiKey}
            onChange={(e) => onChange({ apiKey: e.target.value })}
            placeholder="Paste your API key"
            autoComplete="off"
          />
        </FormField>

        <FormField label="Model">
          <Select value={value.model} onChange={(e) => onChange({ model: e.target.value })}>
            {models.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </Select>
        </FormField>
      </div>
    </div>
  );
}
