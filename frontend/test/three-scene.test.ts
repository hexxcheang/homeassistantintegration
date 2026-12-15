import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import fixture3d from '../../tests/fixtures/home-v1-3d.json';
import roomsFixture from '../../tests/fixtures/home-v1-rooms.json';
import { buildThreeModel, threeStates } from '../src/three-scene.ts';
import { makeHass } from './helpers.ts';
import type { Box3, ThreeModel, WallPiece } from '../src/three-api.ts';
import type { CategoryId, HassLike, HomeFurniture, HomeLevel, HomePackage, HomeResponse, HomeRooms, Link } from '../src/types.ts';

type RoomsInput = Partial<HomeRooms> & Pick<HomeRooms, 'rooms' | 'walls' | 'openings'>;

/** A small level; scale 0.01 so 100 plan units are 1 m. */
function level(rooms: RoomsInput, furniture?: unknown, revision = 3): HomeLevel {
  const plan = {
    id: 'plan-a',
    type: 'smart-home',
    revision,
    width: 1000,
    height: 1000,
    background: { imageId: 'img', key: 'k' },
    scene: { width: 1000, height: 1000, items: [], legend: [] },
    elements: [],
  };
  return {
    id: 'lvl',
    name: 'Level',
    sortOrder: 1,
    plans: [plan],
    rooms: { scale: 0.01, ...rooms },
    ...(furniture === undefined ? {} : { furniture }),
  } as unknown as HomeLevel;
}

const SQUARE = [[0, 0], [500, 0], [500, 400], [0, 400]] as [number, number][];
const room = (id = 'r1', polygon = SQUARE, extra: object = {}) => ({ id, name: id, polygon, ...extra });
/** One 5 m wall along the x axis, 0.2 m thick, with the given openings. */
const oneWall = (openings: RoomsInput['openings'], wallHeight?: number): HomeLevel =>
  level({
    ...(wallHeight === undefined ? {} : { wallHeight }),
    rooms: [room()],
    walls: [{ from: [0, 0], to: [500, 0], thickness: 0.2 }],
    openings,
  });

const model = (l: HomeLevel): ThreeModel => {
  const m = buildThreeModel(l);
  if (!m) throw new Error('expected a model');
  return m;
};

const r = (n: number) => Math.round(n * 1000) / 1000;
/** [fromX, toX, y0, y1, kind], sorted. */
const pieces = (m: ThreeModel) =>
  m.walls
    .map((w): [number, number, number, number, string] => [
      r(Math.min(w.from[0], w.to[0])),
      r(Math.max(w.from[0], w.to[0])),
      r(w.y0),
      r(w.y1),
      w.kind,
    ])
    .sort((a, b) => a[0] - b[0] || a[2] - b[2]);

const door = (from: number, to: number, extra: object = {}) =>
  ({ type: 'door', from: [from, 0], to: [to, 0], ...extra }) as RoomsInput['openings'][number];
const windowAt = (from: number, to: number, extra: object = {}) =>
  ({ type: 'window', from: [from, 0], to: [to, 0], ...extra }) as RoomsInput['openings'][number];

