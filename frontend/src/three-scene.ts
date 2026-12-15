import { linkEntityIds } from './operate.ts';
import { domainOf } from './hass-util.ts';
import { lightColour } from './light-colour.ts';
import { usableRooms } from './rooms-layer.ts';
import type {
  Box3,
  DeviceShape,
  DeviceState,
  FurnitureBlock,
  ThreeDevice,
  ThreeModel,
  ThreeRoom,
  ThreeStates,
  V2,
  V3,
  WallPiece,
} from './three-api.ts';
import type {
  CategoryId,
  HassLike,
  HassState,
  HomeElement,
  HomeFurniture,
  HomeLevel,
  HomePlan,
  HomeResponse,
  HomeRooms,
  SceneItem,
} from './types.ts';
import { visualState } from './visual-state.ts';

/** No three.js here: this turns a level into plain numbers in metres. */

const DEFAULT_WALL_HEIGHT = 2.6;
const DOOR_HEIGHT = 2.1;
const WINDOW_SILL = 0.9;
const WINDOW_HEIGHT = 1.2;
/** How far past the wall's edge an opening may sit and still belong to the wall (metres). */
const OPENING_REACH = 0.05;
/** Anything shorter than this (metres) is no piece at all. */
const EPSILON = 1e-6;

type Opening = HomeRooms['openings'][number];

/** Rounded to a millionth of a metre; `+ 0` turns -0 into 0. */
const round = (n: number): number => Math.round(n * 1e6) / 1e6 + 0;

// ---------------------------------------------------------------- walls

interface Gap {
  t0: number;
  t1: number;
  y0: number;
  y1: number;
  type: Opening['type'];
}

/** The part of an opening that cuts this wall, or undefined when it is not on the wall. */
function gapIn(opening: Opening, from: V2, dir: V2, length: number, thickness: number, scale: number, wallHeight: number): Gap | undefined {
  const reach = thickness / 2 + OPENING_REACH;
  const along: number[] = [];
  for (const point of [opening.from, opening.to]) {
    const px = point[0] * scale - from[0];
    const pz = point[1] * scale - from[1];
    if (Math.abs(px * dir[1] - pz * dir[0]) > reach) return undefined;
    along.push(px * dir[0] + pz * dir[1]);
  }
  const t0 = Math.max(0, Math.min(...along));
  const t1 = Math.min(length, Math.max(...along));
  const isDoor = opening.type === 'door';
  const y0 = opening.sill ?? (isDoor ? 0 : WINDOW_SILL);
  const y1 = Math.min(wallHeight, y0 + (opening.height ?? (isDoor ? DOOR_HEIGHT : WINDOW_HEIGHT)));
  if (t1 - t0 < EPSILON || y1 - y0 < EPSILON) return undefined;
  return { t0, t1, y0, y1, type: opening.type };
}

function wallPieces(
  wall: HomeRooms['walls'][number],
  openings: Opening[],
  scale: number,
  wallHeight: number,
): WallPiece[] {
  const from: V2 = [wall.from[0] * scale, wall.from[1] * scale];
  const to: V2 = [wall.to[0] * scale, wall.to[1] * scale];
  const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
  if (length < EPSILON) return [];
  const dir: V2 = [(to[0] - from[0]) / length, (to[1] - from[1]) / length];
  const gaps = openings
    .map((o) => gapIn(o, from, dir, length, wall.thickness, scale, wallHeight))
    .filter((g): g is Gap => g !== undefined);

  const at = (t: number): V2 => [round(from[0] + dir[0] * t), round(from[1] + dir[1] * t)];
  const piece = (a: number, b: number, y0: number, y1: number, kind: WallPiece['kind']): WallPiece => ({
    from: at(a),
    to: at(b),
    thickness: wall.thickness,
    y0: round(y0),
    y1: round(y1),
    kind,
  });

  // Cut the wall at every opening edge, then decide each stretch from the openings covering it.
  const cuts = [...new Set([0, length, ...gaps.flatMap((g) => [g.t0, g.t1])])].sort((a, b) => a - b);
  const out: WallPiece[] = [];
  for (let i = 0; i + 1 < cuts.length; i++) {
    const a = cuts[i]!;
    const b = cuts[i + 1]!;
    if (b - a < EPSILON) continue;
    const middle = (a + b) / 2;
    const here = gaps.filter((g) => g.t0 <= middle && middle <= g.t1);
    const levels = [...new Set([0, wallHeight, ...here.flatMap((g) => [g.y0, g.y1])])].sort((p, q) => p - q);
    const stack: { y0: number; y1: number; kind: WallPiece['kind'] | 'open' }[] = [];
    for (let j = 0; j + 1 < levels.length; j++) {
      const y0 = levels[j]!;
      const y1 = levels[j + 1]!;
      if (y1 - y0 < EPSILON) continue;
      const covering = here.filter((g) => g.y0 <= (y0 + y1) / 2 && (y0 + y1) / 2 <= g.y1);
      const kind = covering.length === 0 ? 'wall' : covering.some((g) => g.type === 'door') ? 'open' : 'glass';
      const last = stack[stack.length - 1];
      if (last && last.kind === kind) last.y1 = y1;
      else stack.push({ y0, y1, kind });
    }
    for (const s of stack) if (s.kind !== 'open') out.push(piece(a, b, s.y0, s.y1, s.kind));
  }
  return out;
}

