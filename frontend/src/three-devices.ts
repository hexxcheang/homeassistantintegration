import { domainOf } from './hass-util.ts';
import { lightColour } from './light-colour.ts';
import { linkEntityIds } from './operate.ts';
import type { DeviceShape, DeviceState, ThreeDevice, ThreeRoom, ThreeStates, V2, V3 } from './three-api.ts';
import type { CategoryId, HassLike, HassState, HomeElement, HomeLevel, HomePlan, HomeResponse, HomeRooms, Link, SceneItem } from './types.ts';
import { visualState } from './visual-state.ts';

/** Devices of the 3D house model and their live state. No three.js: plain numbers in metres. */

/** Anything shorter than this (metres) is no piece at all. */
export const EPSILON = 1e-6;
/** Rounded to a millionth of a metre; `+ 0` turns -0 into 0. */
export const round = (n: number): number => Math.round(n * 1e6) / 1e6 + 0;

/** How close to a wall's face (metres) a wall device must be drawn to be put on that wall. */
const WALL_REACH = 0.4;
/** How far a device stands off the wall face (metres). */
const STAND_OFF = 0.02;
/** How far past a wall's face (metres) to look for the room behind it. */
const PROBE = 0.05;
const SWITCH_HEIGHT = 1.2;
const AIRCON_HEIGHT = 2.1;
const DOOR_SENSOR_HEIGHT = 2.0;
const WALL_DEVICE_HEIGHT = 1.5;
const STRIP_DROP = 0.3;
/** A sensor whose product, variant or label says one of these sits on a door or window frame. */
const DOOR_SENSOR = /door|window|contact/i;

const CEILING_DISCS = new Set<CategoryId>([
  'downlights',
  'surface-lights',
  'spotlights',
  'pendant-lights',
  'track-lights',
  'magnetic-track-lights',
  'misc-lighting',
  'ceiling-fans',
]);
/** Categories whose lights colour the room they are in. */
const LIGHTING = new Set<CategoryId>([...CEILING_DISCS, 'led-strips']);

const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

interface Wall {
  from: V2;
  to: V2;
  thickness: number;
}

/** Finds the room holding a point (metres); the model supplies it. */
export type Locate = (p: V2) => ThreeRoom | undefined;

/** The closest point of the segment to `p`, and how far away it is. */
function onSegment(p: V2, a: V2, b: V2): { point: V2; distance: number } {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const len2 = dx * dx + dz * dz;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / len2));
  const point: V2 = [a[0] + t * dx, a[1] + t * dz];
  return { point, distance: Math.hypot(p[0] - point[0], p[1] - point[1]) };
}

const hasLength = (w: Wall): boolean => Math.hypot(w.to[0] - w.from[0], w.to[1] - w.from[1]) > EPSILON;

/** The wall whose face is nearest to `p`, within the reach; the first of equals. */
function nearestWall(p: V2, walls: Wall[]): Wall | undefined {
  let best: Wall | undefined;
  let bestGap = WALL_REACH;
  for (const w of walls) {
    if (!hasLength(w)) continue;
    const gap = Math.max(0, onSegment(p, w.from, w.to).distance - w.thickness / 2);
    if (gap <= bestGap && (best === undefined || gap < bestGap)) {
      best = w;
      bestGap = gap;
    }
  }
  return best;
}

/** The wall of the layer a mount names: same thickness as the nearest layer wall, else 0.1 m. */
function mountWall(wall: unknown, layer: Wall[], scale: number): Wall | undefined {
  if (!Array.isArray(wall) || wall.length !== 2) return undefined;
  const point = (v: unknown): V2 | undefined =>
    Array.isArray(v) && v.length === 2 && v.every(finite) ? [(v[0] as number) * scale, (v[1] as number) * scale] : undefined;
  const from = point(wall[0]);
  const to = point(wall[1]);
  if (!from || !to || !hasLength({ from, to, thickness: 0 })) return undefined;
  const middle: V2 = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2];
  let thickness = 0.1;
  let nearest = Infinity;
  for (const w of layer) {
    if (!hasLength(w)) continue;
    const d = onSegment(middle, w.from, w.to).distance;
    if (d < nearest) {
      nearest = d;
      thickness = w.thickness;
    }
  }
  return { from, to, thickness };
}