describe('buildThreeModel: the level', () => {
  it('is undefined for a level without a usable rooms layer', () => {
    const none = level({ rooms: [], walls: [], openings: [] });
    delete none.rooms;
    expect(buildThreeModel(none)).toBeUndefined();
    expect(buildThreeModel(level({ rooms: [room('bad', [[0, 0], [1, 1]])], walls: [], openings: [] }))).toBeUndefined();
    expect(buildThreeModel(level({ scale: 0, rooms: [room()], walls: [], openings: [] }))).toBeUndefined();
  });

  it('gives room polygons and bounds in metres', () => {
    const m = model(level({ scale: 0.02, rooms: [room()], walls: [{ from: [0, 0], to: [500, 0], thickness: 0.2 }], openings: [] }));
    expect(m.rooms[0]?.polygon).toEqual([[0, 0], [10, 0], [10, 8], [0, 8]]);
    expect(m.bounds).toEqual({ minX: 0, minZ: 0, maxX: 10, maxZ: 8 });
  });

  it('maps plan y to z, not to height', () => {
    const m = model(level({ rooms: [room('r', [[100, 200], [300, 200], [300, 600]])], walls: [], openings: [] }));
    expect(m.rooms[0]?.polygon).toEqual([[1, 2], [3, 2], [3, 6]]);
    expect(m.bounds).toEqual({ minX: 1, minZ: 2, maxX: 3, maxZ: 6 });
  });

  it('puts the centre of an L-shaped room inside it', () => {
    // A thin L whose bounding box centre (and vertex mean) fall outside the room.
    const ell: [number, number][] = [[0, 0], [1000, 0], [1000, 100], [100, 100], [100, 1000], [0, 1000]];
    const m = model(level({ rooms: [room('l', ell)], walls: [], openings: [] }));
    const [cx, cz] = m.rooms[0]!.centre;
    const inside = (cx >= 0 && cx <= 10 && cz >= 0 && cz <= 1) || (cx >= 0 && cx <= 1 && cz >= 0 && cz <= 10);
    expect(inside).toBe(true);
  });

  it('centres a plain rectangle in the middle', () => {
    const m = model(level({ rooms: [room()], walls: [], openings: [] }));
    expect(m.rooms[0]?.centre[0]).toBeCloseTo(2.5);
    expect(m.rooms[0]?.centre[1]).toBeCloseTo(2);
  });

  it('defaults the wall height to 2.6 and uses the layer value when given', () => {
    expect(model(oneWall([])).wallHeight).toBe(2.6);
    expect(model(oneWall([], 3)).wallHeight).toBe(3);
  });

  it('keeps partOf when it names another room and drops it otherwise', () => {
    const m = model(
      level({
        rooms: [room('main'), room('annex', [[600, 0], [800, 0], [800, 200]], { partOf: 'main' }), room('lost', [[0, 500], [100, 500], [100, 600]], { partOf: 'nowhere' }), room('self', [[0, 700], [100, 700], [100, 800]], { partOf: 'self' })],
        walls: [],
        openings: [],
      }),
    );
    const byId = Object.fromEntries(m.rooms.map((x) => [x.id, x]));
    expect(byId['annex']?.partOf).toBe('main');
    expect('partOf' in byId['main']!).toBe(false);
    expect('partOf' in byId['lost']!).toBe(false);
    expect('partOf' in byId['self']!).toBe(false);
    expect(m.rooms).toHaveLength(4);
  });

  it('resolves partOf to the main room of a chain', () => {
    const piece = (id: string, partOf: string, at: number) => room(id, [[at, 500], [at + 50, 500], [at + 50, 550]], { partOf });
    const m = model(level({ rooms: [room('main'), piece('b', 'main', 0), piece('c', 'b', 100), piece('d', 'c', 200)], walls: [], openings: [] }));
    const byId = Object.fromEntries(m.rooms.map((x) => [x.id, x.partOf]));
    expect(byId).toEqual({ main: undefined, b: 'main', c: 'main', d: 'main' });
  });

  it('drops partOf on every room of a cycle and keeps what leads into it', () => {
    const piece = (id: string, partOf: string, at: number) => room(id, [[at, 500], [at + 50, 500], [at + 50, 550]], { partOf });
    const m = model(
      level({ rooms: [room('a', SQUARE, { partOf: 'b' }), piece('b', 'c', 0), piece('c', 'a', 100), piece('d', 'a', 200), piece('e', 'e', 300)], walls: [], openings: [] }),
    );
    const byId = Object.fromEntries(m.rooms.map((x) => [x.id, x.partOf]));
    expect(byId).toEqual({ a: undefined, b: undefined, c: undefined, d: 'a', e: undefined });
  });

  it('changes key when a plan revision changes, and not otherwise', () => {
    const a = model(oneWall([])).key;
    expect(model(oneWall([])).key).toBe(a);
    const l = oneWall([]);
    (l.plans[0] as { revision: number }).revision = 4;
    expect(model(l).key).not.toBe(a);
    expect(a).toContain('lvl');
  });

  it('does not import three', () => {
    for (const file of ['../src/three-scene.ts', '../src/three-api.ts']) {
      expect(readFileSync(new URL(file, import.meta.url), 'utf8')).not.toMatch(/from ['"]three/);
    }
  });
});

describe('buildThreeModel: walls and openings', () => {
  it('makes one full-height piece for a wall with no opening', () => {
    const m = model(oneWall([]));
    expect(m.walls).toEqual([{ from: [0, 0], to: [5, 0], thickness: 0.2, y0: 0, y1: 2.6, kind: 'wall' }]);
  });

  it('cuts a door out of the wall and leaves a lintel over the gap', () => {
    const m = model(oneWall([door(200, 300, { sill: 0, height: 2.1 })]));
    expect(pieces(m)).toEqual([
      [0, 2, 0, 2.6, 'wall'],
      [2, 3, 2.1, 2.6, 'wall'],
      [3, 5, 0, 2.6, 'wall'],
    ]);
    expect(m.walls.every((w) => w.thickness === 0.2)).toBe(true);
  });

  it('uses 2.1 m for a door that gives no height', () => {
    expect(pieces(model(oneWall([door(200, 300)])))).toContainEqual([2, 3, 2.1, 2.6, 'wall']);
  });

  it('cuts a window: wall below the sill, glass, wall above', () => {
    const m = model(oneWall([windowAt(200, 300, { sill: 0.9, height: 1.2 })]));
    expect(pieces(m)).toEqual([
      [0, 2, 0, 2.6, 'wall'],
      [2, 3, 0, 0.9, 'wall'],
      [2, 3, 0.9, 2.1, 'glass'],
      [2, 3, 2.1, 2.6, 'wall'],
      [3, 5, 0, 2.6, 'wall'],
    ]);
  });

  it('uses sill 0.9 and height 1.2 for a window that gives neither', () => {
    expect(pieces(model(oneWall([windowAt(200, 300)])))).toContainEqual([2, 3, 0.9, 2.1, 'glass']);
  });

  it('clips an opening taller than the wall, with no lintel', () => {
    expect(pieces(model(oneWall([door(200, 300, { height: 3 })])))).toEqual([
      [0, 2, 0, 2.6, 'wall'],
      [3, 5, 0, 2.6, 'wall'],
    ]);
    expect(pieces(model(oneWall([windowAt(200, 300, { sill: 0.9, height: 3 })])))).toEqual([
      [0, 2, 0, 2.6, 'wall'],
      [2, 3, 0, 0.9, 'wall'],
      [2, 3, 0.9, 2.6, 'glass'],
      [3, 5, 0, 2.6, 'wall'],
    ]);
  });

  it('clips against a lower wall height', () => {
    expect(pieces(model(oneWall([door(200, 300)], 2)))).toEqual([
      [0, 2, 0, 2, 'wall'],
      [3, 5, 0, 2, 'wall'],
    ]);
  });

  it('ignores an opening that lies on no wall', () => {
    const far = { type: 'door', from: [200, 40], to: [300, 40] } as RoomsInput['openings'][number];
    expect(pieces(model(oneWall([far])))).toEqual([[0, 5, 0, 2.6, 'wall']]);
  });

  it('assigns an opening within half the thickness plus 5 cm, and not beyond', () => {
    const near = { type: 'door', from: [200, 14], to: [300, 14] } as RoomsInput['openings'][number];
    const past = { type: 'door', from: [200, 16], to: [300, 16] } as RoomsInput['openings'][number];
    expect(model(oneWall([near])).walls).toHaveLength(3);
    expect(model(oneWall([past])).walls).toHaveLength(1);
  });

  it('ignores an opening across the wall rather than along it', () => {
    const across = { type: 'door', from: [250, -50], to: [250, 50] } as RoomsInput['openings'][number];
    expect(pieces(model(oneWall([across])))).toEqual([[0, 5, 0, 2.6, 'wall']]);
  });

  it('cuts two openings on one wall', () => {
    const m = model(oneWall([door(100, 200), windowAt(300, 400)]));
    expect(pieces(m)).toEqual([
      [0, 1, 0, 2.6, 'wall'],
      [1, 2, 2.1, 2.6, 'wall'],
      [2, 3, 0, 2.6, 'wall'],
      [3, 4, 0, 0.9, 'wall'],
      [3, 4, 0.9, 2.1, 'glass'],
      [3, 4, 2.1, 2.6, 'wall'],
      [4, 5, 0, 2.6, 'wall'],
    ]);
  });

  it('clips an opening that runs past the end of the wall', () => {
    expect(pieces(model(oneWall([door(-100, 100)])))).toEqual([
      [0, 1, 2.1, 2.6, 'wall'],
      [1, 5, 0, 2.6, 'wall'],
    ]);
    expect(pieces(model(oneWall([door(400, 700)])))).toEqual([
      [0, 4, 0, 2.6, 'wall'],
      [4, 5, 2.1, 2.6, 'wall'],
    ]);
    // Past the end altogether: nothing to cut.
    expect(pieces(model(oneWall([door(600, 700)])))).toEqual([[0, 5, 0, 2.6, 'wall']]);
  });

  it('never produces a piece of zero or negative size for overlapping openings', () => {
    const m = model(oneWall([door(100, 300), windowAt(200, 400), door(250, 250), windowAt(0, 0)]));
    for (const w of m.walls) {
      expect(Math.abs(w.to[0] - w.from[0])).toBeGreaterThan(1e-6);
      expect(w.y1 - w.y0).toBeGreaterThan(1e-6);
    }
    // Where the door and the window overlap the door wins: open to 2.1.
    expect(pieces(m)).toContainEqual([2, 3, 2.1, 2.6, 'wall']);
    expect(pieces(m).filter((p) => p[0] >= 2 && p[1] <= 3 && p[4] === 'glass')).toEqual([]);
    // Beyond the door the window shows.
    expect(pieces(m)).toContainEqual([3, 4, 0.9, 2.1, 'glass']);
  });

  it('keeps walls given backwards and skips a wall of no length', () => {
    const l = level({
      rooms: [room()],
      walls: [{ from: [500, 0], to: [0, 0], thickness: 0.2 }, { from: [10, 10], to: [10, 10], thickness: 0.2 }],
      openings: [door(200, 300)],
    });
    expect(pieces(model(l))).toEqual([
      [0, 2, 0, 2.6, 'wall'],
      [2, 3, 2.1, 2.6, 'wall'],
      [3, 5, 0, 2.6, 'wall'],
    ]);
  });
});

const furnished = (item: Partial<HomeFurniture> & { type: string }): ThreeModel =>
  model(
    level(
      { rooms: [room()], walls: [], openings: [] },
      [{ id: 'f1', roomId: 'r1', x: 100, y: 200, rotation: 0, width: 1.2, depth: 0.6, height: 2, builtIn: false, ...item }],
    ),
  );

describe('buildThreeModel: furniture', () => {
  it('makes a wardrobe one body box of its size, at its spot', () => {
    const f = furnished({ type: 'wardrobe', rotation: 90, width: 1.35, depth: 0.84, height: 2.4 }).furniture;
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ id: 'f1', type: 'wardrobe', roomId: 'r1' });
    expect(f[0]?.boxes).toEqual([{ centre: [1, 1.2, 2], size: [1.35, 2.4, 0.84], turn: 90, part: 'body' }]);
  });

  it('makes an unknown type one body box of its size', () => {
    const boxes = furnished({ type: 'mystery', width: 0.5, depth: 0.4, height: 0.3 }).furniture[0]!.boxes;
    expect(boxes).toEqual([{ centre: [1, 0.15, 2], size: [0.5, 0.3, 0.4], turn: 0, part: 'body' }]);
  });

  it('makes a bed a low body and a raised head on its back side', () => {
    const bed = (rotation: HomeFurniture['rotation']) =>
      furnished({ type: 'bed', rotation, width: 1.6, depth: 2, height: 0.6 }).furniture[0]!.boxes;
    const [body, head] = bed(90) as [Box3, Box3];
    expect(body.part).toBe('body');
    expect(body.size).toEqual([1.6, expect.closeTo(0.33), 2]);
    expect(body.centre[0]).toBeCloseTo(1);
    expect(head.size).toEqual([1.6, 0.6, 0.1]);
    expect(head.turn).toBe(90);
    // The head board sits at the back: right (+x) for 90, left for 270, top for 0, bottom for 180.
    expect(head.centre).toEqual([1.95, 0.3, 2]);
    expect(bed(270)[1]!.centre).toEqual([0.05, 0.3, 2]);
    expect(bed(270)[1]!.turn).toBe(270);
    expect(bed(0)[1]!.centre).toEqual([1, 0.3, 1.05]);
    expect(bed(180)[1]!.centre).toEqual([1, 0.3, 2.95]);
  });

  it('puts the head of an unturned bed at the top of the plan (smaller z)', () => {
    const boxes = furnished({ type: 'bed', rotation: 0, width: 1.6, depth: 2, height: 0.6 }).furniture[0]!.boxes;
    expect(boxes[1]!.centre[2]).toBeLessThan(2 - 0.9);
    expect(boxes[1]!.centre[0]).toBeCloseTo(1);
  });

  it('makes a sofa a seat and a back on its back side', () => {
    const boxes = furnished({ type: 'sofa', rotation: 180, width: 2, depth: 0.9, height: 0.85 }).furniture[0]!.boxes;
    expect(boxes).toHaveLength(2);
    const [seat, back] = boxes as [(typeof boxes)[number], (typeof boxes)[number]];
    expect(seat.size).toEqual([2, expect.closeTo(0.425), 0.9]);
    expect(back.size[1]).toBeCloseTo(0.85);
    expect(back.size[0]).toBe(2);
    // Back at the bottom of the plan for rotation 180: larger z.
    expect(back.centre[2]).toBeGreaterThan(2 + 0.3);
  });

  it.each(['dining-table', 'desk'])('makes a %s a top plus four legs', (type) => {
    const boxes = furnished({ type, width: 1.4, depth: 0.7, height: 0.75 }).furniture[0]!.boxes;
    expect(boxes).toHaveLength(5);
    const top = boxes[0]!;
    expect(top.size[0]).toBe(1.4);
    expect(top.size[2]).toBe(0.7);
    expect(top.centre[1] + top.size[1] / 2).toBeCloseTo(0.75);
    const legs = boxes.slice(1);
    for (const leg of legs) {
      expect(leg.centre[1] + leg.size[1] / 2).toBeCloseTo(top.centre[1] - top.size[1] / 2);
      expect(leg.centre[1] - leg.size[1] / 2).toBeCloseTo(0);
    }
    const corners = new Set(legs.map((l) => `${Math.sign(l.centre[0] - 1)},${Math.sign(l.centre[2] - 2)}`));
    expect(corners.size).toBe(4);
  });

  it('makes a tv a console plus a screen box on its back side', () => {
    const tv = (rotation: HomeFurniture['rotation']) =>
      furnished({ type: 'tv', rotation, width: 1.4, depth: 0.4, height: 0.8 }).furniture[0]!.boxes;
    const boxes = tv(0);
    expect(boxes.map((b) => b.part)).toEqual(['body', 'screen']);
    expect(boxes[1]!.centre[1] - boxes[1]!.size[1] / 2).toBeCloseTo(boxes[0]!.size[1]);
    expect(boxes[1]!.centre[1] + boxes[1]!.size[1] / 2).toBeCloseTo(0.8);
    expect(boxes[1]!.size).toEqual([1.4, expect.closeTo(0.4), 0.06]);
    // The screen is thin and sits towards the back: top (smaller z) for 0, right (larger x) for 90.
    expect(boxes[1]!.centre).toEqual([1, 0.6, 1.84]);
    expect(tv(90)[1]!.centre).toEqual([1.16, 0.6, 2]);
    expect(tv(90)[1]!.turn).toBe(90);
  });

  it('moves the legs of a turned table with the table', () => {
    const boxes = furnished({ type: 'desk', rotation: 90, width: 2, depth: 0.5, height: 0.75 }).furniture[0]!.boxes;
    // Turned 90 degrees the table is long along z.
    const zs = boxes.slice(1).map((b) => b.centre[2]);
    expect(Math.max(...zs) - Math.min(...zs)).toBeGreaterThan(1.5);
    expect(boxes.every((b) => b.turn === 90)).toBe(true);
  });

  it.each([
    ['desk', { width: 1, depth: 0.5, height: 0.05 }],
    ['desk', { width: 1, depth: 0.05, height: 0.75 }],
    ['desk', { width: 0.05, depth: 0.05, height: 0.75 }],
    ['coffee-table', { width: 1, depth: 0.6, height: 0.03 }],
    ['dining-table', { width: 1, depth: 0.6, height: 0.06 }],
    ['bed', { width: 1.6, depth: 0.08, height: 0.5 }],
    ['bed', { width: 1.6, depth: 2, height: 0.01 }],
    ['sofa', { width: 2, depth: 0.05, height: 0.85 }],
    ['tv', { width: 1.4, depth: 0.05, height: 0.8 }],
    ['tv', { width: 0.03, depth: 0.4, height: 0.02 }],
  ] as const)('keeps every box of a tiny %s inside its footprint and height', (type, size) => {
    const boxes = furnished({ type, rotation: 0, ...size }).furniture[0]!.boxes;
    for (const b of boxes) {
      for (const n of b.size) expect(n).toBeGreaterThan(0);
      expect(b.centre[0] - b.size[0] / 2).toBeGreaterThanOrEqual(1 - size.width / 2 - 1e-6);
      expect(b.centre[0] + b.size[0] / 2).toBeLessThanOrEqual(1 + size.width / 2 + 1e-6);
      expect(b.centre[2] - b.size[2] / 2).toBeGreaterThanOrEqual(2 - size.depth / 2 - 1e-6);
      expect(b.centre[2] + b.size[2] / 2).toBeLessThanOrEqual(2 + size.depth / 2 + 1e-6);
      expect(b.centre[1] - b.size[1] / 2).toBeGreaterThanOrEqual(-1e-6);
      expect(b.centre[1] + b.size[1] / 2).toBeLessThanOrEqual(size.height + 1e-6);
    }
  });

  it('leaves the legs out of a table with no room under its top', () => {
    expect(furnished({ type: 'coffee-table', width: 1, depth: 0.6, height: 0.03 }).furniture[0]!.boxes).toHaveLength(1);
    expect(furnished({ type: 'desk', width: 1, depth: 0.5, height: 0.05 }).furniture[0]!.boxes).toHaveLength(1);
    expect(furnished({ type: 'desk', width: 1, depth: 0.5, height: 0.75 }).furniture[0]!.boxes).toHaveLength(5);
  });

  it('keeps the room id or null', () => {
    expect(furnished({ type: 'wc', roomId: null }).furniture[0]?.roomId).toBeNull();
  });

  it('leaves out a furniture item that fails the server rules and builds the rest', () => {
    const good = { id: 'ok', type: 'wardrobe', roomId: null, x: 100, y: 100, rotation: 0, width: 1, depth: 1, height: 1, builtIn: false };
    const bad = [
      { ...good, id: 'rot', rotation: 45 },
      { ...good, id: 'neg', width: -1 },
      { ...good, id: 'zero', height: 0 },
      { ...good, id: 'inf', x: Infinity },
      { ...good, id: 'str', y: '3' },
      { ...good, id: 'notype', type: 3 },
      { ...good, id: 5 },
      null,
      'text',
    ];
    const m = model(level({ rooms: [room()], walls: [], openings: [] }, [bad[0], good, ...bad.slice(1), { ...good, id: 'ok2' }]));
    expect(m.furniture.map((f) => f.id)).toEqual(['ok', 'ok2']);
  });

  it('treats furniture that is not a list as none', () => {
    expect(model(level({ rooms: [room()], walls: [], openings: [] }, { a: 1 })).furniture).toEqual([]);
    expect(model(level({ rooms: [room()], walls: [], openings: [] }, 'x')).furniture).toEqual([]);
    expect(model(level({ rooms: [room()], walls: [], openings: [] })).furniture).toEqual([]);
  });
});

