#!/usr/bin/env python3
"""Turns LDraw.org part files into the compact meshes the site loads.

  pip install numpy trimesh embreex
  curl -O https://library.ldraw.org/library/updates/complete.zip && unzip complete.zip
  python3 scripts/ldraw/build_parts.py path/to/ldraw

Writes
  public/parts/<id>.bin      geometry (gzip, see src/components/robot3d/partMesh.ts)
  public/parts/CREDITS.txt   authors and licences (CC BY 4.0 / CC BY 2.0)
  src/robot/parts.gen.ts     sizes and hole positions used by the builder

Part frame: millimetres, three.js axes (x right, y up, z back), origin in the
middle of the part's grid box.
"""
import functools, gzip, itertools, json, math, os, struct, sys
from concurrent.futures import ProcessPoolExecutor
import numpy as np

ROOT = sys.argv[1] if len(sys.argv) > 1 else "ldraw"
REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), "../.."))
OUT = os.path.join(REPO, "public/parts")
LDU = np.array([0.4, -0.4, -0.4])  # LDraw unit is 0.4 mm and its y axis points down
CREASE = math.cos(math.radians(41))

INDEX = {}
for top in ("parts", "p"):
    for folder, _, files in os.walk(f"{ROOT}/{top}"):
        for f in files:
            rel = os.path.relpath(os.path.join(folder, f), f"{ROOT}/{top}").lower().replace("\\", "/")
            INDEX.setdefault(rel, os.path.join(folder, f))


@functools.lru_cache(None)
def lines(name):
    return open(INDEX[name.lower().replace("\\", "/")], encoding="utf8", errors="replace").read().splitlines()


def rot(axis, quarter):
    c, s = [(1, 0), (0, 1), (-1, 0), (0, -1)][quarter % 4]
    return np.array({"x": [[1, 0, 0], [0, c, -s], [0, s, c]], "y": [[c, 0, s], [0, 1, 0], [-s, 0, c]], "z": [[c, -s, 0], [s, c, 0], [0, 0, 1]]}[axis], float)


I = np.eye(3)
EDGEWAYS = rot("z", 1)  # beams stand on edge: holes run left-right
ALONG = rot("y", 1)  # parts drawn along x turned to point forward
BACK = rot("y", 2)

# id: (LDraw file, turn into the builder's default pose, grid box or None to round the real size to 4 mm)
PARTS = {
    "hub": ("45601c01", I), "motorL": ("54675", BACK), "motorM": ("54696p01", BACK),
    "color": ("37308", rot("x", 1)), "distance": ("37316", BACK), "force": ("37312", BACK),
    **{f"beam{n}": (f, EDGEWAYS) for n, f in {1: "18654", 2: "43857", 3: "32523", 5: "32316", 7: "32524", 9: "40490", 11: "32525", 13: "41239", 15: "32278"}.items()},
    **{f"thin{n}": (f, I) for n, f in {2: "41677", 3: "6632", 4: "32449", 6: "32063"}.items()},
    "bentL24": ("32140", None), "bentL35": ("32526", None), "bent7": ("32348", None), "bent9a": ("6629", None), "bent9b": ("32271", None),
    "frame57": ("64179", I), "frame511": ("64178", I), "frame711": ("39794", I), "frame1115": ("39790", I),
    "brick2": ("3700", ALONG), "brick6": ("3894", ALONG), "brick8": ("3702", ALONG), "brick16": ("3703", ALONG),
    "wheel88": ("49295p01", ALONG), "wheel56": ("39367p01", ALONG),
    "caster": ("39370c01", ALONG), "skid": ("14720", rot("y", 1) @ rot("z", 1)),
    "pin2": ("2780", I), "pin3": ("6558", I), "plug": ("23816c01", I),
}

