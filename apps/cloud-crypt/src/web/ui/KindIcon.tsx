import type { Kind } from '../../domain/types';

/** Small inline icons, 16px, drawn with `currentColor`. Decorative: the kind is always also text. */
export function KindIcon(props: { kind: Kind }) {
  return (
    <svg
      className="kind-icon"
      viewBox="0 0 16 16"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.25"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {props.kind === 'instance-group' ? (
        <>
          <rect x="2" y="2.5" width="12" height="4" rx="1" />
          <rect x="2" y="9.5" width="12" height="4" rx="1" />
          <path d="M4.5 4.5h.01M4.5 11.5h.01" />
        </>
      ) : props.kind === 'bucket' ? (
        <>
          <ellipse cx="8" cy="4.5" rx="5" ry="1.6" />
          <path d="M3 4.5l1.2 8a1 1 0 0 0 1 .85h5.6a1 1 0 0 0 1-.85l1.2-8" />
        </>
      ) : (
        <>
          <ellipse cx="8" cy="4" rx="5" ry="2" />
          <path d="M3 4v8c0 1.1 2.2 2 5 2s5-.9 5-2V4" />
          <path d="M3 8c0 1.1 2.2 2 5 2s5-.9 5-2" />
        </>
      )}
    </svg>
  );
}

export const KIND_LABEL: Readonly<Record<Kind, string>> = {
  'instance-group': 'Instance group',
  bucket: 'Bucket',
  database: 'Database',
};
