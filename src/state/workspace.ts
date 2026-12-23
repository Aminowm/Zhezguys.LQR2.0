import { DEFAULT_FILES, DEFAULT_PROGRAM, emptyProgram, FILE_ORDER, MAX_PROGRAMS } from "../code/defaults";
import { LEGACY_FILES, LEGACY_PROGRAM, LEGACY_PROGRAM_V0 } from "../code/legacy";
import { applyModel } from "../code/params";
import { DEFAULT_PROFILE, RobotProfile } from "../sim/robot";
import type { Program, Workspace } from "../storage/types";
import { START_LEFT, START_RIGHT } from "../field/bioglow";
import { applyBuild, defaultBuild } from "../robot/build";

export const PROGRAM_COLORS = ["#2f6db5", "#d97706", "#be185d", "#0f8a7a", "#6d4fc2", "#5f7f1f", "#c2410c", "#0e7490", "#475569"];
export const DRAW_COLORS = ["#16233b", "#2f6db5", "#d97706", "#be185d", "#0f8a7a", "#6d4fc2", "#c2410c", "#ffffff"];

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

export function newProgram(index: number, name?: string): Program {
  const leftSide = index % 2 === 0;
  return {
    id: uid(),
    name: name ?? `Program ${index + 1}`,
    color: PROGRAM_COLORS[index % PROGRAM_COLORS.length],
    code: index === 0 ? DEFAULT_PROGRAM : emptyProgram(index + 1),
    start: leftSide ? { ...START_LEFT } : { ...START_RIGHT },
    visible: true,
    missions: [],
    notes: "",
  };
}

export const canAddProgram = (ws: Workspace) => ws.programs.length < MAX_PROGRAMS;

export function defaultRobot(): RobotProfile {
  return applyBuild({ ...DEFAULT_PROFILE, name: "My robot" }, { ...defaultBuild(), measuredMassG: DEFAULT_PROFILE.massG });
}

/** The robot shown on the start page and given to a new team: its weight is the sum of its parts. */
export function starterRobot(): RobotProfile {
  return applyBuild({ ...DEFAULT_PROFILE, name: "My robot" }, defaultBuild());
}

export function defaultWorkspace(robot: RobotProfile = defaultRobot()): Workspace {
  return {
    version: 1,
    robot,
    files: { ...DEFAULT_FILES, config: applyModel(DEFAULT_FILES.config, robot) },
    programs: [newProgram(0), newProgram(1)],
    plan: { cardMode: "full", showGrid: false, items: [], missionOverrides: {} },
    updatedAt: new Date().toISOString(),
  };
}

// The old starter robot was drawn from blocks that did not touch each other. A team that
// never changed it gets the new buildable starter robot (same wheels, track and weight).
const OLD_DEFAULT = "frameL16,-40|b116,-76|b216,76|b372,0|hub1-4,0|mA84,-44|mE84,44|col1104,0|arm1132,0";
function upgradeRobot(r: RobotProfile): RobotProfile {
  const b = r.build;
  if (!b || b.massOverride || b.parts.map((p) => `${p.id}${p.x},${p.y}`).join("|") !== OLD_DEFAULT) return r;
  if (b.parts[8].mass !== 70 || b.wheelDiameterMm !== 88 || b.axleTrackMm !== 112 || b.driveMotor !== "medium") return r;
  return applyBuild(r, { ...defaultBuild(), measuredMassG: b.measuredMassG, bulk: b.bulk });
}

/** Fill in anything missing from older saves; upgrade untouched old starter code. */
export function upgradeWorkspace(ws: Partial<Workspace> | null | undefined): Workspace {
  if (!ws || ws.version !== 1) return defaultWorkspace();
  const robot = ws.robot ? upgradeRobot({ ...DEFAULT_PROFILE, ...ws.robot }) : undefined;
  const d = defaultWorkspace(robot);
  const files = { ...d.files, ...(ws.files ?? {}) };
  // Files the team never changed are replaced by the new library.
  const untouched = FILE_ORDER.every((id) => !ws.files?.[id] || ws.files[id] === LEGACY_FILES[id]);
  if (untouched) for (const id of FILE_ORDER) files[id] = d.files[id];
  const programs = (ws.programs && ws.programs.length ? ws.programs : d.programs).slice(0, MAX_PROGRAMS).map((p, i) => {
    const merged = { ...newProgram(i), ...p };
    if (untouched && (p.code === LEGACY_PROGRAM || p.code === LEGACY_PROGRAM_V0 || /^# Program \d+\nGyro_reset\(0\)\n$/.test(p.code ?? "")))
      merged.code = i === 0 ? DEFAULT_PROGRAM : emptyProgram(i + 1);
    return merged;
  });
  if (robot && robot.build !== ws.robot!.build) files.config = applyModel(files.config, robot);
  return {
    ...d,
    ...ws,
    robot: robot ?? { ...DEFAULT_PROFILE },
    files,
    programs,
    plan: { ...d.plan, ...(ws.plan ?? {}) },
  } as Workspace;
}