# counted small parts: only shown as pictures in the catalogue, so their holes are not needed
SMALL = {
    "pinGray": "3673", "pinAxle": "43093", "pinAxleTan": "3749", "pin3stop": "32054", "pinAxle3": "11214",
    **{f"axle{n}": f for n, f in {2: "32062", 3: "4519", 4: "3705", 5: "32073", 6: "3706", 7: "44294", 8: "3707", 9: "60485", 10: "3737", 12: "3708"}.items()},
    "axle4stop": "87083", "bush": "3713", "bushHalf": "4265c",
    "conPerp": "6536", "conPerp3": "32184", "conAxleHole": "32039", "angle1": "32013", "angle2": "32034", "axleCon": "59443",
    "conDouble": "41678", "con4pins": "48989", "con3x3": "55615", "conPerpDouble": "32291",
    "gear8": "3647", "gear12b": "32270", "gear12bevel": "6589", "gear16": "94925", "gear20b": "32269", "gear24": "3648",
    "gear36b": "32498", "gear40": "3649", "worm": "4716", "knob": "32072",
}
PARTS.update({k: (f, I) for k, f in SMALL.items()})


def bent(long, short, square):
    """hole centres of an angled beam in the builder's top view (right, back), as in src/robot/bentBeams.ts"""
    dx, dy = (1, 0) if square else (0.8, 0.6)
    pts = [(0, i * 8.0) for i in range(long)] + [(k * 8 * dx, (long - 1 + k * dy) * 8) for k in range(1, short)]
    p = np.array(pts)
    return p - (p.min(0) + p.max(0)) / 2


BENT = {"bentL24": bent(4, 2, True), "bentL35": bent(5, 3, True), "bent7": bent(4, 4, False), "bent9a": bent(6, 4, False), "bent9b": bent(7, 3, False)}


def read(name):
    tris, cols, edges, prims = [], [], [], []

    def rec(fn, M, t, col, inv):
        ccw, invnext, det = True, False, np.linalg.det(M) < 0
        for ln in lines(fn):
            s = ln.split()
            if not s:
                continue
            if s[0] == "0":
                if s[1:2] == ["BFC"]:
                    for w in s[2:]:
                        ccw = {"CW": False, "CCW": True}.get(w, ccw)
                        invnext = invnext or w == "INVERTNEXT"
                continue
            c = col if s[1] == "16" else s[1]
            if s[0] == "1":
                v = list(map(float, s[2:14]))
                M2, t2, sub = M @ np.array(v[3:]).reshape(3, 3), M @ np.array(v[:3]) + t, " ".join(s[14:])
                prims.append((os.path.basename(sub.lower().replace("\\", "/")), t2, M2))
                rec(sub, M2, t2, c, inv ^ invnext)
                invnext = False
            elif s[0] in "34":
                k = int(s[0])
                v = np.array(list(map(float, s[2:2 + 3 * k]))).reshape(k, 3) @ M.T + t
                if (not ccw) ^ inv ^ det:
                    v = v[::-1]
                for tri in ([0, 1, 2], [0, 2, 3])[: k - 2]:
                    tris.append(v[tri])
                    cols.append(c)
            elif s[0] == "2":
                edges.append(np.array(list(map(float, s[2:8]))).reshape(2, 3) @ M.T + t)

    rec(name + ".dat", np.eye(3), np.zeros(3), "16", False)
    return np.array(tris) * LDU, np.array(cols), np.array(edges).reshape(-1, 2, 3) * LDU, [(b, p * LDU, np.diag(np.sign(LDU)) @ M) for b, p, M in prims]


def holes(prims, R):
    """mouths of pin holes: position on the face and the outward direction"""
    out = {}
    for b, p, M in prims:
        if b in ("peghole.dat", "peghole2.dat", "peghole5.dat"):
            a = -(R @ M @ np.array([0, 1.0, 0]))
            a /= np.linalg.norm(a)
            out[tuple(np.round(R @ p, 2) + 0.0) + tuple(np.round(a, 3) + 0.0)] = 1
    return np.array(sorted(out)).reshape(-1, 6)


