/**
 * @param {import('react').HTMLAttributes<HTMLDivElement> & {
 *   padding?: 'none' | 'sm' | 'md' | 'lg';
 * }} props
 */
export function Card({ padding = "md", className = "", children, ...rest }) {
  const paddingClass = {
    none: "",
    sm: "p-3",
    md: "p-4",
    lg: "p-6",
  }[padding];

  return (
    <div
      className={`rounded-xl border border-border bg-surface shadow-[var(--shadow-card)] ${paddingClass} ${className}`}
      {...rest}
    >
      {children}
    </div>
  );
}

/** @param {import('react').HTMLAttributes<HTMLDivElement>} props */
export function CardHeader({ className = "", children, ...rest }) {
  return (
    <div className={`mb-4 ${className}`} {...rest}>
      {children}
    </div>
  );
}

/**
 * @param {import('react').HTMLAttributes<HTMLHeadingElement> & { as?: 'h1' | 'h2' | 'h3' }} props
 */
export function CardTitle({ as: Tag = "h2", className = "", children, ...rest }) {
  const sizeClass =
    Tag === "h1" ? "text-xl font-semibold tracking-tight" : "text-base font-semibold tracking-tight";
  return (
    <Tag className={`text-text ${sizeClass} ${className}`} {...rest}>
      {children}
    </Tag>
  );
}

/** @param {import('react').HTMLAttributes<HTMLParagraphElement>} props */
export function CardDescription({ className = "", children, ...rest }) {
  return (
    <p className={`mt-1 text-sm leading-relaxed text-text-muted ${className}`} {...rest}>
      {children}
    </p>
  );
}
