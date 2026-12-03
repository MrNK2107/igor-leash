import { useIgor } from '../context';

/** What the pill says in the deployed build, where nothing talks to ROS. */
export const ROS_LOCAL_ONLY = 'ROS · local only';

/** Shown on hover and read by assistive tech: what "local only" means. */
export const ROS_LOCAL_ONLY_NOTE =
  'ROS mode runs on a machine with Gazebo and the local leash-bridge. This page runs the scripted browser demo only.';

function PlugIcon() {
  // A plug: the non-colour cue that ROS is not connected here.
  return (
    <svg
      className="ros-icon"
      viewBox="0 0 16 16"
      width="12"
      height="12"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M5.5 2v3M10.5 2v3M4 5h8v2.5a4 4 0 0 1-8 0zM8 11.5V14" />
    </svg>
  );
}

/**
 * ROS status pill (igor-ros2 task 12). `?ros=1` off, which is the deployed build: "ROS · local
 * only". With the bridge asked for: connecting or bridge offline. The live pill with the E-STOP
 * is `RosControls`. Every state carries words, never colour alone.
 */
export function RosPill() {
  const ros = useIgor((s) => s.ros);
  if (ros.status === 'connecting') {
    return (
      <span className="badge badge-ros" data-testid="ros-pill">
        ROS · connecting
      </span>
    );
  }
  if (ros.status === 'offline') {
    return (
      <span className="badge badge-ros badge-ros-off" data-testid="ros-pill" title={ros.reason}>
        ROS · bridge offline
      </span>
    );
  }
  return (
    <span
      className="badge badge-ros badge-ros-local"
      data-testid="ros-pill"
      title={ROS_LOCAL_ONLY_NOTE}
    >
      <PlugIcon />
      {ROS_LOCAL_ONLY}
    </span>
  );
}
