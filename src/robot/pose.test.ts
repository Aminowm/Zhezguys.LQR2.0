import { describe, expect, it } from "vitest";
import { partZ, TEMPLATES } from "./build";
import { PART_GEO } from "./parts.gen";
import { apply, findPins, M3, Placed, placedParts, turnPart } from "./pose";

const box = (p: Placed) => {
  const s = apply(p.rot.map(Math.abs) as M3, PART_GEO[p.geo].size);
  return [0, 1, 2].map((k) => [p.pos[k] - s[k] / 2, p.pos[k] + s[k] / 2]);
};

describe("robot templates can really be built", () => {
  it.each(TEMPLATES.map((t) => [t.id, t.build()] as const))("%s: every part is pinned to the robot", (_id, b) => {
    const parts = placedParts(b, (p) => partZ(p, b));
    const { pins, loose } = findPins(parts);
    expect(loose).toEqual([]);
    expect(pins.length).toBeGreaterThan(parts.length - 1);
  });
  it.each(TEMPLATES.map((t) => [t.id, t.build()] as const))("%s: no two parts share the same space", (_id, b) => {
    // open frames and the caster fork have air inside their box, so they are left out
    const solid = placedParts(b, (p) => partZ(p, b)).filter((p) => !/frame|caster/.test(p.geo));
    const clash: string[] = [];
    solid.forEach((p, i) => solid.slice(i + 1).forEach((q) => {
      const a = box(p), c = box(q);
      const depth = Math.min(...[0, 1, 2].map((k) => Math.min(a[k][1], c[k][1]) - Math.max(a[k][0], c[k][0])));
      const wheelRim = (p.geo + q.geo).includes("wheel") && depth <= 3; // the rim is hollow around the motor disc
      if (depth > 0.6 && !wheelRim) clash.push(`${p.id}+${q.id} ${depth.toFixed(1)}`);
    }));
    expect(clash).toEqual([]);
  });
  it("wheels stand on the floor and nothing goes below it", () => {
    for (const t of TEMPLATES) {
      const b = t.build();
      const low = Math.min(...placedParts(b, (p) => partZ(p, b)).map((p) => box(p)[1][0]));
      expect(low).toBeGreaterThan(-0.2);
      expect(low).toBeLessThan(0.3);
    }
  });
  it("four quarter turns bring a part back", () => {
    const start = TEMPLATES[0].build().parts.find((p) => p.id === "mA")!;
    for (const axis of ["yaw", "tip", "roll"] as const) {
      let p = start;
      for (let i = 0; i < 4; i++) p = { ...p, ...turnPart(p, axis) };
      expect([p.len, p.wid, p.h]).toEqual([start.len, start.wid, start.h]);
    }
  });
});
