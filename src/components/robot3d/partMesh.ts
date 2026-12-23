// Loads the real LEGO part meshes made by scripts/ldraw/build_parts.py.
import { BufferAttribute, BufferGeometry } from "three";
import { gunzipSync } from "three/examples/jsm/libs/fflate.module.js";

export interface PartMesh {
  geometry: BufferGeometry;
  /** LDraw colour code of every geometry group; 16 = the part's own colour */
  codes: number[];
}

function decode(file: Uint8Array): PartMesh {
  const raw = gunzipSync(file);
  const view = new DataView(raw.buffer, raw.byteOffset);
  const headLength = view.getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(raw.subarray(4, 4 + headLength))) as { v: number; i: number; s: number; g: [number, number, number][] };
  const { v, i: count, s } = head;
  let o = 4 + headLength;
  const position = new Float32Array(v * 3);
  for (let axis = 0; axis < 3; axis++) for (let k = 0; k < v; k++, o += 2) position[k * 3 + axis] = view.getInt16(o, true) * s;
  const normal = new Int8Array(v * 3);
  for (let axis = 0; axis < 3; axis++) for (let k = 0; k < v; k++, o++) normal[k * 3 + axis] = view.getInt8(o);
  // baked ambient occlusion, used as a grey vertex colour
  const shade = new Uint8Array(v * 3);
  for (let k = 0; k < v; k++, o++) shade[k * 3] = shade[k * 3 + 1] = shade[k * 3 + 2] = 255 * Math.pow(raw[o] / 255, 0.85);
  const index = v > 65535 ? new Uint32Array(count) : new Uint16Array(count);
  for (let k = 0, at = 0; k < count; k++) {
    const z = raw[o + k] | (raw[o + count + k] << 8) | (raw[o + 2 * count + k] << 16) | (raw[o + 3 * count + k] << 24);
    at += (z >>> 1) ^ -(z & 1);
    index[k] = at;
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(position, 3));
  geometry.setAttribute("normal", new BufferAttribute(normal, 3, true));
  geometry.setAttribute("color", new BufferAttribute(shade, 3, true));
  geometry.setIndex(new BufferAttribute(index, 1));
  head.g.forEach(([, start, n], k) => geometry.addGroup(start, n, k));
  geometry.computeBoundingSphere();
  return { geometry, codes: head.g.map((g) => g[0]) };
}

const cache = new Map<string, Promise<PartMesh>>();

export function loadPart(id: string): Promise<PartMesh> {
  let p = cache.get(id);
  if (!p) {
    p = fetch(`${import.meta.env.BASE_URL}parts/${id}.bin`).then(async (r) => {
      if (!r.ok) throw new Error(`${id}: ${r.status}`);
      return decode(new Uint8Array(await r.arrayBuffer()));
    });
    p.catch(() => cache.delete(id)); // try again next time instead of staying broken
    cache.set(id, p);
  }
  return p;
}
