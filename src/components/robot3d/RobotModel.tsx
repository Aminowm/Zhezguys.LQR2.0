// The whole robot made of real part meshes: parts, the pins between them and the cables to the hub.
import { memo, RefObject, Suspense, use, useLayoutEffect, useMemo, useRef } from "react";
import { ThreeEvent, useFrame } from "@react-three/fiber";
import { Edges, RoundedBox } from "@react-three/drei";
import { CatmullRomCurve3, Color, ExtrudeGeometry, Group, InstancedMesh, Matrix4, Object3D, Quaternion, Shape, Vector3 } from "three";
import { apply, boxOf, geoOf, M3, Pin, Placed, V3 } from "../../robot/pose";
import { paintedRobot, PIN_BLACK, PIN_BLUE, WHITE } from "../../robot/paint";
import { matrixOf } from "./math";
import { Part, partZ, RobotBuild } from "../../robot/build";
import { partColor } from "../../robot/colors";
import { PART_GEO } from "../../robot/parts.gen";
import { loadPart } from "./partMesh";
import { material } from "./materials";


const quat = (r: M3) => new Quaternion().setFromRotationMatrix(matrixOf(r));

/** One real part, drawn in its own frame (middle of the part at the origin). */
export function PartMesh({ geo, color = WHITE }: { geo: string; color?: string }) {
  const mesh = use(loadPart(geo));
  const mats = useMemo(() => mesh.codes.map((c) => material(c, color)), [mesh, color]);
  return <mesh geometry={mesh.geometry} material={mats} castShadow receiveShadow />;
}

// ───── hub lights: "Z" on the 5×5 matrix ─────
const MATRIX = ["11111", "00010", "00100", "01000", "11111"];
const lit = new Color("#ffb45c").multiplyScalar(1.5);
function HubLights() {
  const ref = useRef<InstancedMesh>(null);
  useLayoutEffect(() => {
    const m = new Matrix4();
    MATRIX.forEach((row, i) => [...row].forEach((on, j) => {
      const k = i * 5 + j;
      m.makeTranslation((j - 2) * 8.4, 15.75, (i - 2) * 8);
      ref.current!.setMatrixAt(k, m);
      ref.current!.setColorAt(k, on === "1" ? lit : new Color("#b9b7b0").multiplyScalar(0.8));
    }));
    ref.current!.instanceMatrix.needsUpdate = true;
    ref.current!.instanceColor!.needsUpdate = true;
  }, []);
  return (
    <>
      <instancedMesh ref={ref} args={[undefined, undefined, 25]} raycast={() => null}>
        <boxGeometry args={[6, 0.16, 5.6]} />
        <meshBasicMaterial toneMapped={false} />
      </instancedMesh>
      {/* the light ring around the centre button */}
      <mesh position={[0, 15.72, 32]} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null}>
        <ringGeometry args={[7.3, 8.5, 48]} />
        <meshBasicMaterial color={[0.35, 1.5, 0.75]} toneMapped={false} />
      </mesh>
    </>
  );
}

// ───── pins ─────
const X = new Vector3(1, 0, 0);
function Pins({ pins, geo, color, explode }: { pins: Pin[]; geo: "pin2" | "pin3"; color: string; explode?: RefObject<Explode> }) {
  const mesh = use(loadPart(geo));
  const ref = useRef<InstancedMesh>(null);
  const place = () => {
    const o = new Object3D();
    pins.forEach((p, i) => {
      // a pin travels with the first part it joins, pulled a little out of its hole
      const e = explode?.current.shift(p.joins[0]) ?? ZERO;
      const out = Math.min(14, Math.hypot(...e) * 0.2);
      o.position.set(p.pos[0] + e[0] + p.dir[0] * out, p.pos[1] + e[1] + p.dir[1] * out, p.pos[2] + e[2] + p.dir[2] * out);
      o.quaternion.setFromUnitVectors(X, new Vector3(...p.dir));
      o.updateMatrix();
      ref.current!.setMatrixAt(i, o.matrix);
    });
    ref.current!.instanceMatrix.needsUpdate = true;
  };
  useLayoutEffect(() => {
    place();
    ref.current!.computeBoundingSphere();
  });
  const last = useRef(-1);
  useFrame(() => {
    if (!explode || explode.current.stamp === last.current) return;
    last.current = explode.current.stamp;
    place();
  });
  return <instancedMesh key={pins.length} ref={ref} args={[mesh.geometry, mesh.codes.map((c) => material(c, color)), pins.length]} castShadow raycast={() => null} frustumCulled={!explode} />;
}