// ---------------------------------------------------------------- rooms

function pointInPolygon(p: V2, polygon: V2[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, zi] = polygon[i]!;
    const [xj, zj] = polygon[j]!;
    if (zi > p[1] !== zj > p[1] && p[0] < ((xj - xi) * (p[1] - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

function distanceToEdges(p: V2, polygon: V2[]): number {
  let best = Infinity;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [ax, az] = polygon[j]!;
    const [bx, bz] = polygon[i]!;
    const dx = bx - ax;
    const dz = bz - az;
    const len2 = dx * dx + dz * dz;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - ax) * dx + (p[1] - az) * dz) / len2));
    best = Math.min(best, Math.hypot(p[0] - (ax + t * dx), p[1] - (az + t * dz)));
  }
  return best;
}

/** The area centroid when it lies inside; otherwise the inside point farthest from every edge. */
function centreOf(polygon: V2[]): V2 {
  let area = 0;
  let cx = 0;
  let cz = 0;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [ax, az] = polygon[j]!;
    const [bx, bz] = polygon[i]!;
    const cross = ax * bz - bx * az;
    area += cross;
    cx += (ax + bx) * cross;
    cz += (az + bz) * cross;
  }
  if (Math.abs(area) > EPSILON) {
    const centroid: V2 = [cx / (3 * area), cz / (3 * area)];
    if (pointInPolygon(centroid, polygon)) return [round(centroid[0]), round(centroid[1])];
  }
  const xs = polygon.map((p) => p[0]);
  const zs = polygon.map((p) => p[1]);
  const [minX, maxX, minZ, maxZ] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  const steps = 40;
  let best: V2 = polygon[0]!;
  let bestDistance = -1;
  for (let i = 0; i <= steps; i++) {
    for (let j = 0; j <= steps; j++) {
      const p: V2 = [minX + ((maxX - minX) * i) / steps, minZ + ((maxZ - minZ) * j) / steps];
      if (!pointInPolygon(p, polygon)) continue;
      const d = distanceToEdges(p, polygon);
      if (d > bestDistance) {
        bestDistance = d;
        best = p;
      }
    }
  }
  return [round(best[0]), round(best[1])];
}

/**
 * The main room each piece belongs to. A `partOf` that names no room, or the room itself, is
 * ignored; a chain of pieces ends at its main room; every room of a cycle stands on its own.
 */
function mainRooms(layer: HomeRooms): Map<string, string> {
  const ids = new Set(layer.rooms.map((r) => r.id));
  const parent = new Map<string, string>();
  for (const r of layer.rooms) {
    if (typeof r.partOf === 'string' && r.partOf !== r.id && ids.has(r.partOf)) parent.set(r.id, r.partOf);
  }
  // A room is in a cycle when walking up from it comes back to it.
  const cyclic = [...parent.keys()].filter((start) => {
    let at = parent.get(start);
    for (let steps = 0; at !== undefined && steps <= parent.size; steps++) {
      if (at === start) return true;
      at = parent.get(at);
    }
    return false;
  });
  for (const id of cyclic) parent.delete(id);
  const main = new Map<string, string>();
  for (const id of parent.keys()) {
    let root = id;
    for (let next = parent.get(root); next !== undefined; next = parent.get(root)) root = next;
    main.set(id, root);
  }
  return main;
}

function buildRooms(layer: HomeRooms): ThreeRoom[] {
  const main = mainRooms(layer);
  return layer.rooms.map((r) => {
    const polygon = r.polygon.map((p): V2 => [round(p[0] * layer.scale), round(p[1] * layer.scale)]);
    const room: ThreeRoom = { id: r.id, name: r.name, polygon, centre: centreOf(polygon) };
    const root = main.get(r.id);
    if (root !== undefined) room.partOf = root;
    return room;
  });
}

