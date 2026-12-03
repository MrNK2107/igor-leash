import type { ReactNode } from 'react';
import { useIgor, useIgorStore } from '../context';
import { frameIndex, SPEEDS } from '../store';
import { secondsText } from '../replay/player';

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

/** Restart / Play-Pause / Step and the tick readout, for the top bar. */
export function PlaybackControls() {
  const store = useIgorStore();
  const recording = useIgor((s) => s.mode === 'recording');
  const has = useIgor((s) =>
    s.mode === 'recording' ? s.recording.status === 'ready' : s.playback !== null,
  );
  const playing = useIgor((s) =>
    s.mode === 'recording'
      ? s.recording.status === 'ready' && s.recording.playing
      : (s.playback?.playing ?? false),
  );
  const index = useIgor((s) => (s.playback === null ? 0 : frameIndex(s.playback)));
  const total = useIgor((s) => (s.playback === null ? 0 : s.playback.frames.length - 1));
  // the recording reads in sim seconds, a tenth at a time
  const recText = useIgor((s) =>
    s.recording.status === 'ready'
      ? `${secondsText(s.recording.position - s.recording.replay.startMs)}/${secondsText(s.recording.replay.endMs - s.recording.replay.startMs)} s`
      : 'loading',
  );
  const act = store.getState();
  return (
    <div className="tb-group" role="group" aria-label="Playback">
      <div className="seg">
        <button
          type="button"
          className="btn btn-icon-only"
          disabled={!has}
          aria-label="Restart"
          title="Restart from the beginning"
          onClick={() => act.restart()}
        >
          <Icon>
            <path d="M1 1h2v10H1zM11 1v10L4 6z" />
          </Icon>
        </button>
        <button
          type="button"
          className={playing ? 'btn btn-play btn-play-on' : 'btn btn-play'}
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
        <button
          type="button"
          className="btn btn-icon-only"
          disabled={!has}
          aria-label="Step one tick"
          title="Step one tick"
          onClick={() => act.step()}
        >
          <Icon>
            <path d="M1 1l7 5-7 5zM9 1h2v10H9z" />
          </Icon>
        </button>
      </div>
      <span className="tick-readout mono" aria-label="Playback position">
        {recording ? `t ${recText}` : has ? `tick ${index}/${total}` : 'no plan'}
      </span>
    </div>
  );
}

/** Playback speed, a segmented control. */
export function SpeedControl() {
  const store = useIgorStore();
  const speed = useIgor((s) => s.speed);
  return (
    <div className="tb-group tb-speed">
      <span className="tb-label" id="speed-label">
        Speed
      </span>
      <div className="seg" role="group" aria-labelledby="speed-label">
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
    </div>
  );
}

/** 3D / 2D top-down, overlaid on the stage's top-right corner. */
export function ViewToggle() {
  const store = useIgorStore();
  const view = useIgor((s) => s.view);
  return (
    <div className="seg stage-seg" role="group" aria-label="Camera view">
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
  );
}
