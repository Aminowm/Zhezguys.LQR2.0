// What the start page shows is a real run of the simulator, prepared in advance so the page
// opens instantly. `UPDATE_STORY=1 npx vitest run src/landing` makes it again; the normal
// test run checks that it still matches the simulator.
import { buildProgram, DEFAULT_FILES } from "../code/defaults";
import { START_LEFT } from "../field/bioglow";
import type { RunJob, RunOutput } from "../sim/runner";
import { applyModel } from "../code/params";
import { starterRobot } from "../state/workspace";

export type Method = "lqr" | "pid" | "gyro";
export const METHODS: Method[] = ["lqr", "pid", "gyro"];
/** the same six turns as on the Compare page */
export const TURNS = [90, -90, 45, -45, 180, 30];

export const ROUTE = [
  "straight(560, **NORMAL)",
  "turn(-60)",
  "straight(420, **NORMAL)",
  "turn(60)",
  "straight(640, **NORMAL)",
  "turn(90)",
  "straight(330, **NORMAL)",
];

export interface Story {
  /** a 90° turn, one heading (deg) every `step` ms, per method */
  turn: { step: number; h: Record<Method, number[]>; endMs: Record<Method, number> };
  /** mean error after the robot stopped, over TURNS */
  meanError: Record<Method, number>;
  /** the route on the field, one point every `step` ms */
  route: { step: number; x: number[]; y: number[]; h: number[]; /** when each line of ROUTE starts */ lines: number[] };
}

const STEP = 20;
const r = (v: number, d: number) => +v.toFixed(d) + 0; // no "−0"

export function makeStory(run: (job: RunJob) => RunOutput): Story {
  const profile = starterRobot();
  // like every team's code: config.py holds the model of this very robot
  const files = { ...DEFAULT_FILES, config: applyModel(DEFAULT_FILES.config, profile) };
  const middle = { x: 1181, y: 571, headingDeg: 0 };
  const turn = (m: Method, a: number, seed: number) => {
    const out = run({ code: buildProgram(files, `CONTROLLER = "${m.toUpperCase()}"\nturn(${a})\n`).code, profile, start: middle, maxTimeMs: 20000, walls: false, seed });
    if (out.runError) throw new Error(out.runError.msg);
    return out;
  };
  const story: Story = {
    turn: { step: STEP, h: {} as Record<Method, number[]>, endMs: {} as Record<Method, number> },
    meanError: {} as Record<Method, number>,
    route: { step: STEP * 2, x: [], y: [], h: [], lines: [] },
  };
  for (const m of METHODS) {
    const outs = TURNS.map((a, i) => turn(m, a, 101 + i));
    const err = outs.map(({ frames: f }, i) => Math.abs(f.h[f.h.length - 1] - f.h[0] - TURNS[i]));
    story.meanError[m] = r(err.reduce((s, x) => s + x, 0) / err.length, 2);
    const f = outs[0].frames;
    const every = STEP / (f.t[1] - f.t[0]);
    story.turn.h[m] = f.h.filter((_, i) => i % every === 0).concat(f.h[f.h.length - 1]).map((h) => r(h - f.h[0], 2));
    story.turn.endMs[m] = Math.round(outs[0].programEndMs);
  }
  const body = ROUTE.map((l) => `print("line")\n${l}`).join("\n");
  const out = run({ code: buildProgram(files, body).code, profile, start: START_LEFT, maxTimeMs: 60000, walls: true, seed: 5 });
  if (out.runError) throw new Error(out.runError.msg);
  const f = out.frames;
  const every = story.route.step / (f.t[1] - f.t[0]);
  const keep = (v: number[], d: number) => v.filter((_, i) => i % every === 0).map((x) => r(x, d));
  story.route = { ...story.route, x: keep(f.x, 1), y: keep(f.y, 1), h: keep(f.h, 2), lines: out.events.filter((e) => e.kind === "print").map((e) => Math.round(e.t)) };
  return story;
}
