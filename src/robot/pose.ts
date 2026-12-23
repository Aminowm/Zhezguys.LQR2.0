// Where every real LEGO part sits in 3D and which parts are joined.
// Works in three.js axes and millimetres: x = robot right, y = up, z = robot back.
import { BENT_BEAMS } from "./bentBeams";
import { CATALOG_BY_ID } from "./catalog";
import type { Part, RobotBuild } from "./build";
import { PART_GEO } from "./parts.gen";

export type V3 = [number, number, number];
/** row-major 3×3 rotation */
export type M3 = [number, number, number, number, number, number, number, number, number];

const mul = (a: M3, b: M3) => Array.from({ length: 9 }, (_, i) => a[i - (i % 3)] * b[i % 3] + a[i - (i % 3) + 1] * b[(i % 3) + 3] + a[i - (i % 3) + 2] * b[(i % 3) + 6]) as M3;
export const apply = (m: M3, v: ArrayLike<number>): V3 => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
const quarter = (axis: "x" | "y" | "z", n = 0): M3 => {
  const [c, s] = [[1, 0], [0, 1], [-1, 0], [0, -1]][((n % 4) + 4) % 4];
  return axis === "x" ? [1, 0, 0, 0, c, -s, 0, s, c] : axis === "y" ? [c, 0, s, 0, 1, 0, -s, 0, c] : [c, -s, 0, s, c, 0, 0, 0, 1];
};

/** Quarter turns: `quarterTurns` clockwise from above, after `tip` (nose up) and `roll` (over its side). */
export function turnsOf(p: Pick<Part, "quarterTurns" | "len" | "wid">) {
  // older saves recorded a turn only by swapping the two dimensions
  return p.quarterTurns ?? (p.wid > p.len ? 1 : 0);
}
export function rotationOf(p: Pick<Part, "quarterTurns" | "tip" | "roll" | "len" | "wid">): M3 {
  return mul(quarter("y", -turnsOf(p)), mul(quarter("x", p.tip), quarter("z", p.roll)));
}

/** Real geometry id of a part, if there is a 3D model for it. */
export const geoOf = (p: Pick<Part, "catalogId">) => (p.catalogId && p.catalogId in PART_GEO ? p.catalogId : undefined);

/** Outer size of a part as it stands on the robot. */
export function boxOf(p: Part): { len: number; wid: number; h: number } {
  const id = geoOf(p);
  if (!id) return { len: p.len, wid: p.wid, h: p.h ?? 8 };
  const s = apply(rotationOf(p).map(Math.abs) as M3, PART_GEO[id].size);
  return { wid: s[0], h: s[1], len: s[2] };
}

/** One quarter turn about the vertical, sideways or lengthways axis, keeping the saved size in step. */
export function turnPart(p: Part, axis: "yaw" | "tip" | "roll" = "yaw"): Partial<Part> {
  if (!geoOf(p)) return { len: p.wid, wid: p.len };
  const next: Part = { ...p, quarterTurns: turnsOf(p) };
  if (axis === "yaw") next.quarterTurns = (next.quarterTurns! + 1) % 4;
  else next[axis] = ((p[axis] ?? 0) + 1) % 4;
  return { quarterTurns: next.quarterTurns, tip: next.tip, roll: next.roll, ...boxOf(next) };
}

/** A real part placed in space. */
export interface Placed {
  id: string;
  geo: string;
  pos: V3;
  rot: M3;
  color?: string;
  /** uniform scale, only for wheels of an unusual diameter */
  scale?: V3;
}

/** SPIKE wheels bolt straight onto the motor disc: the motor's middle sits this far inside the wheel's middle. */
export const MOTOR_INSET = 20;
/** the motor shaft is this far from the middle of its body */
export const SHAFT_OFFSET = 24;

export function drivePoses(b: RobotBuild) {
  const r = b.wheelDiameterMm / 2;
  const half = b.axleTrackMm / 2;
  const back = b.driveDir === "front" ? -1 : 1;
  return ([-1, 1] as const).map((side) => ({
    side,
    wheel: { pos: [side * half, r, 0] as V3 },
    motor: {
      pos: [side * Math.max(16, half - MOTOR_INSET), r, back * SHAFT_OFFSET] as V3,
      rot: mul(back === 1 ? quarter("y", 0) : quarter("x", 2), quarter("z", back === 1 ? -side : side)),
    },
  }));
}