// ───── cables ─────
/** where the cable leaves each electric part and which way it points, in the part's own frame */
const EXITS: Record<string, { at: V3; dir: V3 }> = {
  motorM: { at: [0, -4, 34], dir: [0, 0, 1] },
  motorL: { at: [0, -8, 34], dir: [0, 0, 1] },
  color: { at: [0, 9, 0], dir: [0, 1, 0] },
  distance: { at: [0, -4, 14], dir: [0, 0, 1] },
  force: { at: [0, 0, 18], dir: [0, 0, 1] },
};
const ribbon = new Shape();
ribbon.moveTo(-0.7, -2);
ribbon.lineTo(0.7, -2);
ribbon.lineTo(0.7, 2);
ribbon.lineTo(-0.7, 2);
ribbon.closePath();

function Cables({ parts }: { parts: Placed[] }) {
  const runs = useMemo(() => {
    const hub = parts.find((p) => p.geo === "hub");
    if (!hub) return [];
    const wires = parts.filter((p) => EXITS[p.geo]).map((p) => {
      const e = EXITS[p.geo];
      const at = apply(p.rot, e.at).map((v, i) => v + p.pos[i]) as V3;
      return { at, dir: apply(p.rot, e.dir), hub: apply([hub.rot[0], hub.rot[3], hub.rot[6], hub.rot[1], hub.rot[4], hub.rot[7], hub.rot[2], hub.rot[5], hub.rot[8]], [at[0] - hub.pos[0], at[1] - hub.pos[1], at[2] - hub.pos[2]]) };
    });
    // three ports on each side of the hub: every wire takes the nearest free one on its own side
    const free = [-1, 1].flatMap((side) => [-16, 0, 16].map((z) => ({ side, z })));
    return wires.sort((a, b) => Math.abs(b.hub[0]) - Math.abs(a.hub[0])).flatMap((w) => {
      free.sort((a, b) => (a.side === Math.sign(w.hub[0] || 1) ? 0 : 400) + Math.abs(a.z - w.hub[2]) - ((b.side === Math.sign(w.hub[0] || 1) ? 0 : 400) + Math.abs(b.z - w.hub[2])));
      const port = free.shift();
      if (!port) return [];
      const world = (v: V3) => new Vector3(...apply(hub.rot, v)).add(new Vector3(...hub.pos));
      const start = new Vector3(...w.at);
      const out = start.clone().addScaledVector(new Vector3(...w.dir), 9);
      const s = port.side;
      const rise = world([s * 39, 1, port.z + (w.hub[2] - port.z) * 0.35]);
      const pts = [start, out, out.clone().lerp(rise, 0.5).add(new Vector3(0, -3, 0)), rise, world([s * 40, 7, port.z]), world([s * 33, 6, port.z])];
      const curve = new CatmullRomCurve3(pts, false, "centripetal");
      const g = new ExtrudeGeometry(ribbon, { extrudePath: curve, steps: 36, bevelEnabled: false });
      return [{ g, plug: world([s * 29, 6, port.z]), q: quat(hub.rot).multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), (s * Math.PI) / 2)) }];
    });
  }, [parts]);
  return (
    <group>
      {runs.map((r, i) => (
        <group key={i}>
          <mesh geometry={r.g} castShadow raycast={() => null}>
            <meshStandardMaterial color="#1d1f22" roughness={0.6} />
          </mesh>
          <group position={r.plug} quaternion={r.q}><PartMesh geo="plug" color={PIN_BLACK} /></group>
        </group>
      ))}
    </group>
  );
}

// ───── the robot ─────
const ZERO: V3 = [0, 0, 0];
/** Pulls the robot apart: how far each part is from its place right now. */
export interface Explode {
  /** changes whenever a shift changes; 0 = everything in place */
  stamp: number;
  shift(id: string): V3;
}