def normals(T):
    a, b, c = T[:, 0], T[:, 1], T[:, 2]
    fn = np.cross(b - a, c - a)
    fn /= np.linalg.norm(fn, axis=1)[:, None]
    _, vid = np.unique(np.round(T.reshape(-1, 3) / 0.02).astype(np.int64), axis=0, return_inverse=True)
    vid = vid.reshape(-1, 3)
    ang = np.zeros((len(T), 3))
    for k in range(3):
        u, w = T[:, (k + 1) % 3] - T[:, k], T[:, (k + 2) % 3] - T[:, k]
        ang[:, k] = np.arccos(np.clip((u * w).sum(1) / (np.linalg.norm(u, axis=1) * np.linalg.norm(w, axis=1) + 1e-12), -1, 1))
    around = {}
    for f in range(len(T)):
        for k in range(3):
            around.setdefault(vid[f, k], []).append((f, k))
    N = np.zeros((len(T), 3, 3))
    for corner in around.values():
        F = fn[[f for f, _ in corner]]
        an = np.array([ang[c] for c in corner])
        S = ((F @ F.T >= CREASE)[:, :, None] * F[None] * an[None, :, None]).sum(1)
        L = np.linalg.norm(S, axis=1)
        for (f, k), s in zip(corner, np.where(L[:, None] > 1e-9, S / np.maximum(L, 1e-9)[:, None], F)):
            N[f, k] = s
    return N


def occlusion(T, P, N, rays=64, reach=14.0):
    """how much of the sky each vertex sees (1 = open), so holes and ports look deep"""
    import trimesh
    from trimesh.ray.ray_pyembree import RayMeshIntersector

    mesh = trimesh.Trimesh(vertices=T.reshape(-1, 3), faces=np.arange(len(T) * 3).reshape(-1, 3), process=False)
    hit = RayMeshIntersector(mesh)
    g = (1 + 5**0.5) / 2
    k = np.arange(rays) + 0.5
    ph, r = 2 * np.pi * k / g, np.sqrt(k / rays)
    local = np.stack([r * np.cos(ph), r * np.sin(ph), np.sqrt(1 - r * r)], 1)
    up = np.where(np.abs(N[:, 2:3]) < 0.9, [[0, 0, 1.0]], [[1.0, 0, 0]])
    tx = np.cross(up, N)
    tx /= np.linalg.norm(tx, axis=1)[:, None]
    ty = np.cross(N, tx)
    D = (local[None, :, 0:1] * tx[:, None] + local[None, :, 1:2] * ty[:, None] + local[None, :, 2:3] * N[:, None]).reshape(-1, 3)
    O = np.repeat(P + N * 0.06, rays, 0)
    loc, ray, _ = hit.intersects_location(O, D, multiple_hits=False)
    blocked = np.zeros(len(O))
    d = np.linalg.norm(loc - O[ray], axis=1)
    blocked[ray] = np.clip(1 - d / reach, 0, 1) ** 0.7
    return 1 - blocked.reshape(-1, rays).mean(1)


