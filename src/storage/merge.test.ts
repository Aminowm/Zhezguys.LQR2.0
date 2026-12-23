import { describe, expect, it } from "vitest";
import { defaultWorkspace, newProgram } from "../state/workspace";
import { mergeWorkspace } from "./merge";
import type { PlanItem, Workspace } from "./types";

const copy = (w: Workspace) => JSON.parse(JSON.stringify(w)) as Workspace;
const line = (id: string): PlanItem => ({ id, kind: "arrow", programId: null, color: "#000", width: 2, points: [[0, 0], [100, 100]] });

describe("mergeWorkspace", () => {
  const base = defaultWorkspace();
  base.plan.items = [line("old1"), line("old2")];

  it("keeps edits of two teammates to different things", () => {
    const mine = copy(base);
    const theirs = copy(base);
    mine.programs[0].code = "straight(500, **NORMAL)\n";
    mine.plan.items.push(line("mine"));
    theirs.programs[1].code = "turn(90)\n";
    theirs.programs[0].notes = "check the arm";
    theirs.plan.items.push(line("theirs"));
    theirs.files.pid += "\n# note\n";
    const m = mergeWorkspace(base, mine, theirs);
    expect(m.programs[0].code).toBe("straight(500, **NORMAL)\n");
    expect(m.programs[0].notes).toBe("check the arm");
    expect(m.programs[1].code).toBe("turn(90)\n");
    expect(m.plan.items.map((i) => i.id).sort()).toEqual(["mine", "old1", "old2", "theirs"]);
    expect(m.files.pid).toContain("# note");
  });

  it("applies deletions, but never deletes something the other side just edited", () => {
    const mine = copy(base);
    const theirs = copy(base);
    mine.plan.items = mine.plan.items.filter((i) => i.id !== "old1");
    mine.programs = [mine.programs[0]];
    theirs.programs[1].code = "turn(45)\n";
    const m = mergeWorkspace(base, mine, theirs);
    expect(m.plan.items.map((i) => i.id)).toEqual(["old2"]);
    expect(m.programs).toHaveLength(2);
  });

  it("takes the robot of whoever changed it, with matching model lines in config.py", () => {
    const mine = copy(base);
    const theirs = copy(base);
    theirs.robot.massG = 1500;
    mine.programs.push(newProgram(2));
    const m = mergeWorkspace(base, mine, theirs);
    expect(m.robot.massG).toBe(1500);
    expect(m.programs).toHaveLength(3);
    expect(m.files.config).not.toBe(base.files.config);
  });

  it("changes nothing when only one side worked", () => {
    const mine = copy(base);
    mine.plan.showGrid = true;
    expect(mergeWorkspace(base, mine, copy(base)).plan).toEqual(mine.plan);
    expect(mergeWorkspace(base, copy(base), mine).plan).toEqual(mine.plan);
  });
});
