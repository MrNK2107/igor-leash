/* Office and break room: walls are drawn from the room rectangle; doors and furniture are data. */

import type { MapSpec } from '../layout';
import { toId } from '../names';
import type { Room } from '../types';

export function buildRooms(spec: MapSpec): Room[] {
  return spec.rooms.map((r) => {
    const id = toId(r.name);
    return {
      id,
      name: r.name,
      kind: r.kind,
      rect: r.rect,
      height: r.height,
      doors: r.doors.map((d, i) => ({
        id: `${id}-door${r.doors.length > 1 ? `-${i + 1}` : ''}`,
        ...d,
      })),
      furniture: r.furniture.map((f, i) => ({ id: `${id}-${f.kind}-${i + 1}`, ...f })),
    };
  });
}
