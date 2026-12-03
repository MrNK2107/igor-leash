import { useContext, useId } from 'react';
import { useIgor, useIgorStore } from '../context';
import { modeBadge, RULE_IDS } from '../store';
import { splitDetail } from './ModeBadge';
import { SpeechContext, VOICE_NOTE, VOICE_UNSUPPORTED } from './Mic';

/**
 * SCOPE: what this simulation is and is not, in plain words, and the push-to-talk opt-in
 * (igor-amr requirement 13.1: off by default, with the note on where the audio goes).
 */
export function ScopePanel() {
  const store = useIgorStore();
  const world = useIgor((s) => s.generated);
  const robots = useIgor((s) => s.world.robots.length);
  const voice = useIgor((s) => s.voice);
  const ros = useIgor((s) => s.ros.status);
  const mode = useIgor((s) => s.mode);
  const liveEnabled = useIgor((s) => s.liveEnabled);
  const health = useIgor((s) => s.health);
  const lastReply = useIgor((s) => s.lastReply);
  const speech = useContext(SpeechContext);
  // The top bar keeps the badge only; the Live AI reason is shown here (once) and as its tooltip.
  const live = splitDetail(modeBadge({ liveEnabled, health, lastReply }).detail).short;
  const noteId = useId();
  return (
    <section className="panel scope" aria-label="Scope">
      <h2 className="panel-title">Scope</h2>
      <p className="scope-text">
        {world.name}: a {world.size.width} x {world.size.depth} m warehouse from seed{' '}
        <span className="mono">{world.seed}</span>, {robots} robots (1 and 2 carry lidar and
        camera).
      </p>
      <p className="scope-text">
        1 m grid, one move per tick, battery 1 % per metre, simplified timing. Leash checks every
        plan against {RULE_IDS.length} rules ({RULE_IDS[0]}-{RULE_IDS[RULE_IDS.length - 1]}) before
        anything moves. Not a robot controller.
      </p>
      {mode === 'recording' ? null : (
        <p className="scope-text" data-testid="scope-live">
          {live}
        </p>
      )}
      <p className="scope-text scope-ros" data-testid="scope-ros">
        {mode === 'recording'
          ? 'Gazebo recording: a real ROS 2 Jazzy + Gazebo Harmonic run, replayed here from its MCAP flight recorder. The Python gate and Z3 verdicts are the ones the ROS side logged.'
          : ros === 'live'
            ? 'ROS live: an approved plan also passes the Python gate and a Z3 proof, then drives the robots in Gazebo.'
            : 'ROS mode needs a machine with ROS 2 Jazzy and Gazebo: the plan also passes a Python gate and a Z3 proof, then drives the robots there. This page is local only.'}{' '}
        Setup: <span className="mono">ros/README.md</span>.
      </p>
      <div className="scope-voice">
        {speech === undefined ? (
          <p className="scope-text" data-testid="voice-unsupported">
            {VOICE_UNSUPPORTED}
          </p>
        ) : (
          <>
            <label className="layer">
              <input
                type="checkbox"
                checked={voice}
                aria-describedby={voice ? noteId : undefined}
                onChange={(e) => store.getState().setVoice(e.target.checked)}
              />
              <span>Push-to-talk voice commands</span>
            </label>
            {voice ? (
              <p className="scope-note" id={noteId}>
                {VOICE_NOTE}
              </p>
            ) : null}
          </>
        )}
      </div>
    </section>
  );
}
