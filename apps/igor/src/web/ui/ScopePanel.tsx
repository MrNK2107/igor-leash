import { useContext, useId } from 'react';
import { useIgor, useIgorStore } from '../context';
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
  const speech = useContext(SpeechContext);
  const noteId = useId();
  return (
    <section className="panel scope" aria-label="Scope">
      <h2 className="panel-title">Scope</h2>
      <p className="scope-text">
        {world.name}: a {world.size.width} x {world.size.depth} m warehouse generated from seed{' '}
        <span className="mono">{world.seed}</span>, with {robots} robots. Robots 1 and 2 carry the
        lidar and camera.
      </p>
      <p className="scope-text">
        Plans run on a 1 m grid, one move per tick; battery drops 1 % per metre and timing is
        simplified. Leash checks every plan against 8 rules (S1-S8) before anything moves. In ROS
        mode the same plan also passes a Python gate and a Z3 proof, then drives robots in Gazebo.
        Not a robot controller.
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