def make(job):
    pid, (name, R) = job
    T, C, E, prims = read(name)
    if R is None:  # angled beams: turn until the holes match the builder's outline
        want = BENT[pid]
        for axis, a, b in itertools.product("xz", range(0, 4), range(4)):
            R = rot("y", b) @ rot(axis, a)
            m = holes(prims, R)
            top = m[m[:, 4] > 0.9][:, [0, 2]]
            if len(top) and np.isclose((T @ R.T)[..., 1].max(), 4, atol=0.5):
                box = (T @ R.T).reshape(-1, 3)
                mid = (box.min(0) + box.max(0))[[0, 2]] / 2
                if all(np.min(np.linalg.norm(want - (q - mid), axis=1)) < 0.5 for q in top):
                    break
        else:
            raise RuntimeError(pid)
    T, E, m = T @ R.T, E @ R.T, holes(prims, R)
    lo, hi = T.reshape(-1, 3).min(0), T.reshape(-1, 3).max(0)
    glo, ghi = np.round(lo / 4) * 4, np.round(hi / 4) * 4
    if pid.startswith("bent"):
        glo, ghi = lo - 0.4, hi + 0.4
        glo[1], ghi[1] = -4, 4
    if pid.startswith("thin"):
        glo[1], ghi[1] = lo[1], hi[1]
    if pid.startswith("brick"):
        glo[1], ghi[1] = -9.6, 0
    if pid.startswith("wheel"):
        glo, ghi = lo, hi
    mid = (glo + ghi) / 2
    if pid in ("pin2", "pin3", "plug"):
        mid = np.zeros(3)
    T, E = T - mid, E - mid
    if len(m):
        m[:, :3] -= mid
    area = np.linalg.norm(np.cross(T[:, 1] - T[:, 0], T[:, 2] - T[:, 0]), axis=1)
    T, C = T[area > 1e-5], C[area > 1e-5]
    N = normals(T)
    scale = np.abs(T).max() / 32767
    seen, pos, nor, idx, groups = {}, [], [], [], []
    for c in sorted(set(C), key=lambda c: (c != "16", c)):
        start = len(idx)
        for f in np.nonzero(C == c)[0]:
            for k in range(3):
                key = tuple(np.round(T[f, k] / scale).astype(int)) + tuple(np.round(N[f, k] * 127).astype(int))
                i = seen.setdefault(key, len(seen))
                if i == len(pos):
                    pos.append(key[:3])
                    nor.append(key[3:])
                idx.append(i)
        groups.append([int(c), start, len(idx) - start])
    P = np.array(pos) * scale
    Nf = np.array(nor) / 127.0
    ao = occlusion(T, P, Nf / np.maximum(np.linalg.norm(Nf, axis=1), 1e-6)[:, None])
    d = np.diff(np.array(idx, dtype=np.int64), prepend=0)
    zz = ((d << 1) ^ (d >> 63)).astype("<u4").view("u1").reshape(-1, 4).T.tobytes()
    head = json.dumps(dict(v=len(pos), i=len(idx), s=float(f"{scale:.6g}"), g=groups), separators=(",", ":")).encode()
    raw = struct.pack("<I", len(head)) + head + np.array(pos, "<i2").T.tobytes() + np.array(nor, "i1").T.tobytes() + np.round(ao * 255).astype("u1").tobytes() + zz
    open(f"{OUT}/{pid}.bin", "wb").write(gzip.compress(raw, 9, mtime=0))
    size = ghi - glo
    return pid, name, dict(size=[round(float(x), 1) for x in size], holes=[[round(float(v), 1) + 0.0 for v in h[:3]] + [int(round(v)) if abs(v) > 0.99 or abs(v) < 0.01 else round(float(v), 2) for v in h[3:]] for h in m]), len(idx) // 3


def credit(name):
    head = [ln.strip() for ln in lines(name + ".dat")[:30]]
    pick = lambda k: next((h.split(k, 1)[1].strip() for h in head if h.startswith("0 " + k) or h.startswith("0 !" + k)), "")
    return f"{name}.dat  {head[0][2:].strip()}  |  {pick('Author:')}  |  {pick('LICENSE').split(':')[0].strip()}"


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    with ProcessPoolExecutor() as ex:
        done = list(ex.map(make, PARTS.items()))
    ts = ["// Generated by scripts/ldraw/build_parts.py — do not edit.", "// size = [across, high, long] mm; holes = mouths of pin holes [x, y, z, outward direction].", "export interface PartGeo { size: [number, number, number]; holes: number[][] }", "export const PART_GEO: Record<string, PartGeo> = {"]
    for pid, name, info, n in done:
        if pid not in SMALL:
            ts.append(f"  {pid}: {json.dumps(info, separators=(',', ':'))},")
        print(pid, name, info["size"], len(info["holes"]), "holes", n, "tris", os.path.getsize(f"{OUT}/{pid}.bin") // 1024, "kB")
    open(f"{REPO}/src/robot/parts.gen.ts", "w").write("\n".join(ts) + "\n};\n/** Small parts that only have a picture in the catalogue. */\nexport const SMALL_PARTS = new Set(" + json.dumps(list(SMALL)) + ");\n")
    with open(f"{OUT}/CREDITS.txt", "w") as f:
        f.write("3D part geometry: LDraw.org Parts Library, https://library.ldraw.org\nLicensed under CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/) and, where marked, CC BY 2.0.\nChanges: converted to a binary mesh, recentred, vertex normals and ambient occlusion computed.\nLDraw is a trademark of the Estate of James Jessiman. LEGO is a trademark of the LEGO Group, which does not sponsor or endorse this site.\n\n")
        f.write("\n".join(sorted({credit(name) for _, name, _, _ in done})) + "\n")
