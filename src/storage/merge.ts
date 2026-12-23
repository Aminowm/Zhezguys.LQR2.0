// Two teammates can work at the same time. The whole workspace is one record, so before
// saving over somebody else's version we merge: what I changed since the last sync wins,
// everything else comes from the teammate.
import type { PlanItem, Program, Workspace } from "./types";
import { applyModel } from "../code/params";

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

/** Field by field: mine if I changed it, otherwise theirs. */
function fields<T extends object>(base: T | undefined, mine: T, theirs: T): T {
  const out = { ...theirs } as Record<string, unknown>;
  const b = (base ?? {}) as Record<string, unknown>;
  const m = mine as Record<string, unknown>;
  for (const k of new Set([...Object.keys(m), ...Object.keys(b)])) {
    if (same(m[k], b[k])) continue;
    if (m[k] === undefined) delete out[k];
    else out[k] = m[k];
  }
  return out as T;
}

/** Lists of things with an id: keeps additions and deletions of both sides. */
function byId<T extends { id: string }>(base: T[], mine: T[], theirs: T[], merge: (b: T | undefined, m: T, t: T) => T): T[] {
  const B = new Map(base.map((x) => [x.id, x]));
  const M = new Map(mine.map((x) => [x.id, x]));
  const T_ = new Map(theirs.map((x) => [x.id, x]));
  const out: T[] = [];
  for (const t of theirs) {
    const m = M.get(t.id);
    const b = B.get(t.id);
    if (m) out.push(merge(b, m, t));
    else if (!b || !same(b, t)) out.push(t); // new for me, or edited by them after I deleted it
  }
  for (const m of mine) {
    if (T_.has(m.id)) continue;
    const b = B.get(m.id);
    if (!b || !same(b, m)) out.push(m); // added by me, or edited by me after they deleted it
  }
  return out;
}

/** Moves an older or newer copy of a list onto a list that a teammate has changed. */
export const rebaseList = <T extends { id: string }>(base: T[], mine: T[], theirs: T[]) => byId(base, mine, theirs, fields);

export function mergeWorkspace(base: Workspace, mine: Workspace, theirs: Workspace): Workspace {
  // the robot is one unit: half of my robot and half of yours would be neither
  const robot = same(base.robot, mine.robot) ? theirs.robot : mine.robot;
  const files = fields(base.files, mine.files, theirs.files);
  const programs = byId<Program>(base.programs, mine.programs, theirs.programs, fields);
  const { items: bi, missionOverrides: bo, ...bp } = base.plan;
  const { items: mi, missionOverrides: mo, ...mp } = mine.plan;
  const { items: ti, missionOverrides: to, ...tp } = theirs.plan;
  return {
    ...theirs,
    robot,
    files: { ...files, config: applyModel(files.config, robot) },
    programs: programs.length ? programs : mine.programs,
    plan: {
      ...fields(bp, mp, tp),
      items: byId<PlanItem>(bi, mi, ti, fields),
      missionOverrides: fields(bo, mo, to),
    },
    tune: same(base.tune, mine.tune) ? theirs.tune : mine.tune,
    updatedAt: mine.updatedAt > theirs.updatedAt ? mine.updatedAt : theirs.updatedAt,
  };
}