/** Which side of the wall (1 left of its drawing direction, -1 right) `p` is on; 0 on the centreline. */
function sideOf(wall: Wall, p: V2): 1 | -1 | 0 {
  const len = Math.hypot(wall.to[0] - wall.from[0], wall.to[1] - wall.from[1]);
  const cross = ((wall.to[0] - wall.from[0]) * (p[1] - wall.from[1]) - (wall.to[1] - wall.from[1]) * (p[0] - wall.from[0])) / len;
  return Math.abs(cross) < 1e-9 ? 0 : cross > 0 ? 1 : -1;
}

/** The wall face on `sign`'s side: where a point lands on it (along the whole line) and the normal. */
function faceOf(wall: Wall, sign: 1 | -1): { project: (p: V2, clamp: boolean) => V2; normal: V2 } {
  const len = Math.hypot(wall.to[0] - wall.from[0], wall.to[1] - wall.from[1]);
  const dx = (wall.to[0] - wall.from[0]) / len;
  const dz = (wall.to[1] - wall.from[1]) / len;
  const normal: V2 = [round(-dz * sign), round(dx * sign)];
  const offset = wall.thickness / 2 + STAND_OFF;
  const project = (p: V2, clamp: boolean): V2 => {
    const on: V2 = clamp
      ? onSegment(p, wall.from, wall.to).point
      : (() => {
          const t = (p[0] - wall.from[0]) * dx + (p[1] - wall.from[1]) * dz;
          return [wall.from[0] + dx * t, wall.from[1] + dz * t];
        })();
    return [round(on[0] + normal[0] * offset), round(on[1] + normal[1] * offset)];
  };
  return { project, normal };
}

/** The point halfway along a path, by length. */
function middleOf(points: V3[]): V3 {
  const lengths = points.slice(1).map((p, i) => Math.hypot(p[0] - points[i]![0], p[2] - points[i]![2]));
  const half = lengths.reduce((a, b) => a + b, 0) / 2;
  let walked = 0;
  for (let i = 0; i < lengths.length; i++) {
    const len = lengths[i]!;
    if (walked + len >= half) {
      const a = points[i]!;
      const b = points[i + 1]!;
      const t = len === 0 ? 0 : (half - walked) / len;
      return [round(a[0] + (b[0] - a[0]) * t), round(a[1] + (b[1] - a[1]) * t), round(a[2] + (b[2] - a[2]) * t)];
    }
    walked += len;
  }
  return points[0]!;
}

interface Placement {
  shape: DeviceShape;
  /** Height above the floor, metres. */
  y: number;
  /** Whether it hangs on the nearest wall. */
  wall: boolean;
}

/** Where a point device goes, by what it is. */
function placementOf(categoryId: CategoryId, el: HomeElement, wallHeight: number): Placement {
  if (CEILING_DISCS.has(categoryId)) return { shape: 'disc', y: wallHeight, wall: false };
  switch (categoryId) {
    case 'led-strips':
      return { shape: 'disc', y: wallHeight - STRIP_DROP, wall: false };
    case 'sensors':
      return DOOR_SENSOR.test(`${el.productName} ${el.variantName} ${el.label}`)
        ? { shape: 'pill', y: DOOR_SENSOR_HEIGHT, wall: true }
        : { shape: 'pill', y: wallHeight, wall: false };
    case 'smart-switches':
    case 'control-panels':
      return { shape: 'badge', y: SWITCH_HEIGHT, wall: true };
    case 'aircon-controllers':
      return { shape: 'pill', y: AIRCON_HEIGHT, wall: true };
    default:
      return { shape: 'badge', y: WALL_DEVICE_HEIGHT, wall: true };
  }
}

/** Every element of the plans by id; where an id repeats, the first plan wins. */
function elementMap(plans: Iterable<HomePlan>): Map<string, HomeElement> {
  const out = new Map<string, HomeElement>();
  for (const plan of plans) for (const el of plan.elements) if (!out.has(el.id)) out.set(el.id, el);
  return out;
}

type Marker = Extract<SceneItem, { type: 'marker' }>;
type PathItem = Extract<SceneItem, { type: 'path' }>;

