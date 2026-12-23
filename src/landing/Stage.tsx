// The 3D part of the start page: one robot that follows the scroll through every scene.
import { RefObject, Suspense, useEffect, useMemo, useRef } from "react";
import { Canvas, useFrame, useLoader, useThree } from "@react-three/fiber";
import { Line } from "@react-three/drei";
import {
  ACESFilmicToneMapping, BufferAttribute, BufferGeometry, Color, DoubleSide, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial,
  PerspectiveCamera, ShadowMaterial, SRGBColorSpace, TextureLoader, Vector3,
} from "three";
import RobotModel, { Explode } from "../components/robot3d/RobotModel";
import Studio from "../components/robot3d/Studio";
import { loadPart } from "../components/robot3d/partMesh";
import { paintedRobot } from "../robot/paint";
import { MAT, MAT_IMAGE, TABLE_H, TABLE_W, WALL } from "../field/bioglow";
import type { Method } from "./story";
import type { Timeline } from "./timeline";
import { build, clamp, ease, fieldAt, FIELD_START, FOV, headingAt, JOIN, LABELS, PARTS, poseAt, ROUTE, routeTime, shiftAt, shotAt, story, TURN, turnTime } from "./scene";

export interface Live {
  t: Timeline | null;
  /** heading of the robot on the first screen, deg */
  hero: number;
  labels: (HTMLElement | null)[];
}
const RAD = Math.PI / 180;
export const HAND_COLORS: Record<Method, string> = { lqr: "#ee8145", pid: "#35c2ae", gyro: "#a797ff" };

