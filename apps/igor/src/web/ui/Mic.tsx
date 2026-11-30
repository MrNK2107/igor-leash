import { useEffect, useRef, useState } from 'react';
import { useIgorStore } from '../context';

/** The slice of the Web Speech API we use. */
export interface RecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: RecognitionEventLike) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
  start(): void;
  stop(): void;
}
export interface RecognitionEventLike {
  results: ArrayLike<ArrayLike<{ transcript: string }>>;
}
export type RecognitionCtor = new () => RecognitionLike;

/** The browser's speech recognition constructor, if there is one. */
export function detectSpeech(win: object | undefined): RecognitionCtor | undefined {
  if (win === undefined) return undefined;
  const w = win as {
    SpeechRecognition?: RecognitionCtor;
    webkitSpeechRecognition?: RecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
}

/**
 * Mic button, rendered only when Web Speech exists. The transcript goes into the command bar;
 * the operator reads it and presses Enter themselves. It never submits.
 */
export function Mic(props: { ctor?: RecognitionCtor | undefined }) {
  const store = useIgorStore();
  const Ctor = props.ctor ?? detectSpeech(typeof window === 'undefined' ? undefined : window);
  const [listening, setListening] = useState(false);
  const rec = useRef<RecognitionLike | null>(null);

  useEffect(() => () => rec.current?.stop(), []);

  if (Ctor === undefined) return null;

  const toggle = () => {
    if (listening) {
      rec.current?.stop();
      return;
    }
    const r = new Ctor();
    r.lang = 'en-US';
    r.interimResults = false;
    r.maxAlternatives = 1;
    r.onresult = (e) => {
      const text = Array.from(e.results)
        .map((alt) => alt[0]?.transcript ?? '')
        .join(' ')
        .trim();
      if (text !== '') store.getState().setDraft(text);
    };
    r.onend = () => setListening(false);
    r.onerror = () => setListening(false);
    rec.current = r;
    setListening(true);
    r.start();
  };

  return (
    <button
      type="button"
      className="btn btn-icon"
      aria-pressed={listening}
      aria-label={listening ? 'Stop listening' : 'Speak a command'}
      title="Speak a command (fills the bar, you press Enter)"
      onClick={toggle}
    >
      <svg
        width="14"
        height="14"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        focusable="false"
      >
        <rect x="9" y="3" width="6" height="12" rx="3" />
        <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
      </svg>
      <span className="btn-text">{listening ? 'Listening' : 'Speak'}</span>
    </button>
  );
}
