import { useId, useState, type FormEvent } from 'react';
import { useIgor, useIgorStore } from '../context';
import { hashStatus, rosPillText } from '../ros/rosSlice';
import { RosPill } from './RosPill';

/**
 * ROS status pill and the browser E-STOP (igor-amr task 18, browser part). Only in ROS live
 * mode (`?ros=1` and the local leash-bridge answering): E-STOP posts `/estop` at once, no
 * confirmation; releasing it posts `/reset` for the whole fleet and needs a typed reason, as the
 * bridge requires.
 */
export function RosControls() {
  const store = useIgorStore();
  const ros = useIgor((s) => s.ros);
  const map = useIgor((s) => s.mapId);
  const pill = useIgor((s) => (s.rosLive.link === 'off' ? null : rosPillText(s.rosLive, map)));
  const mismatch = useIgor((s) => hashStatus(s.rosLive) === 'mismatch');
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState('');
  const inputId = useId();
  const errorId = useId();

  if (ros.status !== 'live') return <RosPill />;

  const engaged = ros.estop.engaged;
  const onReset = async (e: FormEvent) => {
    e.preventDefault();
    if (reason.trim() === '') return;
    const ok = await store.getState().resetEstop(reason);
    if (ok) {
      setAsking(false);
      setReason('');
    }
  };

  return (
    <div className="ros-controls">
      <span
        className={
          mismatch
            ? 'badge badge-ros badge-ros-mismatch'
            : ros.connected
              ? 'badge badge-ros badge-ros-live'
              : 'badge badge-ros badge-ros-off'
        }
        data-testid="ros-pill"
      >
        {pill ?? (ros.connected ? 'ROS · live' : 'ROS · rosbridge down')}
      </span>
      {engaged ? (
        <>
          <span className="estop-latched" role="status" title={ros.estop.reason}>
            E-STOP ENGAGED
          </span>
          {asking ? (
            <form className="estop-reset" onSubmit={(e) => void onReset(e)}>
              <label htmlFor={inputId} className="sr-only">
                Reason for releasing the e-stop
              </label>
              <input
                id={inputId}
                className="estop-reason"
                type="text"
                value={reason}
                maxLength={200}
                required
                placeholder="Reason (required)"
                aria-describedby={ros.error === null ? undefined : errorId}
                onChange={(e) => setReason(e.target.value)}
              />
              <button
                type="submit"
                className="btn"
                disabled={reason.trim() === '' || ros.pending !== null}
              >
                Release
              </button>
              <button type="button" className="btn" onClick={() => setAsking(false)}>
                Cancel
              </button>
            </form>
          ) : (
            <button type="button" className="btn" onClick={() => setAsking(true)}>
              Reset e-stop
            </button>
          )}
        </>
      ) : (
        <button
          type="button"
          className="btn btn-estop"
          disabled={ros.pending === 'estop'}
          onClick={() => void store.getState().engageEstop()}
        >
          E-STOP
        </button>
      )}
      {ros.error === null ? null : (
        <span className="estop-error" id={errorId} role="alert">
          {ros.error}
        </span>
      )}
    </div>
  );
}
