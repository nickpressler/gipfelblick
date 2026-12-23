interface LogoProps {
  size?: number;
  className?: string;
}

/** Gipfelblick mark: a sunlit summit above a winding river, inside a pine tile. */
export function LogoMark({ size = 40, className }: LogoProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <rect x="1" y="1" width="62" height="62" rx="17" fill="#102a22" />
      <rect x="1.75" y="1.75" width="60.5" height="60.5" rx="16.25" stroke="#d9f36b" strokeOpacity="0.55" strokeWidth="1.5" />
      <g stroke="#ffffff" strokeOpacity="0.09" strokeWidth="1.2" fill="none">
        <ellipse cx="32" cy="42" rx="25" ry="14" />
        <ellipse cx="32" cy="42" rx="18" ry="10" />
      </g>
      <circle cx="43.5" cy="20.5" r="6.6" fill="#d9f36b" />
      <path d="M8.5 47.5 L22.3 25.4 C23.4 23.6 24.9 23.6 26 25.4 L33.1 36.8 L38.6 29.2 C39.7 27.5 41.1 27.5 42.2 29.2 L55.5 47.5 Z" fill="#f5f0e4" />
      <path d="M30.2 32.2 L33.1 36.8 L35.6 33.2 L39.2 38.4 L25.5 38.4 Z" fill="#102a22" fillOpacity="0.16" />
      <path d="M9 53.4 C18 49.8 24 55.8 33 52.9 C40.5 50.5 47 50.4 55 53.4" stroke="#d9f36b" strokeWidth="2.8" strokeLinecap="round" />
    </svg>
  );
}
