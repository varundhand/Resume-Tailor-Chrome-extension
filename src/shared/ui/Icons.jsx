/** @param {import('react').SVGProps<SVGSVGElement>} props */
export function LogoIcon(props) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <rect x="3" y="2" width="18" height="20" rx="2.5" className="fill-brand-600" />
      <path
        d="M7 8h10M7 12h10M7 16h6"
        stroke="white"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
      <path
        d="M16 15.5l1.5 1.5L20 14"
        stroke="#a5b4fc"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** @param {import('react').SVGProps<SVGSVGElement>} props */
export function ScanIcon(props) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" {...props}>
      <path
        d="M3 7V5.5A1.5 1.5 0 0 1 4.5 4H7M13 4h2.5A1.5 1.5 0 0 1 17 5.5V7M17 13v1.5A1.5 1.5 0 0 1 15.5 16H13M7 16H4.5A1.5 1.5 0 0 1 3 14.5V13"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <circle cx="10" cy="10" r="2.5" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

/** @param {import('react').SVGProps<SVGSVGElement>} props */
export function SparklesIcon(props) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" {...props}>
      <path
        d="M10 2.5l1.1 3.4h3.6l-2.9 2.1 1.1 3.4L10 11.3l-2.9 2.1 1.1-3.4-2.9-2.1h3.6L10 2.5z"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
      <path d="M16.5 3v2M17.5 4h-2" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

/** @param {import('react').SVGProps<SVGSVGElement>} props */
export function SettingsIcon(props) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" {...props}>
      <circle cx="10" cy="10" r="2.25" stroke="currentColor" strokeWidth="1.5" />
      <path
        d="M10 2.5v1.75M10 15.75V17.5M17.5 10h-1.75M4.25 10H2.5M15.1 4.9l-1.24 1.24M6.14 13.86l-1.24 1.24M15.1 15.1l-1.24-1.24M6.14 6.14 4.9 4.9"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** @param {import('react').SVGProps<SVGSVGElement>} props */
export function DownloadIcon(props) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" {...props}>
      <path
        d="M10 3v9m0 0 3.5-3.5M10 12 6.5 8.5M4 14.5v1A1.5 1.5 0 0 0 5.5 17h9a1.5 1.5 0 0 0 1.5-1.5v-1"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** @param {import('react').SVGProps<SVGSVGElement>} props */
export function CheckCircleIcon(props) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" {...props}>
      <circle cx="10" cy="10" r="7" stroke="currentColor" strokeWidth="1.5" />
      <path d="M6.5 10.2 8.8 12.5 13.5 7.8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** @param {import('react').SVGProps<SVGSVGElement>} props */
export function AlertCircleIcon(props) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" {...props}>
      <circle cx="10" cy="10" r="7" stroke="currentColor" strokeWidth="1.5" />
      <path d="M10 6.5v4M10 13.5h.01" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
    </svg>
  );
}

/** @param {import('react').SVGProps<SVGSVGElement>} props */
export function FileIcon(props) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" {...props}>
      <path
        d="M6 2.5h5.5L15 6v10.5A1.5 1.5 0 0 1 13.5 18h-7A1.5 1.5 0 0 1 5 16.5v-13A1.5 1.5 0 0 1 6.5 2H6z"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <path d="M11.5 2.5V6H15" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  );
}

/** @param {import('react').SVGProps<SVGSVGElement>} props */
export function LoaderIcon(props) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" {...props}>
      <circle cx="10" cy="10" r="7" stroke="currentColor" strokeWidth="1.75" opacity="0.25" />
      <path
        d="M10 3a7 7 0 0 1 7 7"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        className="origin-center animate-spin"
      />
    </svg>
  );
}