const fixtureLevel = (pkg: unknown): HomeLevel => structuredClone((pkg as HomePackage).levels[0] as HomeLevel);

/** Whether a wall of the given kind occupies the point (x, z) at height y. */
function occupied(walls: WallPiece[], kind: WallPiece['kind'], x: number, z: number, y: number): boolean {
  return walls.some((w) => {
    if (w.kind !== kind || y < w.y0 || y > w.y1) return false;
    const dx = w.to[0] - w.from[0];
    const dz = w.to[1] - w.from[1];
    const len = Math.hypot(dx, dz);
    const t = ((x - w.from[0]) * dx + (z - w.from[1]) * dz) / len;
    const side = Math.abs(((x - w.from[0]) * dz - (z - w.from[1]) * dx) / len);
    return t >= 0 && t <= len && side <= w.thickness / 2;
  });
}

describe('buildThreeModel: the sample house', () => {
  const l = fixtureLevel(fixture3d);
  const m = model(l);
  const scale = l.rooms!.scale;

  it('has five rooms and eight pieces of furniture', () => {
    expect(m.rooms.map((x) => x.name)).toEqual(['Living', 'Kitchen', 'Bedroom', 'Bathroom', 'Study']);
    expect(m.furniture.map((f) => f.type).sort()).toEqual(
      ['bed', 'desk', 'dining-table', 'kitchen-counter', 'sofa', 'tv', 'wardrobe', 'wc'],
    );
    expect(m.key).toBe('level-1|plan-1-sh@4,plan-1-lt@2');
  });

  it('is about 10 by 8.4 metres', () => {
    expect(m.bounds.minX).toBeCloseTo(80 * scale);
    expect(m.bounds.maxX).toBeCloseTo(920 * scale);
    expect(m.bounds.minZ).toBeCloseTo(100 * scale);
    expect(m.bounds.maxZ).toBeCloseTo(800 * scale);
  });

  it('opens every door and window of the layer', () => {
    for (const o of l.rooms!.openings) {
      // Along the whole opening (every 5 percent), so a stub of wall left in a doorway shows up.
      for (let i = 1; i < 20; i++) {
        const t = i / 20;
        const x = (o.from[0] + (o.to[0] - o.from[0]) * t) * scale;
        const z = (o.from[1] + (o.to[1] - o.from[1]) * t) * scale;
        if (o.type === 'door') {
          expect(occupied(m.walls, 'wall', x, z, 1)).toBe(false);
          expect(occupied(m.walls, 'wall', x, z, 2.4)).toBe(true);
        } else {
          expect(occupied(m.walls, 'wall', x, z, 0.5)).toBe(true);
          expect(occupied(m.walls, 'glass', x, z, 1.5)).toBe(true);
          expect(occupied(m.walls, 'wall', x, z, 1.5)).toBe(false);
        }
      }
    }
  });

  it('puts every furniture box inside the bounds', () => {
    for (const f of m.furniture) {
      for (const b of f.boxes) {
        expect(b.centre[0]).toBeGreaterThan(m.bounds.minX);
        expect(b.centre[0]).toBeLessThan(m.bounds.maxX);
        expect(b.centre[2]).toBeGreaterThan(m.bounds.minZ);
        expect(b.centre[2]).toBeLessThan(m.bounds.maxZ);
      }
    }
  });
});