// ---------------------------------------------------------------- furniture

/** The server's furniture rules (`_furniture_item_ok` in package.py). */
function furnitureOk(item: unknown): item is HomeFurniture {
  if (typeof item !== 'object' || item === null || Array.isArray(item)) return false;
  const f = item as Record<string, unknown>;
  const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  return (
    typeof f['id'] === 'string' &&
    typeof f['type'] === 'string' &&
    finite(f['x']) &&
    finite(f['y']) &&
    [0, 90, 180, 270].includes(f['rotation'] as number) &&
    ['width', 'depth', 'height'].every((key) => finite(f[key]) && (f[key] as number) > 0)
  );
}

const LEG = 0.06;
const TOP = 0.05;
const BOARD = 0.1;
const SCREEN = 0.06;
/** A table with less than this under its top (metres) has no legs. */
const MIN_LEGS = 0.02;

/** Boxes of one piece of furniture. Offsets are along the piece (`across`) and from its centre towards the front (`front`). */
function furnitureBoxes(item: HomeFurniture, scale: number): Box3[] {
  const { width, depth, height } = item;
  const turn = item.rotation;
  const rad = (turn * Math.PI) / 180;
  const cos = Math.round(Math.cos(rad));
  const sin = Math.round(Math.sin(rad));
  const x = item.x * scale;
  const z = item.y * scale;
  const box = (across: number, front: number, y0: number, y1: number, w: number, d: number, part: Box3['part'] = 'body'): Box3 => ({
    centre: [round(x + across * cos - front * sin), round((y0 + y1) / 2), round(z + across * sin + front * cos)] as V3,
    size: [round(w), round(y1 - y0), round(d)] as V3,
    turn,
    part,
  });
  const type = item.type.toLowerCase();
  const back = -depth / 2;

  if (type === 'bed') {
    const mattress = height * 0.55;
    const board = Math.min(BOARD, depth / 4);
    return [box(0, 0, 0, mattress, width, depth), box(0, back + board / 2, 0, height, width, board)];
  }
  if (type === 'sofa') {
    const seat = height * 0.5;
    const rest = Math.min(0.2, depth / 3);
    return [box(0, 0, 0, seat, width, depth), box(0, back + rest / 2, 0, height, width, rest)];
  }
  if (type.includes('table') || type === 'desk') {
    const top = Math.min(TOP, height);
    const underside = height - top;
    const leg = Math.min(LEG, width / 4, depth / 4);
    const legs: Box3[] = [];
    if (underside >= MIN_LEGS) {
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          legs.push(box(sx * (width / 2 - leg / 2), sz * (depth / 2 - leg / 2), 0, underside, leg, leg));
        }
      }
    }
    return [box(0, 0, underside, height, width, depth), ...legs];
  }
  if (type === 'tv') {
    const stand = height * 0.5;
    const screen = Math.min(SCREEN, depth / 2);
    const gap = Math.min(0.01, (depth - screen) / 2);
    return [box(0, 0, 0, stand, width, depth), box(0, back + gap + screen / 2, stand, height, width, screen, 'screen')];
  }
  return [box(0, 0, 0, height, width, depth)];
}

function buildFurniture(level: HomeLevel, scale: number): FurnitureBlock[] {
  const list: unknown = level.furniture;
  if (!Array.isArray(list)) return [];
  return list.filter(furnitureOk).map((item) => ({
    id: item.id,
    type: item.type,
    roomId: typeof item.roomId === 'string' ? item.roomId : null,
    boxes: furnitureBoxes(item, scale),
  }));
}

// ---------------------------------------------------------------- devices

/** How close to a wall's face (metres) a wall device must be drawn to be put on that wall. */
const WALL_REACH = 0.4;
/** How far a device stands off the wall face (metres). */
const STAND_OFF = 0.02;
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

interface Wall {
  from: V2;
  to: V2;
  thickness: number;
}

/** The closest point of the segment to `p`, how far along it (0 to 1) and how far away. */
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
  const [a, b] = wall as unknown[];
  const point = (v: unknown): V2 | undefined =>
    Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === 'number' && Number.isFinite(n))
      ? [(v[0] as number) * scale, (v[1] as number) * scale]
      : undefined;
  const from = point(a);
  const to = point(b);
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