/** Flat quads on the floor, all in one mesh. Each one: middle radius, length outwards, width, angle clockwise from ahead. */
function strokes(list: [number, number, number, number][]) {
  const pos: number[] = [];
  for (const [r, len, w, deg] of list) {
    const c = Math.cos(deg * RAD), s = Math.sin(deg * RAD);
    const at = (u: number, v: number) => [u * c + v * s, 0, u * s - v * c];
    const q = [at(-w / 2, r - len / 2), at(w / 2, r - len / 2), at(w / 2, r + len / 2), at(-w / 2, r + len / 2)];
    for (const i of [0, 1, 2, 0, 2, 3]) pos.push(...q[i]);
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  return g;
}

/** Degree dial under the robot; in the turn scene it also has a hand per control method. */
function Dial({ live }: { live: RefObject<Live> }) {
  const group = useRef<Group>(null);
  const hands = useRef<Record<string, Mesh | null>>({});
  const mat = useMemo(() => new MeshBasicMaterial({ color: "#fff", transparent: true, side: DoubleSide, depthWrite: false }), []);
  const goal = useMemo(() => new MeshBasicMaterial({ color: "#fff", transparent: true, side: DoubleSide, depthWrite: false }), []);
  const ticks = useMemo(() => strokes(Array.from({ length: 72 }, (_, i) => {
    const deg = i * 5;
    const long = deg % 90 === 0 ? 20 : deg % 15 === 0 ? 12 : 6;
    return [186 - long / 2, long, deg % 90 === 0 ? 2.4 : 1.1, deg] as [number, number, number, number];
  })), []);
  const start = useMemo(() => strokes([[203, 16, 5, 0]]), []);
  const hand = useMemo(() => strokes([[178, 44, 3.2, 0]]), []);
  useFrame(() => {
    const { t } = live.current;
    if (!t || !group.current) return;
    const inTurn = t.enter[TURN] ?? 0;
    const show = Math.max(1 - ease((t.enter[PARTS] ?? 0) * 1.6), ease((inTurn - 0.45) / 0.5) * (1 - ease((t.enter[ROUTE] ?? 0) * 2.2)), t.rawEnter[JOIN] > 0 ? 1 : 0);
    group.current.visible = show > 0.01;
    group.current.scale.setScalar(inTurn > 0 && t.rawEnter[JOIN] === 0 ? 1 : 0.8);
    mat.opacity = show * (inTurn > 0 ? 0.55 : 0.75);
    goal.opacity = show;
    const ms = turnTime(t.pin[TURN] ?? 0);
    for (const m of Object.keys(HAND_COLORS) as Method[]) {
      const h = hands.current[m];
      if (!h) continue;
      h.visible = inTurn > 0.5 && t.rawEnter[JOIN] === 0;
      h.rotation.y = -headingAt(m, ms) * RAD;
      (h.material as MeshBasicMaterial).opacity = show;
    }
  });
  return (
    <group ref={group} position={[0, 0.4, 0]}>
      <mesh geometry={ticks} material={mat} />
      {/* where the turn has to end */}
      <mesh geometry={start} material={goal} rotation={[0, -90 * RAD, 0]} />
      {(Object.keys(HAND_COLORS) as Method[]).map((m, i) => (
        <mesh key={m} ref={(x) => { hands.current[m] = x; }} geometry={hand} position={[0, 0.4 + i * 0.3, 0]}>
          <meshBasicMaterial color={HAND_COLORS[m]} transparent side={DoubleSide} depthWrite={false} />
        </mesh>
      ))}
    </group>
  );
}

/** The BIOGLOW table in real size with the planned and the driven route. */
function Field({ live }: { live: RefObject<Live> }) {
  const texture = useLoader(TextureLoader, MAT_IMAGE);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  const group = useRef<Group>(null);
  const driven = useRef<any>(null);
  const points = useMemo(() => story.route.x.map((x, i) => [x - TABLE_W / 2, 1.2, story.route.y[i] - TABLE_H / 2] as [number, number, number]), []);
  const { surface, wall } = useMemo(() => ({
    surface: new MeshStandardMaterial({ map: texture, color: "#b9b9b9", roughness: 1, envMapIntensity: 0.55, transparent: true }),
    wall: new MeshStandardMaterial({ color: "#12211f", roughness: 0.6, transparent: true }),
  }), [texture]);
  useFrame(() => {
    const t = live.current.t;
    const g = group.current;
    if (!t || !g) return;
    const k = ease(((t.enter[ROUTE] ?? 0) - 0.12) / 0.6);
    g.visible = k > 0.004 && t.rawEnter[JOIN] === 0;
    if (!g.visible) return;
    surface.opacity = wall.opacity = k;
    const ms = routeTime(t.pin[ROUTE] ?? 0);
    g.position.set(...(ms > 0 ? fieldAt(poseAt(ms)) : FIELD_START));
    if (driven.current) driven.current.geometry.instanceCount = Math.max(1, Math.round(ms / story.route.step));
  });
  const box = (x: number, z: number, w: number, d: number) => (
    <mesh position={[x, 20, z]} material={wall} castShadow receiveShadow><boxGeometry args={[w, 64, d]} /></mesh>
  );
  return (
    <group ref={group} visible={false}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.6, 0]} material={wall}><planeGeometry args={[TABLE_W, TABLE_H]} /></mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} material={surface} position={[MAT.x + MAT.w / 2 - TABLE_W / 2, 0, MAT.y + MAT.h / 2 - TABLE_H / 2]} receiveShadow>
        <planeGeometry args={[MAT.w, MAT.h]} />
      </mesh>
      {box(0, -TABLE_H / 2 - WALL / 2, TABLE_W + 2 * WALL, WALL)}
      {box(0, TABLE_H / 2 + WALL / 2, TABLE_W + 2 * WALL, WALL)}
      {box(-TABLE_W / 2 - WALL / 2, 0, WALL, TABLE_H)}
      {box(TABLE_W / 2 + WALL / 2, 0, WALL, TABLE_H)}
      <Line points={points} color="#ffffff" lineWidth={2} transparent opacity={0.95} dashed dashSize={26} gapSize={18} />
      <Line ref={driven} points={points} color="#e0692a" lineWidth={7} position={[0, 0.5, 0]} />
    </group>
  );
}