describe('buildThreeModel: the rooms fixture', () => {
  it('builds from the Task 2 fixture', () => {
    const m = model(fixtureLevel(roomsFixture));
    expect(m.rooms.map((x) => x.id)).toEqual(['room-living', 'room-bedroom']);
    expect(m.furniture.map((f) => f.id)).toEqual(['wardrobe1', 'bed1']);
    expect(m.wallHeight).toBe(2.6);
  });
});

// ---------------------------------------------------------------- devices

interface Spec {
  id: string;
  categoryId: CategoryId;
  /** Marker position in plan units. */
  x?: number;
  y?: number;
  /** A path instead of a marker. */
  path?: { kind: 'led-strip' | 'track' | 'curtain'; points: [number, number][] };
  plan?: 'smart-home' | 'lighting';
  productName?: string;
  variantName?: string;
  label?: string;
  drawn?: boolean;
  color?: string;
}

/** A level whose two plans hold the given devices; scale 0.01. */
function deviceLevel(specs: Spec[], rooms: Partial<RoomsInput> = {}): HomeLevel {
  const base = level({ rooms: [room()], walls: [], openings: [], ...rooms });
  const plan = (type: 'smart-home' | 'lighting') => {
    const mine = specs.filter((s) => (s.plan ?? 'smart-home') === type);
    return {
      id: `plan-${type}`,
      type,
      revision: 1,
      width: 1000,
      height: 1000,
      background: { imageId: 'img', key: 'k' },
      scene: {
        width: 1000,
        height: 1000,
        legend: [],
        items: [
          ...mine.map((s, z) =>
            s.path
              ? { type: 'path', elementId: s.id, z, categoryId: s.categoryId, kind: s.path.kind, color: s.color ?? '#123456', points: s.path.points.map(([x, y]) => ({ x, y })) }
              : { type: 'marker', elementId: s.id, z, categoryId: s.categoryId, x: s.x, y: s.y, color: s.color ?? '#123456', badge: { text: 'XX', color: '#ffffff' } },
          ),
          { type: 'note', elementId: 'note', z: 99, x: 5, y: 5, text: 'hi' },
        ],
      },
      elements: mine.map((s) => ({
        id: s.id,
        categoryId: s.categoryId,
        kind: s.path ? s.path.kind : 'point',
        productName: s.productName ?? 'Product',
        variantName: s.variantName ?? 'Variant',
        label: s.label ?? '',
        drawn: s.drawn ?? true,
      })),
    };
  };
  return { ...base, plans: [plan('smart-home'), plan('lighting')] } as unknown as HomeLevel;
}

const devicesOf = (specs: Spec[], rooms: Partial<RoomsInput> = {}) => model(deviceLevel(specs, rooms)).devices;
const one = (spec: Spec, rooms: Partial<RoomsInput> = {}) => {
  const [d, ...rest] = devicesOf([spec], rooms);
  expect(rest).toEqual([]);
  return d!;
};

