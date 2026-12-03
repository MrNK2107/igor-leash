import { useId } from 'react';
import { MAP_IDS, scenariosFor, type MapId } from '../../world';
import { useIgor, useIgorStore } from '../context';
import { RosControls } from './EStop';
import { Mic } from './Mic';
import { ModeBadge } from './ModeBadge';
import { PlaybackControls, SpeedControl } from './Playback';
import { ModeSwitch } from './Recording';

function Mark() {
  // A robot head with a lantern eye: the one decorative element in the top bar.
  return (
    <svg
      className="mark"
      viewBox="0 0 24 24"
      width="22"
      height="22"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinejoin="round"
      strokeLinecap="round"
      aria-hidden="true"
      focusable="false"
    >
      <rect x="4" y="7" width="16" height="12" rx="2" />
      <path d="M12 7V4M9 20v1M15 20v1" />
      <circle cx="12" cy="13" r="2.2" fill="currentColor" stroke="none" />
    </svg>
  );
}

export const PURPOSE = 'Plain-English fleet control, checked by Leash';

/** Map and scenario pickers: a change resets plan, trace and selection and rewrites the URL. */
function WorldPickers() {
  const store = useIgorStore();
  const mapId = useIgor((s) => s.mapId);
  const scenarioId = useIgor((s) => s.scenarioId);
  const mapName = useIgor((s) => s.generated.name);
  // a recording is of one map and scenario; switch back to Scripted to change them
  const busy = useIgor((s) => s.busy || s.mode === 'recording');
  const mapSel = useId();
  const scenSel = useId();
  return (
    <>
      <div className="tb-group">
        <label className="tb-label" htmlFor={mapSel}>
          Map
        </label>
        <select
          id={mapSel}
          className="tb-select"
          value={mapId}
          disabled={busy}
          onChange={(e) => store.getState().setMap(e.target.value as MapId)}
        >
          {MAP_IDS.map((id) => (
            <option key={id} value={id}>
              {id === mapId ? mapName : id}
            </option>
          ))}
        </select>
      </div>
      <div className="tb-group">
        <label className="tb-label" htmlFor={scenSel}>
          Scenario
        </label>
        <select
          id={scenSel}
          className="tb-select"
          value={scenarioId}
          disabled={busy}
          onChange={(e) => store.getState().setScenario(e.target.value)}
        >
          {scenariosFor(mapId).map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </div>
    </>
  );
}

/** PACT-style top bar: identity, console mode, world, playback, mode badge, voice, ROS, reset. */
export function TopBar() {
  const store = useIgorStore();
  const recording = useIgor((s) => s.mode === 'recording');
  return (
    <header className="topbar">
      <div className="brand">
        <Mark />
        <h1 className="wordmark">IGOR</h1>
        <p className="purpose">{PURPOSE}</p>
      </div>
      <ModeSwitch />
      <WorldPickers />
      <PlaybackControls />
      <SpeedControl />
      <span className="toolbar-spacer" />
      <div className="topbar-actions">
        <ModeBadge />
        {recording ? null : <Mic />}
        <RosControls />
        <button type="button" className="btn" onClick={() => store.getState().reset()}>
          Reset
        </button>
        <a className="back-link" href="../">
          All demos
        </a>
      </div>
    </header>
  );
}