export interface PartEvents {
  onDown?(e: ThreeEvent<PointerEvent>, id: string): void;
  onMove?(e: ThreeEvent<PointerEvent>): void;
  onUp?(e: ThreeEvent<PointerEvent>): void;
  onPick?(e: ThreeEvent<MouseEvent>, id: string): void;
}

interface Props extends PartEvents {
  build: RobotBuild;
  /** show only this part */
  only?: string | null;
  selected?: string | null;
  accent?: string;
  explode?: RefObject<Explode>;
  cables?: boolean;
}

function Ghost({ p }: { p: Part }) {
  // custom attachments and the chassis estimate have no real model: a frosted volume of the right size
  const color = partColor(p);
  const b = boxOf(p);
  return (
    <RoundedBox args={[b.wid, b.h, b.len]} radius={Math.min(3, b.h / 3)} smoothness={3} castShadow>
      <meshStandardMaterial color={color} transparent opacity={p.kind === "frame" ? 0.22 : 0.5} roughness={0.5} depthWrite={false} />
      <Edges threshold={20} color={color} />
    </RoundedBox>
  );
}

const Piece = memo(function Piece({ geo, color, hub }: { geo: string; color: string; hub: boolean }) {
  return <><PartMesh geo={geo} color={color} />{hub && <HubLights />}</>;
});

export default function RobotModel({ build: b, only, selected, accent = "#C4622D", explode, cables = true, ...on }: Props) {
  const { parts, pins } = useMemo(() => paintedRobot(b), [b]);
  const groups = useRef(new Map<string, Group>());
  const wires = useRef<Group>(null);
  const last = useRef(-1);
  useFrame(() => {
    const x = explode?.current;
    if (!x || x.stamp === last.current) return;
    last.current = x.stamp;
    for (const p of parts) {
      const e = x.shift(p.id);
      groups.current.get(p.id)?.position.set(p.pos[0] + e[0], p.pos[1] + e[1], p.pos[2] + e[2]);
    }
    if (wires.current) wires.current.visible = x.stamp === 0;
  });
  const shown = parts.filter((p) => !only || p.id === only);
  const outline = (size: V3) => (
    <mesh raycast={() => null}>
      <boxGeometry args={[size[0] + 1.6, size[1] + 1.6, size[2] + 1.6]} />
      <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      <Edges threshold={15} color={accent} lineWidth={2.5} />
    </mesh>
  );
  const handlers = (id: string) => ({
    onClick: on.onPick && ((e: ThreeEvent<MouseEvent>) => on.onPick!(e, id)),
    onPointerDown: on.onDown && ((e: ThreeEvent<PointerEvent>) => on.onDown!(e, id)),
    onPointerMove: on.onMove,
    onPointerUp: on.onUp,
  });
  const joint = (geo: "pin2" | "pin3", color: string) => {
    const list = pins.filter((p) => p.geo === geo);
    return list.length > 0 && <Suspense fallback={null}><Pins pins={list} geo={geo} color={color} explode={explode} /></Suspense>;
  };
  return (
    <>
      {shown.map((p) => (
          <group key={p.id} ref={(g) => { if (g) groups.current.set(p.id, g); else groups.current.delete(p.id); }} position={p.pos} quaternion={quat(p.rot)} scale={p.scale} {...handlers(p.id)}>
            <Suspense fallback={null}><Piece geo={p.geo} color={p.color} hub={p.geo === "hub"} /></Suspense>
            {selected === p.id && !only && outline(PART_GEO[p.geo].size)}
          </group>
      ))}
      {b.parts.filter((p) => !geoOf(p) && (!only || p.id === only)).map((p) => {
        const s = boxOf(p);
        return (
          <group key={p.id} position={[p.y, partZ(p, b) + s.h / 2, -p.x]} {...handlers(p.id)}>
            <Ghost p={p} />
            {selected === p.id && !only && outline([s.wid, s.h, s.len])}
          </group>
        );
      })}
      {!only && joint("pin2", PIN_BLACK)}
      {!only && joint("pin3", PIN_BLUE)}
      {!only && cables && <group ref={wires}><Suspense fallback={null}><Cables parts={parts} /></Suspense></group>}
    </>
  );
}