describe('buildThreeModel: placing devices by category', () => {
  it.each<[CategoryId]>([['downlights'], ['surface-lights'], ['spotlights'], ['pendant-lights'], ['track-lights'], ['magnetic-track-lights'], ['misc-lighting'], ['ceiling-fans']])(
    'puts a %s marker as a disc at ceiling height',
    (categoryId) => {
      const d = one({ id: 'a', categoryId, x: 250, y: 200, color: '#abcdef' });
      expect(d).toMatchObject({ elementId: 'a', categoryId, shape: 'disc', roomId: 'r1', at: [2.5, 2.6, 2], color: '#abcdef' });
      expect(d.normal).toBeUndefined();
      expect(d.points).toBeUndefined();
    },
  );

  it('puts a ceiling sensor as a pill at ceiling height, and uses the wall height of the layer', () => {
    expect(one({ id: 's', categoryId: 'sensors', x: 250, y: 200, productName: 'Motion Sensor' })).toMatchObject({ shape: 'pill', at: [2.5, 2.6, 2] });
    expect(one({ id: 's', categoryId: 'sensors', x: 250, y: 200 }, { wallHeight: 3 }).at).toEqual([2.5, 3, 2]);
  });

  it.each([
    ['product', { productName: 'Door/Window Sensor' }],
    ['variant', { variantName: 'Window contact' }],
    ['label', { label: 'Back DOOR' }],
  ])('treats a sensor whose %s says door, window or contact as a door sensor', (_n, text) => {
    const d = one({ id: 's', categoryId: 'sensors', x: 250, y: 200, ...text });
    expect(d.shape).toBe('pill');
    expect(d.at[1]).toBe(2.0);
    expect(d.badge).toEqual({ text: 'XX', color: '#ffffff' });
  });

  it('puts a strip along its path 0.3 m under the ceiling and a track path at ceiling height', () => {
    const path = [[100, 100], [300, 100], [300, 300]] as [number, number][];
    const strip = one({ id: 'l', categoryId: 'led-strips', plan: 'lighting', path: { kind: 'led-strip', points: path } });
    expect(strip.shape).toBe('strip');
    expect(strip.points).toEqual([[1, 2.3, 1], [3, 2.3, 1], [3, 2.3, 3]]);
    expect(strip.at[1]).toBeCloseTo(2.3);
    expect(strip.roomId).toBe('r1');
    const track = one({ id: 't', categoryId: 'track-lights', plan: 'lighting', path: { kind: 'track', points: path } });
    expect(track.shape).toBe('strip');
    expect(track.points!.map((p) => p[1])).toEqual([2.6, 2.6, 2.6]);
  });

  it('puts the centre of a strip at the middle of its length', () => {
    const d = one({ id: 'l', categoryId: 'led-strips', plan: 'lighting', path: { kind: 'led-strip', points: [[100, 100], [300, 100], [300, 300]] } });
    // Total length 4 m: the middle is the corner at (3, 1).
    expect(d.at[0]).toBeCloseTo(3);
    expect(d.at[2]).toBeCloseTo(1);
    const straight = one({ id: 'l', categoryId: 'led-strips', plan: 'lighting', path: { kind: 'led-strip', points: [[100, 100], [500, 100]] } });
    expect(straight.at.map((n) => Math.round(n * 1000) / 1000)).toEqual([3, 2.3, 1]);
  });

  it.each<[CategoryId, number]>([['smart-switches', 1.2], ['control-panels', 1.2], ['cameras', 1.5], ['smart-locks', 1.5], ['gateways', 1.5], ['network-devices', 1.5], ['misc-smart-home', 1.5]])(
    'puts a %s marker as a badge at %s m, and leaves it where it was drawn away from walls',
    (categoryId, y) => {
      const d = one({ id: 'a', categoryId, x: 250, y: 200 });
      expect(d).toMatchObject({ shape: 'badge', at: [2.5, y, 2], roomId: 'r1' });
      expect(d.normal).toBeUndefined();
      expect(d.badge).toEqual({ text: 'XX', color: '#ffffff' });
    },
  );

  it('puts an aircon controller as a pill at 2.1 m', () => {
    expect(one({ id: 'a', categoryId: 'aircon-controllers', x: 250, y: 200 })).toMatchObject({ shape: 'pill', at: [2.5, 2.1, 2] });
  });

  it('makes a curtain from its two ends, with no wall to land on', () => {
    const d = one({ id: 'c', categoryId: 'curtains-blinds', path: { kind: 'curtain', points: [[100, 200], [300, 200]] } });
    expect(d.shape).toBe('curtain');
    expect(d.points).toEqual([[1, 0, 2], [3, 0, 2]]);
    expect(d.at).toEqual([2, 1.3, 2]);
    expect(d.normal).toBeUndefined();
  });

  it('uses only the two ends of a curtain path', () => {
    const d = one({ id: 'c', categoryId: 'curtains-blinds', path: { kind: 'curtain', points: [[100, 200], [200, 210], [300, 200]] } });
    expect(d.points).toEqual([[1, 0, 2], [3, 0, 2]]);
  });

  it('puts a curtain on the face of the wall next to it, on its side', () => {
    const d = one(
      { id: 'c', categoryId: 'curtains-blinds', path: { kind: 'curtain', points: [[100, 20], [300, 20]] } },
      { walls: [{ from: [0, 0], to: [500, 0], thickness: 0.2 }] },
    );
    expect(d.points).toEqual([[1, 0, 0.12], [3, 0, 0.12]]);
    expect(d.at).toEqual([2, 1.3, 0.12]);
    expect(d.normal).toEqual([0, 1]);
  });

  it('makes a path of one point a point device at that point', () => {
    const one1 = (categoryId: CategoryId, kind: 'led-strip' | 'track' | 'curtain', rooms: Partial<RoomsInput> = {}) =>
      one({ id: 'p', categoryId, plan: 'lighting', path: { kind, points: [[100, 200]] } }, rooms);
    expect(one1('led-strips', 'led-strip')).toMatchObject({ shape: 'disc', at: [1, 2.3, 2], roomId: 'r1' });
    expect(one1('track-lights', 'track')).toMatchObject({ shape: 'disc', at: [1, 2.6, 2] });
    const curtain = one({ id: 'p', categoryId: 'curtains-blinds', path: { kind: 'curtain', points: [[20, 200]] } }, { walls: [{ from: [0, 0], to: [0, 400], thickness: 0.2 }] });
    expect(curtain).toMatchObject({ shape: 'badge', at: [0.12, 1.5, 2], normal: [1, 0], roomId: 'r1' });
    expect(one1('curtains-blinds', 'curtain').at).toEqual([1, 1.5, 2]);
  });

  it('gives no device for a path with no point', () => {
    expect(devicesOf([{ id: 'c', categoryId: 'curtains-blinds', path: { kind: 'curtain', points: [] } }])).toEqual([]);
  });
});

type WallSpec = RoomsInput['walls'][number];
const wallTop: WallSpec = { from: [0, 0], to: [500, 0], thickness: 0.2 };
const switchAt = (x: number, y: number, extra: Partial<Spec> = {}): Spec => ({ id: 'sw', categoryId: 'smart-switches', x, y, ...extra });

describe('buildThreeModel: mounting devices on walls', () => {
  it('puts a switch 0.2 m from a wall on that wall face, on its side, facing out', () => {
    const d = one(switchAt(100, 20), { walls: [wallTop] });
    expect(d.at).toEqual([1, 1.2, 0.12]);
    expect(d.normal).toEqual([0, 1]);
    expect(d.roomId).toBe('r1');
  });

  it('uses the side the marker is on', () => {
    const d = one(switchAt(100, -20), { walls: [wallTop] });
    expect(d.at).toEqual([1, 1.2, -0.12]);
    expect(d.normal).toEqual([0, -1]);
    expect(d.roomId).toBeNull();
  });

  it('mounts on a wall that runs the other way, whichever way it was drawn', () => {
    const wall: WallSpec = { from: [500, 400], to: [500, 0], thickness: 0.1 };
    const d = one(switchAt(480, 200), { walls: [wall] });
    expect(d.at).toEqual([4.93, 1.2, 2]);
    expect(d.normal).toEqual([-1, 0]);
    const other = one(switchAt(520, 200), { walls: [wall] });
    expect(other.at).toEqual([5.07, 1.2, 2]);
    expect(other.normal).toEqual([1, 0]);
  });

  it('keeps a switch beside a wall between two rooms in its own room', () => {
    const rooms = [room('left', [[0, 0], [500, 0], [500, 400], [0, 400]]), room('right', [[500, 0], [1000, 0], [1000, 400], [500, 400]])];
    const walls: WallSpec[] = [{ from: [500, 0], to: [500, 400], thickness: 0.1 }];
    const l = one(switchAt(480, 200), { rooms, walls });
    expect(l.roomId).toBe('left');
    expect(l.at).toEqual([4.93, 1.2, 2]);
    expect(one(switchAt(520, 200), { rooms, walls }).roomId).toBe('right');
  });

  it('leaves a switch 0.5 m from every wall where it was drawn', () => {
    const d = one(switchAt(250, 60), { walls: [wallTop] });
    expect(d.at).toEqual([2.5, 1.2, 0.6]);
    expect(d.normal).toBeUndefined();
  });

  it('measures the limit from the wall face: 0.4 m', () => {
    // Wall 0.1 thick: 0.44 from the centreline is 0.39 from the face (mounted), 0.46 is 0.41 (not).
    const thin = [{ from: [0, 0], to: [500, 0], thickness: 0.1 }] as RoomsInput['walls'];
    expect(one(switchAt(250, 44), { walls: thin }).normal).toEqual([0, 1]);
    expect(one(switchAt(250, 46), { walls: thin }).normal).toBeUndefined();
  });

  it('picks the nearest of several walls', () => {
    const walls: WallSpec[] = [wallTop, { from: [0, 400], to: [500, 400], thickness: 0.2 }];
    const d = one(switchAt(100, 380), { walls });
    expect(d.at).toEqual([1, 1.2, 3.88]);
    expect(d.normal).toEqual([0, -1]);
  });

  it('puts a door sensor, a camera and an aircon on the wall at their heights', () => {
    const [door, cam, ac] = devicesOf(
      [
        { id: 'a', categoryId: 'sensors', x: 100, y: 20, productName: 'Door Sensor' },
        { id: 'b', categoryId: 'cameras', x: 200, y: 20 },
        { id: 'c', categoryId: 'aircon-controllers', x: 300, y: 20 },
      ],
      { walls: [wallTop] },
    );
    expect(door!.at).toEqual([1, 2, 0.12]);
    expect(cam!.at).toEqual([2, 1.5, 0.12]);
    expect(ac!.at).toEqual([3, 2.1, 0.12]);
    for (const d of [door, cam, ac]) expect(d!.normal).toEqual([0, 1]);
  });

  it('does not move ceiling devices onto a wall', () => {
    const d = one({ id: 'a', categoryId: 'downlights', x: 100, y: 20 }, { walls: [wallTop] });
    expect(d.at).toEqual([1, 2.6, 0.2]);
    expect(d.normal).toBeUndefined();
    const s = one({ id: 'a', categoryId: 'sensors', x: 100, y: 20 }, { walls: [wallTop] });
    expect(s.at).toEqual([1, 2.6, 0.2]);
  });

  it('lets mounts override the height', () => {
    const d = one(switchAt(100, 20), { walls: [wallTop], mounts: { sw: { height: 0.9 } } });
    expect(d.at).toEqual([1, 0.9, 0.12]);
    expect(one(switchAt(250, 200), { mounts: { sw: { height: 1.05 } } }).at).toEqual([2.5, 1.05, 2]);
    const light = one({ id: 'dl', categoryId: 'downlights', x: 250, y: 200 }, { mounts: { dl: { height: 2.2 } } });
    expect(light.at).toEqual([2.5, 2.2, 2]);
    const strip = one(
      { id: 'l', categoryId: 'led-strips', plan: 'lighting', path: { kind: 'led-strip', points: [[100, 100], [300, 100]] } },
      { mounts: { l: { height: 2.0 } } },
    );
    expect(strip.points!.map((p) => p[1])).toEqual([2, 2]);
  });

  it('lets mounts override the wall, even a far one', () => {
    const walls: WallSpec[] = [wallTop, { from: [0, 400], to: [500, 400], thickness: 0.1 }];
    // Beside the top wall, but told to sit on the bottom one.
    const d = one(switchAt(100, 20), { walls, mounts: { sw: { wall: [[0, 400], [500, 400]] } } });
    expect(d.at).toEqual([1, 1.2, 3.93]);
    expect(d.normal).toEqual([0, -1]);
    // Far from every wall, still pulled onto the one it names.
    const far = one(switchAt(250, 200), { walls, mounts: { sw: { wall: [[0, 0], [500, 0]] } } });
    expect(far.at).toEqual([2.5, 1.2, 0.12]);
    expect(far.normal).toEqual([0, 1]);
  });

  it('ignores malformed mounts', () => {
    const d = one(switchAt(100, 20), { walls: [wallTop], mounts: { sw: { height: 'x', wall: [[0, 0]] } } as never });
    expect(d.at).toEqual([1, 1.2, 0.12]);
  });
});

