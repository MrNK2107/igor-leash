import type { ReactNode } from 'react';
import { useIgor, useIgorStore } from '../context';
import { frameIndex, SPEEDS } from '../store';

function Icon(props: { children: ReactNode }) {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 12 12"
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
    >
      {props.children}
    </svg>
  );
}

/** One compact toolbar: play / pause / step / restart, speed, view. Segmented controls, 32px high. */
export function Playback() {
  const store = useIgorStore();
  const has = useIgor((s) => s.playback !== null);
  const playing = useIgor((s) => s.playback?.playing ?? false);
  const index = useIgor((s) => (s.playback === null ? 0 : frameIndex(s.playback)));
  const total = useIgor((s) => (s.playback === null ? 0 : s.playback.frames.length - 1));
  const speed = useIgor((s) => s.speed);
  const view = useIgor((s) => s.view);
  const act = store.getState();

  return (
    <div className="stage-toolbar" role="toolbar" aria-label="Playback and view controls">
      <div className="seg" role="group" aria-label="Playback">
        <button type="button" className="btn" disabled={!has} onClick={() => act.restart()}>
          <Icon>
            <path d="M1 1h2v10H1zM11 1v10L4 6z" />
          </Icon>
          Restart
        </button>
        <button
          type="button"
          className="btn"
          disabled={!has}
          aria-pressed={playing}
          onClick={() => store.getState().togglePlay()}
        >
          {playing ? (
            <>
              <Icon>
                <path d="M2 1h3v10H2zM7 1h3v10H7z" />
              </Icon>
              Pause
            </>
          ) : (
            <>
              <Icon>
                <path d="M2 1l9 5-9 5z" />
              </Icon>
              Play
            </>
          )}
        </button>
        <button type="button" className="btn" disabled={!has} onClick={() => act.step()}>
          <Icon>
            <path d="M1 1l7 5-7 5zM9 1h2v10H9z" />
          </Icon>
          Step
        </button>
      </div>
      <span className="tick-readout mono" aria-label="Playback position">
        {has ? `tick ${index}/${total}` : 'no plan yet'}
      </span>
      <span className="toolbar-spacer" />
      <div className="seg" role="group" aria-label="Playback speed">
        {SPEEDS.map((s) => (
          <button
            key={s}
            type="button"
            className="btn mono"
            aria-pressed={speed === s}
            onClick={() => store.getState().setSpeed(s)}
          >
            {s}x
          </button>
        ))}
      </div>
      <div className="seg" role="group" aria-label="Camera view">
        <button
          type="button"
          className="btn"
          aria-pressed={view === 'perspective'}
          onClick={() => store.getState().setView('perspective')}
        >
          3D
        </button>
        <button
          type="button"
          className="btn"
          aria-pressed={view === 'top'}
          onClick={() => store.getState().setView('top')}
        >
          2D top-down
        </button>
      </div>
    </div>
  );
}
