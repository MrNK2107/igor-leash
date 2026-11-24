import { useIgor, useIgorStore } from '../context';
import { frameIndex, SPEEDS } from '../store';

/** Play / pause / step / restart / speed, and the tick counter. */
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
    <div className="stage-controls" role="toolbar" aria-label="Playback and view controls">
      <div className="control-group">
        <button type="button" className="btn" disabled={!has} onClick={() => act.restart()}>
          <span aria-hidden="true">⏮ </span>Restart
        </button>
        <button
          type="button"
          className="btn btn-primary"
          disabled={!has}
          aria-pressed={playing}
          onClick={() => store.getState().togglePlay()}
        >
          {playing ? (
            <>
              <span aria-hidden="true">⏸ </span>Pause
            </>
          ) : (
            <>
              <span aria-hidden="true">▶ </span>Play
            </>
          )}
        </button>
        <button type="button" className="btn" disabled={!has} onClick={() => act.step()}>
          <span aria-hidden="true">⏭ </span>Step
        </button>
        <span className="tick-readout mono" aria-label="Playback position">
          {has ? `tick ${index}/${total}` : 'no plan yet'}
        </span>
      </div>
      <div className="control-group" role="group" aria-label="Playback speed">
        {SPEEDS.map((s) => (
          <button
            key={s}
            type="button"
            className="btn btn-small"
            aria-pressed={speed === s}
            onClick={() => store.getState().setSpeed(s)}
          >
            {s}x
          </button>
        ))}
      </div>
      <div className="control-group" role="group" aria-label="Camera view">
        <button
          type="button"
          className="btn btn-small"
          aria-pressed={view === 'perspective'}
          onClick={() => store.getState().setView('perspective')}
        >
          3D
        </button>
        <button
          type="button"
          className="btn btn-small"
          aria-pressed={view === 'top'}
          onClick={() => store.getState().setView('top')}
        >
          2D top-down
        </button>
      </div>
    </div>
  );
}