describe('buildThreeModel: which devices and which room', () => {
  it('gives the room whose polygon holds the marker, and null outside every room', () => {
    const rooms = [room('a', [[0, 0], [300, 0], [300, 400], [0, 400]]), room('b', [[300, 0], [600, 0], [600, 400], [300, 400]])];
    const ds = devicesOf(
      [
        { id: '1', categoryId: 'downlights', x: 100, y: 100 },
        { id: '2', categoryId: 'downlights', x: 400, y: 100 },
        { id: '3', categoryId: 'downlights', x: 900, y: 100 },
      ],
      { rooms },
    );
    expect(ds.map((d) => d.roomId)).toEqual(['a', 'b', null]);
    expect(ds).toHaveLength(3);
  });

  it('takes the first room in the level for a marker on a shared edge or inside two rooms', () => {
    const a = room('a', [[0, 0], [300, 0], [300, 400], [0, 400]]);
    const b = room('b', [[300, 0], [600, 0], [600, 400], [300, 400]]);
    const overlap = room('c', [[250, 0], [550, 0], [550, 400], [250, 400]]);
    const specs: Spec[] = [
      { id: 'edge', categoryId: 'downlights', x: 300, y: 100 },
      { id: 'corner', categoryId: 'downlights', x: 300, y: 0 },
      { id: 'both', categoryId: 'downlights', x: 275, y: 100 },
    ];
    const ids = (rooms: ReturnType<typeof room>[]) => devicesOf(specs, { rooms }).map((d) => d.roomId);
    expect(ids([a, b, overlap])).toEqual(['a', 'a', 'a']);
    expect(ids([b, a, overlap])).toEqual(['b', 'b', 'a']);
    expect(ids([overlap, a, b])).toEqual(['c', 'c', 'c']);
  });

  it('gives a device in a piece of a room the id of the room', () => {
    const rooms = [room('main'), room('annex', [[600, 0], [800, 0], [800, 200], [600, 200]], { partOf: 'main' })];
    expect(one({ id: 'a', categoryId: 'downlights', x: 700, y: 100 }, { rooms }).roomId).toBe('main');
    const chain = [...rooms, room('far', [[900, 0], [1000, 0], [1000, 100], [900, 100]], { partOf: 'annex' })];
    expect(one({ id: 'a', categoryId: 'downlights', x: 950, y: 50 }, { rooms: chain }).roomId).toBe('main');
  });

  it('shows an element drawn in both plans once, at the smart-home spot', () => {
    const ds = devicesOf([
      { id: 'x', categoryId: 'downlights', plan: 'lighting', x: 400, y: 300 },
      { id: 'x', categoryId: 'downlights', plan: 'smart-home', x: 100, y: 100 },
      { id: 'y', categoryId: 'downlights', plan: 'lighting', x: 200, y: 200 },
    ]);
    expect(ds.map((d) => d.elementId).sort()).toEqual(['x', 'y']);
    expect(ds.find((d) => d.elementId === 'x')!.at).toEqual([1, 2.6, 1]);
  });

  it('has one device per drawn element, none for notes or hidden categories', () => {
    const ds = devicesOf([
      { id: 'a', categoryId: 'downlights', x: 100, y: 100 },
      { id: 'b', categoryId: 'downlights', x: 150, y: 100, drawn: false },
    ]);
    expect(ds.map((d) => d.elementId)).toEqual(['a']);
  });

  it('builds the devices of the sample house', () => {
    const l = fixtureLevel(fixture3d);
    const m = model(l);
    const ids = l.plans.flatMap((p) => p.elements.filter((e) => e.drawn).map((e) => e.id));
    expect(m.devices.map((d) => d.elementId).sort()).toEqual([...ids].sort());
    const by = Object.fromEntries(m.devices.map((d) => [d.elementId, d]));
    expect(by['dl4']).toMatchObject({ shape: 'disc', roomId: 'room-living' });
    expect(by['dl4']!.at[1]).toBe(2.6);
    expect(by['dl4']!.at[0]).toBeCloseTo(250 * 0.012);
    expect(['dl1', 'dl2', 'dl3', 'dl5'].map((id) => by[id]!.roomId)).toEqual(['room-bedroom', 'room-bath', 'room-study', 'room-kitchen']);
    expect(by['led1']!.shape).toBe('strip');
    expect(by['sen1']).toMatchObject({ shape: 'pill', roomId: 'room-living' });
    expect(by['sen1']!.at[1]).toBe(2);
    expect(by['mot1']).toMatchObject({ shape: 'pill', roomId: 'room-living' });
    expect(by['mot1']!.at[1]).toBe(2.6);
    expect(by['sw1']!.shape).toBe('badge');
    expect(by['cur2']).toMatchObject({ shape: 'curtain', roomId: 'room-bedroom' });
  });
});

// ---------------------------------------------------------------- live state

const deepFreeze = <T>(o: T): T => {
  if (typeof o === 'object' && o !== null && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const v of Object.values(o)) deepFreeze(v);
  }
  return o;
};

function homeOf(l: HomeLevel, links: Record<string, Link> = {}): HomeResponse {
  return { package: { levels: [l] }, links, quick_panel: [], display: { background: 'soft' }, installer_mode: false, source: 'file', image_urls: {} } as unknown as HomeResponse;
}

const entityLink = (id: string): Link => ({ type: 'entity', id });
const on = (attributes: Record<string, unknown> = {}) => ({ state: 'on', attributes });

