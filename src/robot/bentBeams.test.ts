import { describe, expect, it } from "vitest";
import { BENT_BEAMS, bentProfile } from "./bentBeams";
import { newPartFromCatalog } from "./build";
import { CATALOG_BY_ID } from "./catalog";
import { PART_GEO } from "./parts.gen";
import { boxOf, turnPart, turnsOf } from "./pose";

describe("angled Technic liftarms", () => {
  it.each([["bentL24", 5, 90], ["bentL35", 7, 90], ["bent7", 7, 53.13], ["bent9a", 9, 53.13], ["bent9b", 9, 53.13]] as const)(
    "%s: the outline drawn in the top view matches the real part",
    (id, count, degrees) => {
      const shape = BENT_BEAMS[id];
      expect(bentProfile(newPartFromCatalog(CATALOG_BY_ID[id]))).toBe(shape);
      expect(shape.angle * 180 / Math.PI).toBeCloseTo(degrees);
      expect(shape.holes).toHaveLength(count);
      const top = PART_GEO[id].holes.filter((h) => h[4] === 1);
      expect(top.length).toBe(shape.holes.filter((h) => !h.axle).length);
      for (const h of top) expect(Math.min(...shape.holes.map((q) => Math.hypot(q.x - h[0], q.y - h[2])))).toBeLessThan(0.5);
    },
  );

  it("keeps all four orientations and recognises a rotated legacy save", () => {
    let p = { ...newPartFromCatalog(CATALOG_BY_ID.bent7), len: 24, wid: 48 };
    expect(turnsOf(p)).toBe(1);
    expect(boxOf(p).wid).toBeCloseTo(46.4);
    for (const expected of [2, 3, 0, 1]) {
      p = { ...p, ...turnPart(p) };
      expect(turnsOf(p)).toBe(expected);
      expect(p.len).toBeCloseTo(expected % 2 ? 27.2 : 46.4);
    }
  });
});