export function placedParts(b: RobotBuild, partZ: (p: Part) => number): Placed[] {
  const out: Placed[] = [];
  const wheel = b.wheelDiameterMm <= 65 ? "wheel56" : "wheel88";
  const real = PART_GEO[wheel].size[1];
  const k = Math.abs(real - b.wheelDiameterMm) < 1 ? 1 : b.wheelDiameterMm / real;
  drivePoses(b).forEach((d, i) => {
    out.push({ id: `wheel${i}`, geo: wheel, pos: d.wheel.pos, rot: quarter("y", i === 0 ? 2 : 0), scale: k === 1 ? undefined : [1, k, k] });
    out.push({ id: `drive${i}`, geo: b.driveMotor === "large" ? "motorL" : "motorM", pos: d.motor.pos, rot: d.motor.rot });
  });
  out.push(b.caster === "ball"
    ? { id: "caster", geo: "caster", pos: [0, 20, -b.casterX], rot: quarter("y") }
    : { id: "caster", geo: "skid", pos: [0, 12, -b.casterX], rot: quarter("y") });
  for (const p of b.parts) {
    const geo = geoOf(p);
    if (geo) out.push({ id: p.id, geo, pos: [p.y, partZ(p) + boxOf(p).h / 2, -p.x], rot: rotationOf(p), color: p.color });
  }
  return out;
}

export interface Pin { geo: "pin2" | "pin3"; pos: V3; dir: V3; joins: [string, string] }

/**
 * Pins the builder adds by itself: wherever pin holes of two different parts meet face to face.
 * Two pins per pair of parts are enough to hold them, as on a real robot.
 */
export function findPins(parts: Placed[]): { pins: Pin[]; loose: string[] } {
  type Mouth = { part: number; pos: V3; dir: V3 };
  const cells = new Map<string, Mouth[]>();
  const cell = (v: V3, dx = 0, dy = 0, dz = 0) => `${Math.round(v[0] / 2) + dx},${Math.round(v[1] / 2) + dy},${Math.round(v[2] / 2) + dz}`;
  const pairs = new Map<string, { a: Mouth; b: Mouth }[]>();
  parts.forEach((p, i) => {
    for (const h of PART_GEO[p.geo].holes) {
      const local = p.scale ? [h[0] * p.scale[0], h[1] * p.scale[1], h[2] * p.scale[2]] : h;
      const q = apply(p.rot, local);
      const m: Mouth = { part: i, pos: [q[0] + p.pos[0], q[1] + p.pos[1], q[2] + p.pos[2]], dir: apply(p.rot, h.slice(3)) };
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++)
        for (const o of cells.get(cell(m.pos, dx, dy, dz)) ?? []) {
          if (o.part === i) continue;
          const gap = Math.hypot(o.pos[0] - m.pos[0], o.pos[1] - m.pos[1], o.pos[2] - m.pos[2]);
          const facing = o.dir[0] * m.dir[0] + o.dir[1] * m.dir[1] + o.dir[2] * m.dir[2];
          if (gap < 0.7 && facing < -0.99) {
            const key = `${o.part}-${i}`;
            if (!pairs.has(key)) pairs.set(key, []);
            pairs.get(key)!.push({ a: o, b: m });
          }
        }
      const key = cell(m.pos);
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key)!.push(m);
    }
  });

  const pins: Pin[] = [];
  const root = parts.map((_, i) => i);
  const find = (i: number): number => (root[i] === i ? i : (root[i] = find(root[i])));
  for (const list of pairs.values()) {
    root[find(list[0].a.part)] = find(list[0].b.part);
    // the two joints furthest apart hold best
    let best: [number, number] = [0, 0], far = -1;
    for (let i = 0; i < list.length; i++) for (let j = i; j < list.length; j++) {
      const p = list[i].a.pos, q = list[j].a.pos;
      const d = Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
      if (d > far) [far, best] = [d, [i, j]];
    }
    for (const k of new Set(best)) {
      const { a, b } = list[k];
      pins.push({ geo: "pin2", pos: a.pos, dir: a.dir, joins: [parts[a.part].id, parts[b.part].id] });
    }
  }
  // two short pins meeting inside one 8 mm hole become one long pin
  for (let i = 0; i < pins.length; i++) for (let j = pins.length - 1; j > i; j--) {
    const p = pins[i], q = pins[j];
    const d: V3 = [q.pos[0] - p.pos[0], q.pos[1] - p.pos[1], q.pos[2] - p.pos[2]];
    const along = d[0] * p.dir[0] + d[1] * p.dir[1] + d[2] * p.dir[2];
    const gap = Math.hypot(...d);
    if (gap > 0.7 && gap < 8.7 && Math.abs(Math.abs(along) - gap) < 0.3) {
      p.geo = "pin3";
      p.pos = [p.pos[0] + d[0] / 2, p.pos[1] + d[1] / 2, p.pos[2] + d[2] / 2];
      pins.splice(j, 1);
    }
  }
  const main = parts.findIndex((p) => p.id === "drive0");
  const size = new Map<number, number>();
  parts.forEach((_, i) => size.set(find(i), (size.get(find(i)) ?? 0) + 1));
  const biggest = [...size].sort((a, b) => b[1] - a[1])[0]?.[0] ?? main;
  return { pins, loose: parts.filter((_, i) => find(i) !== biggest).map((p) => p.id) };
}

/** Same outline as the drawn glyph, for parts that have one. */
export const isBent = (id?: string) => !!id && id in BENT_BEAMS;
export const hasModel = (id: string) => id in PART_GEO && !!CATALOG_BY_ID[id];