describe('threeStates', () => {
  const specs: Spec[] = [
    { id: 'dl1', categoryId: 'downlights', x: 100, y: 100, color: '#111111' },
    { id: 'dl2', categoryId: 'downlights', x: 200, y: 100, color: '#222222' },
    { id: 'cv', categoryId: 'curtains-blinds', path: { kind: 'curtain', points: [[100, 300], [300, 300]] } },
    { id: 'ac', categoryId: 'aircon-controllers', x: 300, y: 200, color: '#0f7c90' },
    { id: 'out', categoryId: 'downlights', x: 900, y: 900 },
  ];
  const l = deviceLevel(specs);
  const m = model(l);
  const states = (hass: HassLike, links: Record<string, Link>) => threeStates(m, homeOf(l, links), hass);

  it('gives an unlinked element status unlinked, level 0 and its 2D colour', () => {
    const s = states(makeHass(), {});
    expect(s.devices['dl1']).toEqual({ status: 'unlinked', color: '#111111', level: 0 });
    expect(Object.keys(s.devices).sort()).toEqual(['ac', 'cv', 'dl1', 'dl2', 'out']);
    expect(s.rooms).toEqual({});
  });

  it('gives a light that is on its colour and level', () => {
    const hass = makeHass({ states: { 'light.a': on({ rgb_color: [255, 0, 0], brightness: 255 }) } });
    const s = states(hass, { dl1: entityLink('light.a') });
    expect(s.devices['dl1']).toEqual({ status: 'on', color: '#ff0000', level: 1 });
    const dim = states(makeHass({ states: { 'light.a': on({ rgb_color: [0, 255, 0], brightness: 1 }) } }), { dl1: entityLink('light.a') });
    expect(dim.devices['dl1']!.color).toBe('#00ff00');
    expect(dim.devices['dl1']!.level).toBeCloseTo(0.35);
  });

  it('gives a light that is on without a colour the warm white', () => {
    const s = states(makeHass({ states: { 'light.a': on() } }), { dl1: entityLink('light.a') });
    expect(s.devices['dl1']).toEqual({ status: 'on', color: '#ffb22e', level: 1 });
  });

  it('gives a light that is off status off and level 0, and keeps its 2D colour', () => {
    const s = states(makeHass({ states: { 'light.a': { state: 'off', attributes: { rgb_color: [255, 0, 0] } } } }), { dl1: entityLink('light.a') });
    expect(s.devices['dl1']).toEqual({ status: 'off', color: '#111111', level: 0 });
    expect(s.rooms).toEqual({});
  });

  it('follows the 2D rules for unavailable, missing and a device link', () => {
    const hass = makeHass({
      states: { 'light.gone': { state: 'unavailable' }, 'light.b': on({ rgb_color: [0, 0, 255] }) },
      devices: { dev: {} },
      entities: { 'light.b': { device_id: 'dev' } },
    });
    const s = states(hass, { dl1: entityLink('light.gone'), dl2: entityLink('light.nope'), ac: { type: 'device', id: 'dev' } });
    expect(s.devices['dl1']).toEqual({ status: 'unavailable', color: '#111111', level: 0 });
    expect(s.devices['dl2']).toEqual({ status: 'missing', color: '#222222', level: 0 });
    expect(s.devices['ac']).toMatchObject({ status: 'on', color: '#0000ff', level: 1 });
  });

  it('gives a cover its position and text', () => {
    const hass = makeHass({ states: { 'cover.c': { state: 'open', attributes: { current_position: 30 } } } });
    const s = states(hass, { cv: entityLink('cover.c') });
    expect(s.devices['cv']).toMatchObject({ status: 'on', position: 30, text: '30%', level: 1 });
    const closed = states(makeHass({ states: { 'cover.c': { state: 'closed', attributes: { current_position: 0 } } } }), { cv: entityLink('cover.c') });
    expect(closed.devices['cv']).toMatchObject({ status: 'off', position: 0, level: 0 });
  });

  it('gives an aircon the text it has in 2D', () => {
    const hass = makeHass({ states: { 'climate.ac': { state: 'cool', attributes: { current_temperature: 24 } } } });
    const s = states(hass, { ac: entityLink('climate.ac') });
    expect(s.devices['ac']).toEqual({ status: 'on', color: '#0f7c90', level: 1, text: 'cool · 24°' });
    expect(s.devices['ac']!.position).toBeUndefined();
  });

  it('mixes the lights that are on in a room, weighted by level', () => {
    const hass = makeHass({
      states: { 'light.a': on({ rgb_color: [255, 0, 0], brightness: 255 }), 'light.b': on({ rgb_color: [0, 0, 255], brightness: 1 }) },
    });
    const s = states(hass, { dl1: entityLink('light.a'), dl2: entityLink('light.b') });
    expect(s.rooms).toEqual({ r1: { color: '#bd0042', level: 1 } });
  });

  it('leaves a light outside every room out of the rooms', () => {
    const s = states(makeHass({ states: { 'light.a': on() } }), { out: entityLink('light.a') });
    expect(s.devices['out']!.status).toBe('on');
    expect(s.rooms).toEqual({});
  });

  it('leaves out rooms with none on, and counts no cover', () => {
    const hass = makeHass({ states: { 'light.a': { state: 'off' }, 'switch.s': { state: 'off' }, 'cover.c': { state: 'open' } } });
    const s = states(hass, { dl1: entityLink('light.a'), dl2: entityLink('switch.s'), cv: entityLink('cover.c') });
    expect(s.rooms).toEqual({});
  });

  it('lets a lamp on a relay glow warm white and light its room', () => {
    const s = states(makeHass({ states: { 'switch.relay': on() } }), { dl1: entityLink('switch.relay') });
    expect(s.devices['dl1']).toEqual({ status: 'on', color: '#ffb22e', level: 1 });
    expect(s.rooms).toEqual({ r1: { color: '#ffb22e', level: 1 } });
    // A fan on counts the same, and a light that is on wins over a relay that is on.
    const fan = states(makeHass({ states: { 'fan.f': on() } }), { dl2: entityLink('fan.f') });
    expect(fan.rooms).toEqual({ r1: { color: '#ffb22e', level: 1 } });
    const both = states(makeHass({ states: { 'switch.relay': on(), 'light.a': on({ rgb_color: [0, 0, 255] }) } }), { dl1: entityLink('switch.relay'), dl2: entityLink('light.a') });
    expect(both.rooms['r1']).toEqual({ color: '#805997', level: 1 });
  });

  it('prefers the lights of a device over its relay', () => {
    const hass = makeHass({
      states: { 'light.b': on({ rgb_color: [0, 0, 255] }), 'switch.r': on() },
      devices: { dev: {} },
      entities: { 'light.b': { device_id: 'dev' }, 'switch.r': { device_id: 'dev' } },
    });
    const s = states(hass, { dl1: { type: 'device', id: 'dev' } });
    expect(s.devices['dl1']).toEqual({ status: 'on', color: '#0000ff', level: 1 });
  });

  it('keeps a smart switch linked to a light out of the room glow', () => {
    const sl = deviceLevel([{ id: 'sw', categoryId: 'smart-switches', x: 250, y: 200 }]);
    const s = threeStates(model(sl), homeOf(sl, { sw: entityLink('light.a') }), makeHass({ states: { 'light.a': on() } }));
    expect(s.devices['sw']!.status).toBe('on');
    expect(s.rooms).toEqual({});
  });

  it('keys a room in pieces by its main room and mixes all its pieces', () => {
    const rooms = [room('main'), room('annex', [[600, 0], [800, 0], [800, 200], [600, 200]], { partOf: 'main' }), room('other', [[0, 500], [200, 500], [200, 700], [0, 700]])];
    const pl = deviceLevel(
      [
        { id: 'p1', categoryId: 'downlights', x: 100, y: 100 },
        { id: 'p2', categoryId: 'downlights', x: 700, y: 100 },
        { id: 'p3', categoryId: 'downlights', x: 100, y: 600 },
      ],
      { rooms },
    );
    const pm = model(pl);
    const hass = makeHass({
      states: { 'light.1': on({ rgb_color: [255, 0, 0] }), 'light.2': on({ rgb_color: [0, 0, 255] }), 'light.3': { state: 'off' } },
    });
    const s = threeStates(pm, homeOf(pl, { p1: entityLink('light.1'), p2: entityLink('light.2'), p3: entityLink('light.3') }), hass);
    expect(Object.keys(s.rooms)).toEqual(['main']);
    expect(s.rooms['main']).toEqual({ color: '#800080', level: 1 });
  });

  it('is pure: the same inputs give equal results and nothing is changed', () => {
    const hass = makeHass({
      states: { 'light.a': on({ rgb_color: [255, 0, 0] }), 'cover.c': { state: 'open', attributes: { current_position: 30 } } },
    });
    const home = homeOf(l, { dl1: entityLink('light.a'), cv: entityLink('cover.c') });
    const before = JSON.stringify([m, home, hass.states]);
    deepFreeze(m);
    deepFreeze(home);
    deepFreeze(hass);
    const first = threeStates(m, home, hass);
    const second = threeStates(m, home, hass);
    expect(second).toEqual(first);
    expect(first).not.toBe(second);
    expect(JSON.stringify([m, home, hass.states])).toBe(before);
  });

  it('gives an element the home no longer knows no more than unlinked', () => {
    const empty = { ...homeOf(l), package: null } as HomeResponse;
    const s = threeStates(m, empty, makeHass());
    expect(s.devices['dl1']).toEqual({ status: 'unlinked', color: '#111111', level: 0 });
  });

  it('works on the sample house', () => {
    const fl = fixtureLevel(fixture3d);
    const fm = model(fl);
    const hass = makeHass({ states: { 'light.living': on({ rgb_color: [255, 200, 100] }) } });
    const s = threeStates(fm, homeOf(fl, { dl4: entityLink('light.living'), dl6: entityLink('light.living') }), hass);
    expect(Object.keys(s.devices)).toHaveLength(fm.devices.length);
    expect(Object.keys(s.rooms)).toEqual(['room-living']);
  });
});

