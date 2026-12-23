// The numbers behind the start page's story: camera places, how the robot comes apart, the runs.
import { massOfPart, buildStats, defaultBuild, wheelMassOf } from "../robot/build";
import { partMass } from "../robot/catalog";
import { paintedRobot } from "../robot/paint";
import type { V3 } from "../robot/pose";
import { START_LEFT, TABLE_H, TABLE_W } from "../field/bioglow";
import story from "./story.gen.json";
import type { Method } from "./story";
import type { Timeline } from "./timeline";

export { story };
export const build = defaultBuild();
export const HERO = 0, PARTS = 1, TURN = 2, ROUTE = 3, WHY = 4, JOIN = 5;

export const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
export const ease = (v: number) => { const x = clamp(v); return x * x * (3 - 2 * x); };
const mix = (a: number, b: number, k: number) => a + (b - a) * k;

/** Value of a list sampled every `step` ms, at any time. */
export function sample(v: number[], step: number, ms: number) {
  const i = clamp(ms / step, 0, v.length - 1);
  const a = Math.floor(i);
  return mix(v[a], v[Math.min(v.length - 1, a + 1)], i - a);
}

// ───── the 90° turn ─────
export const TURN_MS = Math.max(...Object.values(story.turn.endMs)) + 60;
/** Scroll covers the turn, then the result stays for a moment. */
export const turnTime = (pin: number) => clamp((pin - 0.06) / 0.7) * TURN_MS;
export const headingAt = (m: Method, ms: number) => sample(story.turn.h[m], story.turn.step, ms);

// ───── the route on the field ─────
export const ROUTE_MS = (story.route.x.length - 1) * story.route.step;
export const routeTime = (pin: number) => clamp((pin - 0.04) / 0.88) * ROUTE_MS;
export function poseAt(ms: number) {
  const { x, y, h, step } = story.route;
  return { x: sample(x, step, ms), y: sample(y, step, ms), h: sample(h, step, ms) };
}
/** Place of the field relative to the robot, which always stays in the middle of the scene. */
export const fieldAt = (p: { x: number; y: number }): V3 => [TABLE_W / 2 - p.x, 0, TABLE_H / 2 - p.y];
export const FIELD_START = fieldAt(START_LEFT);

// ───── taking the robot apart ─────
const { parts } = paintedRobot(build);
const stats = buildStats(build);
const own = new Map(build.parts.map((p) => [p.id, p]));
const massOf = (id: string) => {
  const p = own.get(id);
  return p ? massOfPart(p, build) : id.startsWith("wheel") ? wheelMassOf(build) : partMass(id.startsWith("drive") ? "motorM" : "caster");
};
/** from the top down, the order in which hands would take it apart */
const order = [...parts].sort((a, b) => b.pos[1] - a.pos[1]);
const rank = new Map(order.map((p, i) => [p.id, i]));
const far = new Map<string, V3>(parts.map((p) => {
  const [x, , z] = p.pos;
  const up = 1 - rank.get(p.id)! / (order.length - 1);
  const wheel = p.id.startsWith("wheel");
  return [p.id, [x * (wheel ? 1.5 : 0.95), up * 210 - 10 + (wheel ? 40 : 0), z * 0.85]];
}));
const SPREAD = 6;
/** 0 = in place, 1 = fully pulled out, for a part when the whole robot is `a` apart */
export const apart = (id: string, a: number) => ease((a * (order.length + SPREAD) - (rank.get(id) ?? 0)) / SPREAD);
export function shiftAt(id: string, a: number): V3 {
  const f = far.get(id);
  if (!f || a <= 0) return [0, 0, 0];
  const k = apart(id, a);
  return [f[0] * k, f[1] * k, f[2] * k];
}
export const TOTAL_G = stats.computedMassG;
export const PART_COUNT = stats.partCount;
/** grams of everything taken off so far; the counted pins come last */
export function weighed(a: number) {
  if (a >= 0.999) return TOTAL_G;
  return Math.round(order.reduce((s, p) => s + (apart(p.id, a) > 0.5 ? massOf(p.id) : 0), 0));
}
/** parts that carry a label in the exploded view */
export const LABELS = ["hub1", "chassis", "mE", "drive0", "wheel0", "armL", "col1", "caster"].map((id) => ({
  id,
  catalogId: own.get(id)?.catalogId ?? (id.startsWith("wheel") ? "wheel88" : id.startsWith("drive") ? "motorM" : "caster"),
  g: massOf(id),
  pos: parts.find((p) => p.id === id)!.pos,
}));

