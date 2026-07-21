import { forwardRef } from "react";

/**
 * @param {import('react').LabelHTMLAttributes<HTMLLabelElement> & {
 *   label: string;
 *   hint?: string;
 *   children: import('react').ReactNode;
 * }} props
 */
export function FormField({ label, hint, className = "", children, ...rest }) {
  return (
    <label className={`block ${className}`} {...rest}>
      <span className="mb-1.5 block text-sm font-medium text-text">{label}</span>
      {hint && <span className="mb-1.5 block text-xs text-text-muted">{hint}</span>}
      {children}
    </label>
  );
}

const inputBase =
  "w-full rounded-lg border border-border bg-white px-3 py-2 text-sm text-text shadow-sm transition-colors placeholder:text-text-subtle focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-500/20 disabled:cursor-not-allowed disabled:bg-surface-muted disabled:opacity-70";

/** @param {import('react').InputHTMLAttributes<HTMLInputElement>} props */
export function Input({ className = "", ...rest }) {
  return <input className={`${inputBase} ${className}`} {...rest} />;
}

/** @param {import('react').TextareaHTMLAttributes<HTMLTextAreaElement>} props */
export function Textarea({ className = "", ...rest }) {
  return (
    <textarea
      className={`${inputBase} resize-y leading-relaxed ${className}`}
      {...rest}
    />
  );
}

/** @param {import('react').SelectHTMLAttributes<HTMLSelectElement>} props */
export function Select({ className = "", children, ...rest }) {
  return (
    <select className={`${inputBase} ${className}`} {...rest}>
      {children}
    </select>
  );
}

/** @param {import('react').InputHTMLAttributes<HTMLInputElement>} props */
export const FileInput = forwardRef(function FileInput({ className = "", ...rest }, ref) {
  return (
    <input
      ref={ref}
      type="file"
      className={`block w-full cursor-pointer text-sm text-text-muted file:mr-3 file:cursor-pointer file:rounded-md file:border-0 file:bg-brand-50 file:px-3 file:py-2 file:text-sm file:font-medium file:text-brand-700 hover:file:bg-brand-100 ${className}`}
      {...rest}
    />
  );
});