describe('buildThreeModel: device placement, edge cases', () => {
  it('finds the room of a marker exactly on a shared edge whatever the rounding', () => {
    const a = room('a', [[0, 0], [333.33333, 0], [333.33333, 400], [0, 400]]);
    const b = room('b', [[333.33333, 0], [600, 0], [600, 400], [333.33333, 400]]);
    const spec: Spec = { id: 'e', categoryId: 'downlights', x: 333.33333, y: 100 };
    expect(one(spec, { scale: 0.012, rooms: [a, b] }).roomId).toBe('a');
    expect(one(spec, { scale: 0.012, rooms: [b, a] }).roomId).toBe('b');
  });

  it.each([
    ['drawn left to right', { from: [0, 0], to: [500, 0], thickness: 0.2 }],
    ['drawn right to left', { from: [500, 0], to: [0, 0], thickness: 0.2 }],
  ] as [string, WallSpec][])('puts a marker on the centreline of a wall (%s) on the side of its room', (_n, wall) => {
    const d = one(switchAt(100, 0), { walls: [wall] });
    expect(d.roomId).toBe('r1');
    expect(d.at).toEqual([1, 1.2, 0.12]);
    expect(d.normal).toEqual([0, 1]);
    const bottom = one(switchAt(100, 400), { walls: [{ ...wall, from: [wall.from[0], 400], to: [wall.to[0], 400] }] });
    expect(bottom.normal).toEqual([0, -1]);
  });

  it('keeps today\'s side for a centreline marker that is in no room', () => {
    const d = one(switchAt(100, -200), { walls: [{ from: [0, -200], to: [500, -200], thickness: 0.2 }] });
    expect(d.roomId).toBeNull();
    expect(d.normal).toEqual([0, 1]);
  });

  it('keeps the drawn length of a curtain across two collinear walls', () => {
    const walls: WallSpec[] = [{ from: [0, 0], to: [300, 0], thickness: 0.2 }, { from: [300, 0], to: [600, 0], thickness: 0.2 }];
    const d = one({ id: 'c', categoryId: 'curtains-blinds', path: { kind: 'curtain', points: [[100, 20], [450, 20]] } }, { walls, rooms: [room('r1', [[0, 0], [600, 0], [600, 400], [0, 400]])] });
    expect(d.points).toEqual([[1, 0, 0.12], [4.5, 0, 0.12]]);
    expect(d.at).toEqual([2.75, 1.3, 0.12]);
  });

  it('hangs a curtain drawn just outside an exterior wall on the inside face, in the room', () => {
    const rooms = [room('main'), room('annex', [[600, 0], [800, 0], [800, 200], [600, 200]], { partOf: 'main' })];
    const walls: WallSpec[] = [{ from: [0, 0], to: [500, 0], thickness: 0.2 }, { from: [600, 0], to: [800, 0], thickness: 0.2 }];
    const d = one({ id: 'c', categoryId: 'curtains-blinds', path: { kind: 'curtain', points: [[100, -20], [300, -20]] } }, { rooms, walls });
    expect(d).toMatchObject({ roomId: 'main', normal: [0, 1] });
    expect(d.points).toEqual([[1, 0, 0.12], [3, 0, 0.12]]);
    const piece = one({ id: 'c', categoryId: 'curtains-blinds', path: { kind: 'curtain', points: [[620, -20], [780, -20]] } }, { rooms, walls });
    expect(piece.roomId).toBe('main');
    expect(piece.normal).toEqual([0, 1]);
  });

  it('leaves a curtain outside the house where it was drawn when no room is behind the wall', () => {
    const d = one({ id: 'c', categoryId: 'curtains-blinds', path: { kind: 'curtain', points: [[100, -20], [300, -20]] } }, { walls: [{ from: [0, -40], to: [500, -40], thickness: 0.2 }] });
    expect(d.roomId).toBeNull();
    expect(d.normal).toEqual([0, 1]);
  });

  it('hangs the curtain of the sample house inside', () => {
    const m = model(fixtureLevel(fixture3d));
    const cur1 = m.devices.find((d) => d.elementId === 'cur1')!;
    expect(cur1.roomId).toBe('room-kitchen');
    expect(cur1.normal).toEqual([0, 1]);
    expect(cur1.points![0]![2]).toBeGreaterThan(100 * 0.012);
  });

  const corner: WallSpec[] = [{ from: [0, 0], to: [500, 0], thickness: 0.2 }, { from: [0, 0], to: [0, 400], thickness: 0.2 }];
  it('mounts a marker near a corner on the first of two equally near walls', () => {
    const d = one(switchAt(20, 20), { walls: corner });
    expect(d.at).toEqual([0.2, 1.2, 0.12]);
    expect(d.normal).toEqual([0, 1]);
  });

  it('mounts a marker past the end of a wall at the end of it', () => {
    const d = one(switchAt(-30, 20), { walls: [wallTop] });
    expect(d.at).toEqual([0, 1.2, 0.12]);
    expect(d.normal).toEqual([0, 1]);
    expect(one(switchAt(-60, 20), { walls: [wallTop] }).normal).toBeUndefined();
  });

  it('ignores a wall of no length', () => {
    const d = one(switchAt(110, 100), { walls: [{ from: [100, 100], to: [100, 100], thickness: 0.2 }] });
    expect(d.at).toEqual([1.1, 1.2, 1]);
    expect(d.normal).toBeUndefined();
  });

  it.each<[string, unknown, number[]]>([
    ['null', null, [1, 1.2, 0.12]],
    ['a text height', { height: '2' }, [1, 1.2, 0.12]],
    ['NaN', { height: NaN }, [1, 1.2, 0.12]],
    ['Infinity', { height: Infinity }, [1, 1.2, 0.12]],
    ['a negative height', { height: -1 }, [1, 1.2, 0.12]],
    ['a wall of 3 points', { wall: [[0, 0], [1, 1], [2, 2]] }, [1, 1.2, 0.12]],
    ['a wall of no length', { wall: [[300, 300], [300, 300]] }, [1, 1.2, 0.12]],
    ['a wall of NaN', { wall: [[0, NaN], [5, 5]] }, [1, 1.2, 0.12]],
    ['an empty entry', {}, [1, 1.2, 0.12]],
    ['text', 'x', [1, 1.2, 0.12]],
  ])('does not throw on malformed mounts: %s', (_n, mount, at) => {
    const d = one(switchAt(100, 20), { walls: [wallTop], mounts: { sw: mount } as never });
    expect(d.at).toEqual(at);
    expect(d.normal).toEqual([0, 1]);
  });
});