/** The spot on the wall face, on the side of `side`, and the unit vector out of the wall towards it. */
function faceOf(wall: Wall, side: V2): { project: (p: V2) => V2; normal: V2 } {
  const len = Math.hypot(wall.to[0] - wall.from[0], wall.to[1] - wall.from[1]);
  const dx = (wall.to[0] - wall.from[0]) / len;
  const dz = (wall.to[1] - wall.from[1]) / len;
  const sign = dx * (side[1] - wall.from[1]) - dz * (side[0] - wall.from[0]) >= 0 ? 1 : -1;
  const normal: V2 = [round(-dz * sign), round(dx * sign)];
  const offset = wall.thickness / 2 + STAND_OFF;
  const project = (p: V2): V2 => {
    const on = onSegment(p, wall.from, wall.to).point;
    return [round(on[0] + normal[0] * offset), round(on[1] + normal[1] * offset)];
  };
  return { project, normal };
}

/** The first room (in the level's order) holding the point, edges included; a piece gives its main room. */
function roomAt(p: V2, rooms: ThreeRoom[]): string | null {
  for (const r of rooms) {
    if (pointInPolygon(p, r.polygon) || distanceToEdges(p, r.polygon) < 1e-9) return r.partOf ?? r.id;
  }
  return null;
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

const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

function buildDevices(level: HomeLevel, layer: HomeRooms, rooms: ThreeRoom[], wallHeight: number): ThreeDevice[] {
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
  const elements = new Map<string, HomeElement>();
  for (const plan of level.plans) for (const el of plan.elements) if (!elements.has(el.id)) elements.set(el.id, el);

  // The smart-home plan wins where an element is drawn in both.
  const plans: HomePlan[] = [...level.plans].sort((a, b) => Number(b.type === 'smart-home') - Number(a.type === 'smart-home'));
  const seen = new Set<string>();
  const out: ThreeDevice[] = [];
  for (const plan of plans) {
    for (const item of plan.scene.items as SceneItem[]) {
      if (item.type === 'note' || seen.has(item.elementId)) continue;
      const el = elements.get(item.elementId);
      if (!el || !el.drawn) continue;
      const mount = mountOf(el.id);
      const height = finite(mount.height) && mount.height >= 0 ? mount.height : undefined;
      const device = item.type === 'marker' ? pointDevice(item, el, height) : pathDevice(item, mount.wall, height);
      if (device) {
        seen.add(item.elementId);
        out.push(device);
      }
    }
  }
  return out;

  function pointDevice(item: Extract<SceneItem, { type: 'marker' }>, el: HomeElement, height: number | undefined): ThreeDevice | undefined {
    if (!finite(item.x) || !finite(item.y)) return undefined;
    const drawn: V2 = [item.x * scale, item.y * scale];
    const place = placementOf(item.categoryId, el, wallHeight);
    const y = height ?? place.y;
    const device: ThreeDevice = {
      elementId: item.elementId,
      categoryId: item.categoryId,
      roomId: roomAt(drawn, rooms),
      shape: place.shape,
      at: [round(drawn[0]), round(y), round(drawn[1])],
      color: item.color,
    };
    if (place.shape !== 'disc' && item.badge) device.badge = { text: item.badge.text, color: item.badge.color };
    if (place.wall) {
      const wall = mountWall(mountOf(el.id).wall, walls, scale) ?? nearestWall(drawn, walls);
      if (wall) {
        const face = faceOf(wall, drawn);
        const [x, z] = face.project(drawn);
        device.at = [x, round(y), z];
        device.normal = face.normal;
      }
    }
    return device;
  }

  function pathDevice(item: Extract<SceneItem, { type: 'path' }>, wallOverride: unknown, height: number | undefined): ThreeDevice | undefined {
    const drawn = item.points.filter((p) => finite(p.x) && finite(p.y)).map((p): V2 => [p.x * scale, p.y * scale]);
    if (drawn.length < 2) return undefined;
    const base = { elementId: item.elementId, categoryId: item.categoryId, color: item.color };
    const middle = middleOf(drawn.map((p): V3 => [p[0], 0, p[1]]));
    const roomId = roomAt([middle[0], middle[2]], rooms);
    if (item.kind === 'curtain') {
      // The two ends of the run, on the wall face when there is a wall beside the middle of it.
      let ends: V2[] = [drawn[0]!, drawn[drawn.length - 1]!];
      let normal: V2 | undefined;
      const centre: V2 = [(ends[0]![0] + ends[1]![0]) / 2, (ends[0]![1] + ends[1]![1]) / 2];
      const wall = mountWall(wallOverride, walls, scale) ?? nearestWall(centre, walls);
      if (wall) {
        const face = faceOf(wall, centre);
        ends = ends.map((p) => face.project(p));
        normal = face.normal;
      }
      const points = ends.map((p): V3 => [round(p[0]), 0, round(p[1])]);
      const device: ThreeDevice = {
        ...base,
        roomId,
        shape: 'curtain',
        at: [round((points[0]![0] + points[1]![0]) / 2), round(wallHeight / 2), round((points[0]![2] + points[1]![2]) / 2)],
        points,
      };
      if (normal) device.normal = normal;
      return device;
    }
    const y = height ?? (item.kind === 'track' ? wallHeight : wallHeight - STRIP_DROP);
    const points = drawn.map((p): V3 => [round(p[0]), round(y), round(p[1])]);
    return { ...base, roomId, shape: 'strip', at: middleOf(points), points };
  }
}

// ---------------------------------------------------------------- the model

/** The house of one level, or undefined when the level has no usable rooms layer. */
export function buildThreeModel(level: HomeLevel): ThreeModel | undefined {
  const layer = usableRooms(level);
  if (!layer) return undefined;
  const wallHeight = layer.wallHeight ?? DEFAULT_WALL_HEIGHT;
  const rooms = buildRooms(layer);
  const walls = layer.walls.flatMap((w) => wallPieces(w, layer.openings, layer.scale, wallHeight));

  const points: V2[] = [
    ...rooms.flatMap((r) => r.polygon),
    ...layer.walls.flatMap((w): V2[] => [
      [w.from[0] * layer.scale, w.from[1] * layer.scale],
      [w.to[0] * layer.scale, w.to[1] * layer.scale],
    ]),
  ];
  const xs = points.map((p) => p[0]);
  const zs = points.map((p) => p[1]);
  const bounds = points.length
    ? { minX: round(Math.min(...xs)), minZ: round(Math.min(...zs)), maxX: round(Math.max(...xs)), maxZ: round(Math.max(...zs)) }
    : { minX: 0, minZ: 0, maxX: 0, maxZ: 0 };

  return {
    key: `${level.id}|${level.plans.map((p) => `${p.id}@${p.revision}`).join(',')}`,
    wallHeight,
    bounds,
    rooms,
    walls,
    furniture: buildFurniture(level, layer.scale),
    devices: buildDevices(level, layer, rooms, wallHeight),
  };
}

// ---------------------------------------------------------------- live state

/** The light entities of an element's link that are on, with their states. */
function lightsOn(link: HomeResponse['links'][string] | undefined, hass: HassLike): HassState[] {
  if (!link) return [];
  const out: HassState[] = [];
  for (const id of linkEntityIds(link, hass)) {
    const state = hass.states[id];
    if (state && domainOf(id) === 'light' && state.state === 'on') out.push(state);
  }
  return out;
}

/**
 * What every device of the model looks like now, and the glow of every room with a light on. Reads
 * only: the model, the home and `hass` are not touched, and the same inputs give equal results.
 */
export function threeStates(model: ThreeModel, home: HomeResponse, hass: HassLike): ThreeStates {
  const elements = new Map<string, HomeElement>();
  for (const level of home.package?.levels ?? []) {
    for (const plan of level.plans) for (const el of plan.elements) if (!elements.has(el.id)) elements.set(el.id, el);
  }
  const devices: Record<string, DeviceState> = {};
  const roomLights = new Map<string, HassState[]>();
  for (const device of model.devices) {
    const el = elements.get(device.elementId);
    const link = Object.hasOwn(home.links, device.elementId) ? home.links[device.elementId] : undefined;
    const seen = el ? visualState(el, link, hass) : { status: 'unlinked' as const };
    const lit = seen.status === 'on' ? lightsOn(link, hass) : [];
    const glow = lit.length > 0 ? lightColour(lit) : undefined;
    const state: DeviceState = {
      status: seen.status,
      color: glow?.color ?? device.color,
      level: glow ? glow.level : seen.status === 'on' || seen.status === 'alert' ? 1 : 0,
    };
    if ('text' in seen && seen.text !== undefined) state.text = seen.text;
    if ('position' in seen && seen.position !== undefined) state.position = seen.position;
    devices[device.elementId] = state;
    if (lit.length > 0 && device.roomId !== null && LIGHTING.has(device.categoryId)) {
      roomLights.set(device.roomId, [...(roomLights.get(device.roomId) ?? []), ...lit]);
    }
  }
  const rooms: ThreeStates['rooms'] = {};
  for (const [roomId, lights] of roomLights) rooms[roomId] = lightColour(lights);
  return { devices, rooms };
}