// ───── camera ─────
export interface Shot {
  /** degrees around the robot (0 = from behind, 180 = from the front) and above it */
  az: number;
  el: number;
  dist: number;
  target: V3;
  /** moves the picture inside the window, in parts of its width and height */
  ox: number;
  oy: number;
}
/** distance at which `width` mm fill `part` of the window's width */
const wideShot = (width: number, part: number, t: Timeline) => width / part / (2 * Math.tan((FOV * Math.PI) / 360) * (t.vw / t.vh));
export const FOV = 28;

function shot(i: number, t: Timeline, wide: boolean): Shot {
  const pin = t.pin[i] ?? 0;
  switch (i) {
    case HERO: return { az: 146 + t.mx * 7, el: 27, dist: wide ? 700 : 1130, target: [0, 52, 0], ox: wide ? 0.22 : 0, oy: wide ? -0.015 : 0.19 };
    case PARTS: return { az: mix(168, 222, pin), el: mix(20, 13, ease(pin)), dist: mix(wide ? 820 : 1300, wide ? 1010 : Math.max(1700, wideShot(400, 0.94, t)), ease(pin * 1.4)), target: [0, mix(60, 165, ease(pin * 1.4)), 0], ox: wide ? 0.17 : 0, oy: wide ? 0 : -0.19 };
    case TURN: return { az: 360, el: 89.9, dist: wide ? 1080 : wideShot(430, 0.74, t), target: [0, 0, 0], ox: wide ? -0.2 : 0, oy: wide ? 0.02 : -0.27 };
    case ROUTE: {
      const robot = poseAt(routeTime(pin));
      if (wide) {
        const p = fieldAt(robot);
        return { az: 360, el: 64, dist: wideShot(TABLE_W + 80, 0.585, t), target: [p[0], 0, p[2]], ox: 0.142, oy: 0.02 };
      }
      // a phone shows half of the table and follows the robot along it
      const view = 1300;
      const x = clamp(robot.x, view / 2 - 40, TABLE_W - view / 2 + 40);
      return { az: 360, el: 74, dist: wideShot(view, 1, t), target: [x - robot.x, 0, TABLE_H / 2 - robot.y], ox: 0, oy: -0.23 };
    }
    default: return { az: 502, el: 16, dist: wide ? 690 : 1250, target: [0, 56, 0], ox: wide ? 0.18 : 0, oy: wide ? 0.02 : 0.1 };
  }
}

/** The camera for the current scroll position; neighbours blend while one section replaces another. */
export function shotAt(t: Timeline): Shot {
  const wide = t.vw > 860 && t.vw > t.vh * 0.95;
  let s = shot(HERO, t, wide);
  for (let i = 1; i <= ROUTE; i++) {
    const k = ease(t.enter[i] ?? 0);
    if (k <= 0) break;
    const n = shot(i, t, wide);
    s = {
      az: mix(s.az, n.az, k), el: mix(s.el, n.el, k), dist: mix(s.dist, n.dist, k), ox: mix(s.ox, n.ox, k), oy: mix(s.oy, n.oy, k),
      target: s.target.map((v, j) => mix(v, n.target[j], k)) as V3,
    };
  }
  // the explanation section has no robot: it leaves with the section above and arrives with the one below
  const gone = t.rawEnter[WHY] ?? 0;
  const back = t.rawEnter[JOIN] ?? 0;
  if (back > 0) {
    const j = shot(JOIN, t, wide);
    return { ...j, oy: j.oy + (1 - back) };
  }
  return { ...s, oy: s.oy - gone };
}
