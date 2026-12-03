/** The verdict pill: text plus an icon, never colour alone. */
export function Pill(props: { tone: 'ok' | 'bad' | 'neutral'; children: string }) {
  return (
    <h2 className={`pill pill-${props.tone}`} tabIndex={-1}>
      <svg
        viewBox="0 0 16 16"
        width="14"
        height="14"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        focusable="false"
      >
        {props.tone === 'ok' ? (
          <path d="M3 8.5l3.2 3.2L13 4.8" />
        ) : props.tone === 'bad' ? (
          <path d="M4 4l8 8M12 4l-8 8" />
        ) : (
          <path d="M8 4.5v4.5M8 11.5v.01" />
        )}
      </svg>
      {props.children}
    </h2>
  );
}
