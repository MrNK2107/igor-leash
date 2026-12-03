import { createContext, useContext, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useIgor, useIgorStore } from '../context';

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

/** Web Speech support, provided once by the App (tests pass a fake or nothing). */
export const SpeechContext = createContext<RecognitionCtor | undefined>(undefined);

export const VOICE_NOTE =
  "Voice uses your browser's speech service; Chrome sends the audio to Google.";
export const VOICE_UNSUPPORTED = 'Voice needs Chrome or Edge.';

const typingTarget = (t: EventTarget | null): boolean =>
  t instanceof HTMLElement &&
  (/^(INPUT|TEXTAREA|SELECT|BUTTON|A)$/.test(t.tagName) || t.isContentEditable);

/**
 * Push-to-talk in the top bar (igor-amr requirement 13): hold the button, or hold Space anywhere
 * outside a text field, and speak; release to stop. Off until the SCOPE panel enables it, absent
 * without Web Speech. The transcript goes into the command bar; it is never submitted: the
 * operator reads it and presses Enter.
 */
export function Mic() {
  const store = useIgorStore();
  const Ctor = useContext(SpeechContext);
  const enabled = useIgor((s) => s.voice);
  const [listening, setListening] = useState(false);
  const rec = useRef<RecognitionLike | null>(null);

  const start = () => {
    if (Ctor === undefined || rec.current !== null) return;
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
    const done = () => {
      rec.current = null;
      setListening(false);
    };
    r.onend = done;
    r.onerror = done;
    rec.current = r;
    setListening(true);
    try {
      r.start();
    } catch {
      done();
    }
  };
  const stop = () => rec.current?.stop();

  // hold Space outside text fields and buttons: the same as holding the button
  useEffect(() => {
    if (!enabled || Ctor === undefined) return;
    const down = (e: globalThis.KeyboardEvent) => {
      if (e.code !== 'Space' || e.repeat || typingTarget(e.target)) return;
      e.preventDefault();
      start();
    };
    const up = (e: globalThis.KeyboardEvent) => {
      if (e.code !== 'Space' || typingTarget(e.target)) return;
      stop();
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  });
  useEffect(() => () => rec.current?.stop(), []);

  if (!enabled || Ctor === undefined) return null;

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) {
      e.preventDefault();
      start();
    }
  };
  const onKeyUp = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      stop();
    }
  };

  return (
    <button
      type="button"
      className={listening ? 'btn btn-ptt btn-ptt-on' : 'btn btn-ptt'}
      aria-pressed={listening}
      aria-label={listening ? 'Listening, release to stop' : 'Hold to talk'}
      title="Hold to talk (or hold Space). The words go into the command bar; you press Enter."
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture?.(e.pointerId);
        start();
      }}
      onPointerUp={stop}
      onPointerCancel={stop}
      onKeyDown={onKeyDown}
      onKeyUp={onKeyUp}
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
      <span className="btn-text">{listening ? 'Listening' : 'Hold to talk'}</span>
    </button>
  );
}
