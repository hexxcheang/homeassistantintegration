/**
 * Types of the 3D house model. Metres throughout: x = plan x * scale, z = plan y * scale, y is up.
 * Types only, so the main bundle can share them without pulling in the 3D code.
 */
import type { CategoryId } from './types.ts';
import type { VisualStatus } from './visual-state.ts';

export type V2 = [number, number];
export type V3 = [number, number, number];

/** One straight piece of wall, from `y0` to `y1` above the floor, along the line `from` to `to`. */
export interface WallPiece {
  from: V2;
  to: V2;
  thickness: number;
  y0: number;
  y1: number;
  kind: 'wall' | 'glass';
}

/**
 * A box in the furniture's own frame: `size` is [width, height, depth] with the width along the
 * piece and the depth from its back (the side `rotation` names) to its front. `centre` is already
 * in house metres. `turn` is the plan rotation in degrees (0 back at the top of the plan, 90 right,
 * 180 bottom, 270 left); a renderer turns the box clockwise seen from above, which is
 * `rotation.y = -turn` in three.js.
 */
export interface Box3 {
  centre: V3;
  size: V3;
  turn: number;
  part: 'body' | 'screen';
}

export interface FurnitureBlock {
  id: string;
  type: string;
  roomId: string | null;
  boxes: Box3[];
}

export interface ThreeRoom {
  id: string;
  name: string;
  polygon: V2[];
  /** A point inside the polygon, for labels and for entering the room. */
  centre: V2;
  /** Id of the room this piece belongs to; absent for a room's main piece. */
  partOf?: string;
}

export type DeviceShape = 'disc' | 'strip' | 'curtain' | 'badge' | 'pill';

/** One drawn element of the level, placed in the house. */
export interface ThreeDevice {
  elementId: string;
  categoryId: CategoryId;
  /** The room (the parent room, for a piece of one) the marker was drawn in; null outside every room. */
  roomId: string | null;
  shape: DeviceShape;
  /**
   * The centre; for a strip the middle of the run, for a curtain the middle of its face, halfway up
   * the wall height.
   */
  at: V3;
  /**
   * A strip's path, or the two ends of a curtain on the floor line; a curtain hangs from there up
   * to the model's `wallHeight`.
   */
  points?: V3[];
  /** Unit vector out of the wall, towards the marker's side; only for a device mounted on a wall. */
  normal?: V2;
  /** The element's colour in the 2D plan. */
  color: string;
  /** What the 2D marker prints inside itself (a switch, a panel, an aircon, a sensor). */
  badge?: { text: string; color: string };
}

export interface ThreeModel {
  /** Level id and plan revisions; a new key means rebuild. */
  key: string;
  wallHeight: number;
  bounds: { minX: number; minZ: number; maxX: number; maxZ: number };
  rooms: ThreeRoom[];
  walls: WallPiece[];
  furniture: FurnitureBlock[];
  devices: ThreeDevice[];
}

/** What one device looks like right now; `color` is the 2D colour unless a light is on. */
export interface DeviceState {
  status: VisualStatus;
  color: string;
  /** 0 when off, unlinked or unavailable; a light's brightness (0.35 to 1) when on; 1 otherwise when on. */
  level: number;
  text?: string;
  /** Cover position, 0 (closed) to 100 (open). */
  position?: number;
}

export interface ThreeStates {
  /** By element id. */
  devices: Record<string, DeviceState>;
  /** By room id (a room in pieces under its main id); only rooms with a light on. */
  rooms: Record<string, { color: string; level: number }>;
}
