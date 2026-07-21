import { LogoIcon } from "./Icons.jsx";

/**
 * @param {import('react').HTMLAttributes<HTMLElement> & {
 *   title: string;
 *   subtitle?: string;
 *   actions?: import('react').ReactNode;
 *   compact?: boolean;
 * }} props
 */
export function AppHeader({ title, subtitle, actions, compact = false, className = "", ...rest }) {
  return (
    <header
      className={`flex items-start justify-between gap-3 border-b border-border bg-white ${compact ? "px-4 py-3" : "px-6 py-5"} ${className}`}
      {...rest}
    >
      <div className="flex min-w-0 items-center gap-3">
        <div
          className={`flex shrink-0 items-center justify-center rounded-xl bg-brand-600 shadow-sm ${compact ? "size-9" : "size-10"}`}
        >
          <LogoIcon className={compact ? "size-5" : "size-6"} />
        </div>
        <div className="min-w-0">
          <h1 className={`truncate font-semibold tracking-tight text-text ${compact ? "text-sm" : "text-lg"}`}>
            {title}
          </h1>
          {subtitle && (
            <p className={`truncate text-text-muted ${compact ? "text-xs" : "text-sm"}`}>{subtitle}</p>
          )}
        </div>
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </header>
  );
}
