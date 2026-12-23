import { RefObject, useLayoutEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import type { OrbitControls as Controls } from "three-stdlib";
import { Box3, PerspectiveCamera, Quaternion, Vector3 } from "three";

export const directions = {
  overview: [1, 0.78, -1.28],
  front: [0, 0, -1],
  back: [0, 0, 1],
  left: [-1, 0, 0],
  right: [1, 0, 0],
  top: [0, 1, 0.0001],
  bottom: [0, -1, 0.0001],
} as const;
export type Angle = keyof typeof directions;

export function zoom(controls: Controls | null, factor: number) {
  if (!controls) return;
  const pos = controls.object.position;
  pos.sub(controls.target).multiplyScalar(factor).add(controls.target);
  controls.update();
}

/** Camera place that fits all eight corners of every box, allowing for perspective and the shape of the view. */
export function fit(camera: PerspectiveCamera, boxes: Box3[], dir: Vector3, margin = 1.12) {
  const bounds = new Box3();
  for (const b of boxes) bounds.union(b);
  const target = bounds.getCenter(new Vector3());
  dir.normalize();
  const right = new Vector3().crossVectors(new Vector3(0, 1, 0), dir).normalize();
  const up = new Vector3().crossVectors(dir, right);
  const slope = Math.tan((camera.fov * Math.PI) / 360);
  let distance = 15;
  for (const { min, max } of boxes)
    for (const x of [min.x, max.x]) for (const y of [min.y, max.y]) for (const z of [min.z, max.z]) {
      const v = new Vector3(x, y, z).sub(target);
      const extent = Math.max(Math.abs(v.dot(right)) / camera.aspect, Math.abs(v.dot(up)));
      distance = Math.max(distance, v.dot(dir) + (margin * extent) / slope);
    }
  return { target, position: target.clone().addScaledVector(dir, distance) };
}

interface Move { t: number; from: { p: Vector3; q: Vector3 }; to: { p: Vector3; q: Vector3 } }

export default function RobotCamera({ controls, boxes, fitKey, beam, angle, onOrbit }: {
  controls: RefObject<Controls | null>;
  boxes: Box3[];
  /** the view is fitted again when this changes */
  fitKey: string;
  beam: boolean;
  angle: Angle | undefined;
  onOrbit(): void;
}) {
  const { width, height } = useThree((s) => s.size);
  const invalidate = useThree((s) => s.invalidate);
  const camera = useThree((s) => s.camera) as PerspectiveCamera;
  const move = useRef<Move | null>(null);
  const first = useRef(true);
  const latest = useRef(boxes);
  latest.current = boxes;
  useLayoutEffect(() => {
    const c = controls.current;
    if (!c || !latest.current.length) return;
    const dir = beam && angle === "overview" ? new Vector3(-1, 1.8, 0.1) : angle ? new Vector3(...directions[angle]) : camera.position.clone().sub(c.target);
    const to = fit(camera, latest.current, dir);
    if (first.current || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      first.current = false;
      camera.position.copy(to.position);
      c.target.copy(to.target);
      c.update();
    } else {
      move.current = { t: 0, from: { p: camera.position.clone(), q: c.target.clone() }, to: { p: to.position, q: to.target } };
    }
    invalidate();
  }, [width, height, fitKey, beam, angle, controls, camera, invalidate]);
  useFrame((_, dt) => {
    const m = move.current, c = controls.current;
    if (!m || !c) return;
    m.t = Math.min(1, m.t + Math.min(dt, 0.05) / 0.45);
    const k = 1 - Math.pow(1 - m.t, 4);
    // swing around the robot instead of cutting through it
    const a = m.from.p.clone().sub(m.from.q), b = m.to.p.clone().sub(m.to.q);
    const turn = new Quaternion().slerp(new Quaternion().setFromUnitVectors(a.clone().normalize(), b.clone().normalize()), k);
    c.target.lerpVectors(m.from.q, m.to.q, k);
    camera.position.copy(a.normalize().applyQuaternion(turn).multiplyScalar(m.from.p.distanceTo(m.from.q) * (1 - k) + b.length() * k)).add(c.target);
    if (m.t >= 1) {
      camera.position.copy(m.to.p);
      move.current = null;
    }
    c.update();
    invalidate();
  });
  const start = useRef<Quaternion | null>(null);
  return (
    <OrbitControls ref={controls} makeDefault minDistance={15} maxDistance={5000} enableDamping={false}
      onStart={() => { move.current = null; start.current = controls.current?.object.quaternion.clone() ?? null; }}
      onEnd={() => { start.current = null; }}
      onChange={() => {
        if (start.current && controls.current && start.current.angleTo(controls.current.object.quaternion) > 0.001) {
          start.current = null;
          onOrbit();
        }
      }}
    />
  );
}
