import { MeshStandardMaterial } from "three";

/** LDraw colour codes that keep their own colour inside a part. */
const FIXED: Record<number, { color: string; rubber?: boolean; metal?: boolean; glass?: boolean }> = {
  0: { color: "#1b1d20" },
  14: { color: "#f4c20d" },
  15: { color: "#eceae4" },
  47: { color: "#dfe9ee", glass: true },
  71: { color: "#a0a5a9" },
  72: { color: "#6c6e68" },
  256: { color: "#1b1c1e", rubber: true },
  322: { color: "#3fb1cc" },
  334: { color: "#c79a3e", metal: true },
  494: { color: "#c9ccd0", metal: true },
  511: { color: "#e6e4de", rubber: true },
  10322: { color: "#3fb1cc", rubber: true },
};

const cache = new Map<string, MeshStandardMaterial>();
/** ABS plastic, rubber or metal contact; one shared material per colour. */
export function material(code: number, own: string) {
  const f = code === 16 ? { color: own } : FIXED[code] ?? { color: own };
  const kind = "metal" in f && f.metal ? "metal" : "rubber" in f && f.rubber ? "rubber" : "glass" in f && f.glass ? "glass" : "abs";
  const key = kind + f.color.toLowerCase();
  let m = cache.get(key);
  if (!m) {
    m = new MeshStandardMaterial({
      color: f.color === "#F4F4F4" ? "#eceae4" : f.color,
      vertexColors: true,
      roughness: { abs: 0.3, rubber: 0.78, metal: 0.25, glass: 0.08 }[kind],
      metalness: kind === "metal" ? 1 : 0,
    });
    cache.set(key, m);
  }
  return m;
}