function Robot({ live, onReady }: { live: RefObject<Live>; onReady(): void }) {
  const turn = useRef<Group>(null);
  const explode = useRef<Explode>({ stamp: 0, shift: () => [0, 0, 0] });
  const amount = useRef(0);
  useMemo(() => {
    explode.current.shift = (id) => shiftAt(id, amount.current);
  }, []);
  useFrame(() => {
    const { t, hero } = live.current;
    if (!t) return;
    amount.current = clamp((t.pin[PARTS] ?? 0) / 0.82) * (1 - ease((t.enter[TURN] ?? 0) * 1.5));
    explode.current.stamp = amount.current;
    const inRoute = (t.enter[ROUTE] ?? 0) > 0;
    const heading = t.rawEnter[JOIN] > 0 ? 0
      : inRoute ? 90 + poseAt(routeTime(t.pin[ROUTE] ?? 0)).h
      : (t.enter[TURN] ?? 0) > 0 ? headingAt("lqr", turnTime(t.pin[TURN] ?? 0))
      : hero * (1 - ease(t.enter[PARTS] ?? 0));
    turn.current!.rotation.y = -heading * RAD;
  }, -2);
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    let live = true;
    const geos = new Set([...paintedRobot(build).parts.map((p) => p.geo), "pin2", "pin3", "plug"]);
    Promise.all([...geos].map(loadPart)).then(() => {
      if (!live) return;
      invalidate();
      setTimeout(() => live && onReady(), 60);
    }, () => {});
    return () => {
      live = false;
    };
  }, [onReady, invalidate]);
  return <group ref={turn}><RobotModel build={build} explode={explode} /></group>;
}

function Rig({ live, kick }: { live: RefObject<Live>; kick: RefObject<() => void> }) {
  const invalidate = useThree((s) => s.invalidate);
  const camera = useThree((s) => s.camera) as PerspectiveCamera;
  const floor = useRef<ShadowMaterial>(null);
  useEffect(() => {
    kick.current = invalidate;
    invalidate();
  }, [invalidate, kick]);
  const v = useMemo(() => new Vector3(), []);
  useFrame(({ size }) => {
    const { t, labels } = live.current;
    if (!t) return;
    const s = shotAt(t);
    const [x, y, z] = s.target;
    const ce = Math.cos(s.el * RAD);
    camera.position.set(x + s.dist * Math.sin(s.az * RAD) * ce, y + s.dist * Math.sin(s.el * RAD), z + s.dist * Math.cos(s.az * RAD) * ce);
    camera.lookAt(x, y, z);
    camera.setViewOffset(size.width, size.height, -s.ox * size.width, -s.oy * size.height, size.width, size.height);
    camera.updateMatrixWorld();
    if (floor.current) floor.current.opacity = 0.34 * (1 - ease((t.enter[ROUTE] ?? 0) * 1.5) * (t.rawEnter[JOIN] > 0 ? 0 : 1)) * (1 - ease((t.pin[PARTS] ?? 0) * 2.5) * (1 - (t.enter[TURN] ?? 0)));
    // names and grams stay next to their parts
    const a = clamp((t.pin[PARTS] ?? 0) / 0.82);
    const near = (t.enter[TURN] ?? 0) < 0.12;
    LABELS.forEach((l, i) => {
      const el = labels[i];
      if (!el) return;
      const d = shiftAt(l.id, a);
      const on = near && a > 0 && Math.hypot(...d) > Math.hypot(...shiftAt(l.id, 1)) * 0.75;
      el.dataset.on = String(on);
      if (!on) return;
      v.set(l.pos[0] + d[0], l.pos[1] + d[1], l.pos[2] + d[2]).project(camera);
      // away from the robot on a wide screen, towards its middle on a phone
      const px = ((v.x + 1) / 2) * size.width;
      el.dataset.side = (v.x > s.ox * 2 === size.width > 860) && px < size.width - 240 ? "right" : "left";
      el.style.transform = `translate(${px}px, ${((1 - v.y) / 2) * size.height}px)`;
    });
  }, -1);
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.05, 0]} receiveShadow>
      <planeGeometry args={[1400, 1400]} />
      <shadowMaterial ref={floor} transparent opacity={0.34} color={new Color("#0b1413")} />
    </mesh>
  );
}

export default function Stage({ live, kick, onReady }: { live: RefObject<Live>; kick: RefObject<() => void>; onReady(): void }) {
  return (
    <Canvas
      frameloop="demand"
      shadows="soft"
      dpr={[1, 1.75]}
      gl={{ alpha: true, antialias: true, toneMapping: ACESFilmicToneMapping, toneMappingExposure: 0.98, powerPreference: "high-performance" }}
      camera={{ fov: FOV, near: 20, far: 14000, position: [400, 320, -580] }}
      style={{ pointerEvents: "none", background: "transparent" }}
    >
      <Studio shadow={2048} reach={300} />
      <Rig live={live} kick={kick} />
      <Dial live={live} />
      <Suspense fallback={null}><Robot live={live} onReady={onReady} /></Suspense>
      <Suspense fallback={null}><Field live={live} /></Suspense>
    </Canvas>
  );
}