/** One device per drawn element of the level, placed by category. */
export function buildDevices(level: HomeLevel, layer: HomeRooms, wallHeight: number, locate: Locate): ThreeDevice[] {
  const scale = layer.scale;
  const walls: Wall[] = layer.walls.map((w) => ({
    from: [w.from[0] * scale, w.from[1] * scale],
    to: [w.to[0] * scale, w.to[1] * scale],
    thickness: w.thickness,
  }));
  const mounts = layer.mounts ?? {};
  const mountOf = (id: string): { height?: unknown; wall?: unknown } => {
    const m: unknown = Object.hasOwn(mounts, id) ? mounts[id] : undefined;
    return typeof m === 'object' && m !== null ? m : {};
  };
  const elements = elementMap(level.plans);

  /** The side of `wall` a device drawn at `p` hangs on: its own, else towards its room's centre. */
  const sideFor = (wall: Wall, p: V2, room: ThreeRoom | undefined): 1 | -1 => {
    const own = sideOf(wall, p);
    if (own !== 0) return own;
    return (room && sideOf(wall, room.centre)) || 1;
  };

  /** A point device at `drawn`, on the nearest (or named) wall when `place.wall`. */
  function pointDevice(
    base: Pick<ThreeDevice, 'elementId' | 'categoryId' | 'color'> & { badge?: ThreeDevice['badge'] },
    drawn: V2,
    place: Placement,
    mount: { height?: unknown; wall?: unknown },
  ): ThreeDevice {
    const room = locate(drawn);
    const y = finite(mount.height) && mount.height >= 0 ? mount.height : place.y;
    const device: ThreeDevice = {
      elementId: base.elementId,
      categoryId: base.categoryId,
      roomId: room ? (room.partOf ?? room.id) : null,
      shape: place.shape,
      at: [round(drawn[0]), round(y), round(drawn[1])],
      color: base.color,
    };
    if (place.shape !== 'disc' && base.badge) device.badge = base.badge;
    if (place.wall) {
      const wall = mountWall(mount.wall, walls, scale) ?? nearestWall(drawn, walls);
      if (wall) {
        const face = faceOf(wall, sideFor(wall, drawn, room));
        const [x, z] = face.project(drawn, true);
        device.at = [x, round(y), z];
        device.normal = face.normal;
      }
    }
    return device;
  }

  function markerDevice(item: Marker, el: HomeElement, mount: { height?: unknown; wall?: unknown }): ThreeDevice | undefined {
    if (!finite(item.x) || !finite(item.y)) return undefined;
    const badge = item.badge ? { text: item.badge.text, color: item.badge.color } : undefined;
    return pointDevice(
      { elementId: item.elementId, categoryId: item.categoryId, color: item.color, ...(badge ? { badge } : {}) },
      [item.x * scale, item.y * scale],
      placementOf(item.categoryId, el, wallHeight),
      mount,
    );
  }

  function pathDevice(item: PathItem, mount: { height?: unknown; wall?: unknown }): ThreeDevice | undefined {
    const drawn = item.points.filter((p) => finite(p.x) && finite(p.y)).map((p): V2 => [p.x * scale, p.y * scale]);
    if (drawn.length === 0) return undefined;
    const base = { elementId: item.elementId, categoryId: item.categoryId, color: item.color };
    if (drawn.length === 1) {
      // One point is no run: it is a point device there.
      const place: Placement =
        item.kind === 'curtain'
          ? { shape: 'badge', y: WALL_DEVICE_HEIGHT, wall: true }
          : { shape: 'disc', y: item.kind === 'track' ? wallHeight : wallHeight - STRIP_DROP, wall: false };
      return pointDevice(base, drawn[0]!, place, mount);
    }
    const middle = middleOf(drawn.map((p): V3 => [p[0], 0, p[1]]));
    const centre: V2 = [middle[0], middle[2]];
    let room = locate(centre);
    if (item.kind === 'curtain') {
      let ends: V2[] = [drawn[0]!, drawn[drawn.length - 1]!];
      const mid: V2 = [(ends[0]![0] + ends[1]![0]) / 2, (ends[0]![1] + ends[1]![1]) / 2];
      const wall = mountWall(mount.wall, walls, scale) ?? nearestWall(mid, walls);
      let normal: V2 | undefined;
      if (wall) {
        let sign = sideFor(wall, mid, room);
        if (!room) {
          // A curtain hangs inside: on the face that has a room behind it, when there is one.
          const opposite = sign === 1 ? -1 : 1;
          for (const s of [sign, opposite] as const) {
            const face = faceOf(wall, s);
            const probe = face.project(mid, true);
            const behind = locate([probe[0] + face.normal[0] * PROBE, probe[1] + face.normal[1] * PROBE]);
            if (behind) {
              sign = s;
              room = behind;
              break;
            }
          }
        }
        const face = faceOf(wall, sign);
        // Each end goes straight onto the line of the wall, so a run across two walls in a row keeps its length.
        ends = ends.map((p) => face.project(p, false));
        normal = face.normal;
      }
      const points = ends.map((p): V3 => [round(p[0]), 0, round(p[1])]);
      const device: ThreeDevice = {
        ...base,
        roomId: room ? (room.partOf ?? room.id) : null,
        shape: 'curtain',
        at: [round((points[0]![0] + points[1]![0]) / 2), round(wallHeight / 2), round((points[0]![2] + points[1]![2]) / 2)],
        points,
      };
      if (normal) device.normal = normal;
      return device;
    }
    const height = finite(mount.height) && mount.height >= 0 ? mount.height : undefined;
    const y = height ?? (item.kind === 'track' ? wallHeight : wallHeight - STRIP_DROP);
    const points = drawn.map((p): V3 => [round(p[0]), round(y), round(p[1])]);
    return { ...base, roomId: room ? (room.partOf ?? room.id) : null, shape: 'strip', at: middleOf(points), points };
  }

  // The smart-home plan wins where an element is drawn in both.
  const plans = [...level.plans].sort((a, b) => Number(b.type === 'smart-home') - Number(a.type === 'smart-home'));
  const seen = new Set<string>();
  const out: ThreeDevice[] = [];
  for (const plan of plans) {
    for (const item of plan.scene.items as SceneItem[]) {
      if (item.type === 'note' || seen.has(item.elementId)) continue;
      const el = elements.get(item.elementId);
      if (!el || !el.drawn) continue;
      const mount = mountOf(el.id);
      const device = item.type === 'marker' ? markerDevice(item, el, mount) : pathDevice(item, mount);
      if (device) {
        seen.add(item.elementId);
        out.push(device);
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------- live state

/**
 * What a lighting element gives off: its lights that are on, or when it has none on, its relay
 * (a switch or fan) that is on. A relay has no colour, which `lightColour` shows as warm white.
 */
function lightsOn(link: Link | undefined, hass: HassLike, relays: boolean): HassState[] {
  if (!link) return [];
  const lights: HassState[] = [];
  const others: HassState[] = [];
  for (const id of linkEntityIds(link, hass)) {
    const state = hass.states[id];
    if (!state || state.state !== 'on') continue;
    const domain = domainOf(id);
    if (domain === 'light') lights.push(state);
    else if (relays && (domain === 'switch' || domain === 'fan')) others.push(state);
  }
  return lights.length > 0 ? lights : others;
}

/**
 * What every device of the model looks like now, and the glow of every room with a light on. Reads
 * only: the model, the home and `hass` are not touched, and the same inputs give equal results.
 */
export function threeStates(model: { devices: ThreeDevice[] }, home: HomeResponse, hass: HassLike): ThreeStates {
  const elements = elementMap((home.package?.levels ?? []).flatMap((l) => l.plans));
  const devices: Record<string, DeviceState> = {};
  const roomLights = new Map<string, HassState[]>();
  for (const device of model.devices) {
    const el = elements.get(device.elementId);
    const link = Object.hasOwn(home.links, device.elementId) ? home.links[device.elementId] : undefined;
    const seen = el ? visualState(el, link, hass) : { status: 'unlinked' as const };
    const lighting = LIGHTING.has(device.categoryId);
    const lit = seen.status === 'on' ? lightsOn(link, hass, lighting) : [];
    const glow = lit.length > 0 ? lightColour(lit) : undefined;
    const state: DeviceState = {
      status: seen.status,
      color: glow?.color ?? device.color,
      level: glow ? glow.level : seen.status === 'on' || seen.status === 'alert' ? 1 : 0,
    };
    if ('text' in seen && seen.text !== undefined) state.text = seen.text;
    if ('position' in seen && seen.position !== undefined) state.position = seen.position;
    devices[device.elementId] = state;
    if (lit.length > 0 && device.roomId !== null && lighting) {
      roomLights.set(device.roomId, [...(roomLights.get(device.roomId) ?? []), ...lit]);
    }
  }
  const rooms: ThreeStates['rooms'] = {};
  for (const [roomId, lights] of roomLights) rooms[roomId] = lightColour(lights);
  return { devices, rooms };
}
