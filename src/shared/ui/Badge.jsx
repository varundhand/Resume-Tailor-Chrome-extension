/**
 * @param {import('react').HTMLAttributes<HTMLSpanElement> & {
 *   variant?: 'default' | 'success' | 'warning' | 'error' | 'brand';
 * }} props
 */
export function Badge({ variant = "default", className = "", children, ...rest }) {
  const variants = {
    default: "bg-surface-muted text-text-muted border-border",
    success: "bg-success-bg text-success-text border-success-border",
    warning: "bg-warning-bg text-warning-text border-warning-border",
    error: "bg-error-bg text-error-text border-error-border",
    brand: "bg-brand-50 text-brand-700 border-brand-200",
  };

  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium leading-none ${variants[variant]} ${className}`}
      {...rest}
    >
      {children}
    </span>
  );
}
