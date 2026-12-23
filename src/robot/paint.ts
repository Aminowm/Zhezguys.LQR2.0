import { findPins, Placed, placedParts } from "./pose";
import { partZ, RobotBuild } from "./build";
import { partColor } from "./colors";

export const WHITE = "#eceae4";
export const PIN_BLACK = "#1b1d20";
export const PIN_BLUE = "#1e5aa8";
const FIXED: Record<string, string> = { caster: "#a0a5a9", skid: "#6c6e68" };

/** Every real part of the robot with its place and final colour, plus the pins that hold it together. */
export function paintedRobot(b: RobotBuild) {
  const own = new Map(b.parts.map((p) => [p.id, p]));
  const parts: (Placed & { color: string })[] = placedParts(b, (p) => partZ(p, b)).map((p) => {
    const part = own.get(p.id);
    return { ...p, color: part ? (["beam", "brick", "openFrame"].includes(part.kind) ? partColor(part) : WHITE) : FIXED[p.geo] ?? WHITE };
  });
  return { parts, ...findPins(parts) };
}
