import { AlertCircleIcon, CheckCircleIcon } from "./Icons.jsx";

/**
 * @param {import('react').HTMLAttributes<HTMLDivElement> & {
 *   variant?: 'info' | 'success' | 'warning' | 'error';
 *   title?: string;
 * }} props
 */
export function Alert({ variant = "info", title, className = "", children, ...rest }) {
  const styles = {
    info: {
      box: "bg-surface-muted border-border text-text-muted",
      icon: null,
    },
    success: {
      box: "bg-success-bg border-success-border text-success-text",
      icon: CheckCircleIcon,
    },
    warning: {
      box: "bg-warning-bg border-warning-border text-warning-text",
      icon: AlertCircleIcon,
    },
    error: {
      box: "bg-error-bg border-error-border text-error-text",
      icon: AlertCircleIcon,
    },
  };

  const { box, icon: Icon } = styles[variant];

  return (
    <div
      role="alert"
      className={`flex gap-2.5 rounded-lg border px-3 py-2.5 text-sm leading-relaxed ${box} ${className}`}
      {...rest}
    >
      {Icon && <Icon className="mt-0.5 size-4 shrink-0" />}
      <div className="min-w-0 flex-1">
        {title && <p className="mb-0.5 font-medium">{title}</p>}
        <div>{children}</div>
      </div>
    </div>
  );
}
