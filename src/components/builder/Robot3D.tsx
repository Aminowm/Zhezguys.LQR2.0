// 3D robot configurator view (three.js via react-three-fiber).
// Robot frame (x forward, y right, z up) → three.js (X = y, Y = z, Z = −x).
import { useMemo, useRef, useState } from "react";
import { Canvas, ThreeEvent, useFrame } from "@react-three/fiber";
import { ContactShadows, Grid } from "@react-three/drei";
import type { OrbitControls } from "three-stdlib";
import { Box, ChevronDown, Expand, Shrink, Rotate3D, Move, Plus, Minus, Scan, Focus, Crosshair, Undo2 } from "lucide-react";
import * as THREE from "three";
import { useT } from "../../i18n";
import { CATALOG_BY_ID } from "../../robot/catalog";
import { buildStats, partHeight, partZ, RobotBuild } from "../../robot/build";
import { apply, boxOf, geoOf, M3, placedParts } from "../../robot/pose";
import { PART_GEO } from "../../robot/parts.gen";
import RobotModel from "../robot3d/RobotModel";
import Studio from "../robot3d/Studio";
import RobotCamera, { Angle, directions, zoom } from "./RobotCamera";

const STEP = 4; // half a stud, so holes always line up

export interface Robot3DProps {
  value: RobotBuild;
  onChange(b: RobotBuild): void;
  selected: string | null;
  onSelect(id: string | null): void;
  dark: boolean;
  selectedName: string;
  moving: boolean;
  setMoving(value: boolean): void;
}

const ACCENT = "#C4622D";
const ARROW = new THREE.Shape([[0, 12], [11, -6], [4, -4], [-4, -4], [-11, -6]].map(([x, y]) => new THREE.Vector2(x, y)));

function Floor({ children }: { children: React.ReactNode }) {
  const floor = useRef<THREE.Group>(null);
  useFrame(({ camera }) => {
    if (floor.current) floor.current.visible = camera.position.y > 0;
  });
  return <group ref={floor}>{children}</group>;
}

export default function Robot3D({ value: b, onChange, selected, onSelect, dark, selectedName, moving, setMoving }: Robot3DProps) {
  const t = useT();
  const controls = useRef<OrbitControls>(null);
  const viewer = useRef<HTMLDialogElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [showCom, setShowCom] = useState(false);
  const [solo, setSolo] = useState(false);
  const [view, setView] = useState<Angle | undefined>("overview");
  const part = b.parts.find(p => p.id === selected);
  const fixedName = selected?.startsWith("wheel") ? t("builder.wheel") :
    selected?.startsWith("drive") ? t(b.driveMotor === "large" ? "robot.motorLarge" : "robot.motorMedium") :
    selected === "caster" ? t(b.caster === "ball" ? "robot.ball" : "robot.skid") : "";
  const label = selectedName || fixedName;
  if (solo && !label) setSolo(false);
  const focus = solo && label ? selected : null;
  const singleBeam = !!focus && part?.kind === "beam";
    const number = part?.catalogId ? CATALOG_BY_ID[part.catalogId]?.num :
    selected?.startsWith("drive") ? CATALOG_BY_ID[b.driveMotor === "large" ? "motorL" : "motorM"].num : "";
  const [refit, setRefit] = useState(0);
  const changeAngle = (next?: Angle) => {
    setView(next);
    setRefit((n) => n + 1);
  };
  const isolate = (value: boolean) => {
    setSolo(value);
    setMoving(false);
    setView("overview");
  };
  const startBuilding = () => {
    setSolo(false);
    setMoving(true);
    if (controls.current && Math.abs(Math.cos(controls.current.getPolarAngle())) < 0.1) changeAngle("overview");
  };
  const toggleSize = () => {
    const el = viewer.current!;
    el.close();
    if (expanded) el.show();
    else el.showModal();
    setExpanded(!expanded);
  };
  const pick = (e: ThreeEvent<MouseEvent>, id: string) => {
    e.stopPropagation();
    if (e.delta < 5 && !focus) onSelect(id);
  };
  const boxes = useMemo(() => {
    const real = placedParts(b, (p) => partZ(p, b)).map((p) => {
      const size = apply(p.rot.map(Math.abs) as M3, PART_GEO[p.geo].size);
      return { id: p.id, box: new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(...p.pos), new THREE.Vector3(...size)) };
    });
    const ghosts = b.parts.filter((p) => !geoOf(p)).map((p) => {
      const s = boxOf(p);
      return { id: p.id, box: new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(p.y, partZ(p, b) + s.h / 2, -p.x), new THREE.Vector3(s.wid, s.h, s.len)) };
    });
    return [...real, ...ghosts].filter((x) => !focus || x.id === focus).map((x) => x.box);
  }, [b, focus]);
  const stats = useMemo(() => buildStats(b), [b]);

  const drag = useRef<null | { pointerId: number; id: string; plane: THREE.Plane; dx: number; dy: number; x: number; y: number }>(null);
  const onDown = (e: ThreeEvent<PointerEvent>, id: string) => {
    const p = b.parts.find((q) => q.id === id);
    if (!moving || focus || !p || e.button !== 0 || !e.isPrimary) return;
    e.stopPropagation();
    onSelect(id);
    // A horizontal drag plane is edge-on in the four side views.
    if (Math.abs(e.camera.getWorldDirection(new THREE.Vector3()).y) < 0.1) return;
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -e.point.y);
    drag.current = { pointerId: e.pointerId, id, plane, dx: -e.point.z - p.x, dy: e.point.x - p.y, x: p.x, y: p.y };
    (e.target as Element).setPointerCapture(e.pointerId);
    if (controls.current) controls.current.enabled = false;
  };
  const onMove = (e: ThreeEvent<PointerEvent>) => {
    const d = drag.current;
    if (!d || d.pointerId !== e.pointerId) return;
    e.stopPropagation();
    const hit = new THREE.Vector3();
    if (Math.abs(e.ray.direction.y) < 0.04 || !e.ray.intersectPlane(d.plane, hit)) return;
    const step = (from: number, to: number) => from + Math.round((Math.max(-240, Math.min(240, to)) - from) / STEP) * STEP;
    const x = step(d.x, -hit.z - d.dx), y = step(d.y, hit.x - d.dy);
    onChange({ ...b, parts: b.parts.map((q) => (q.id === d.id ? { ...q, x, y } : q)) });
  };
  const onUp = (e: ThreeEvent<PointerEvent>) => {
    if (drag.current?.pointerId !== e.pointerId) return;
    (e.target as Element).releasePointerCapture(e.pointerId);
    drag.current = null;
    if (controls.current) controls.current.enabled = true;
  };

  const motor = CATALOG_BY_ID[b.driveMotor === "large" ? "motorL" : "motorM"];
  const dimension = part ? boxOf({ ...part, h: partHeight(part) }) : selected?.startsWith("drive") ? { len: motor.len, wid: motor.wid, h: motor.h } : null;
  const sizeLabel = expanded ? t("builder.collapse") : t("builder.expand");
  return (
    <dialog open ref={viewer} className="robot-viewer" aria-label={t("builder.title")}
      onCancel={e => { e.preventDefault(); toggleSize(); }}>
      <div className="viewer-tools">
        <div className="seg" role="group" aria-label={t("builder.mode")}>
          <button type="button" aria-pressed={!moving} onClick={() => setMoving(false)}>
            <Rotate3D size={16} /> {t("builder.inspect")}
          </button>
          <button type="button" aria-pressed={moving} onClick={startBuilding}>
            <Move size={15} /> {t("builder.edit")}
          </button>
        </div>
        <label className="viewer-angle">
          <Box size={15} />
          <select aria-label={t("builder.angle")} value={view ?? ""} onChange={e => changeAngle(e.target.value as Angle)}>
            <option value="" disabled>{t("builder.free")}</option>
            {(Object.keys(directions) as Angle[]).map(key => (
              <option key={key} value={key}>{t(`builder.angle.${key}`)}</option>
            ))}
          </select>
          <ChevronDown size={14} />
        </label>
        <button type="button" className="icon-btn" title={sizeLabel} aria-label={sizeLabel} onClick={toggleSize}>
          {expanded ? <Shrink size={18} /> : <Expand size={18} />}
        </button>
      </div>
      <div className="viewer-scene" data-moving={moving}
        onPointerCancel={() => { drag.current = null; if (controls.current) controls.current.enabled = true; }}>
        <Canvas
          frameloop="demand"
          shadows="soft"
          dpr={[1, 2]}
          gl={{ alpha: true, antialias: true, toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 0.95 }}
          camera={{ position: [210, 190, 250], fov: 32, near: 1, far: 10000 }}
          onPointerMissed={() => { if (!focus) { setSolo(false); onSelect(null); } }}
          style={{ touchAction: "none", background: "transparent" }}
        >
          <Studio />
          {!focus && <Floor>
            <Grid
              args={[800, 800]}
              position={[0, -0.3, 0]}
              cellSize={8}
              cellThickness={0.5}
              cellColor={dark ? "#24403d" : "#c9d2cf"}
              sectionSize={40}
              sectionThickness={0.9}
              sectionColor={dark ? "#35605a" : "#a9b8b3"}
              fadeDistance={900}
              fadeStrength={1.5}
              infiniteGrid
            />
            <ContactShadows position={[0, 0.05, 0]} scale={640} resolution={512} blur={1.6} far={120} opacity={dark ? 0.7 : 0.5} color="#0b1413" />
            {/* forward arrow on the floor */}
            <mesh position={[0, 0.4, -(stats.axleToFrontMm + 22)]} rotation={[-Math.PI / 2, 0, 0]}>
              <shapeGeometry args={[ARROW]} />
              <meshBasicMaterial color={ACCENT} />
            </mesh>
          </Floor>}
          <RobotModel build={b} only={focus} selected={selected} accent={ACCENT} onPick={pick} onDown={onDown} onMove={onMove} onUp={onUp} />
          {/* centre of mass */}
          {showCom && !focus && <group position={[stats.com.y, stats.com.z, -stats.com.x]}>
            <mesh>
              <sphereGeometry args={[6, 20, 14]} />
              <meshBasicMaterial color={ACCENT} depthTest={false} transparent opacity={0.95} />
            </mesh>
            <mesh position={[0, -stats.com.z / 2, 0]}>
              <cylinderGeometry args={[0.8, 0.8, stats.com.z, 6]} />
              <meshBasicMaterial color={ACCENT} depthTest={false} transparent opacity={0.5} />
            </mesh>
          </group>}
          <RobotCamera controls={controls} boxes={boxes} fitKey={`${focus}|${refit}|${b.parts.length}|${b.wheelDiameterMm}|${b.driveMotor}`} beam={singleBeam} angle={view} onOrbit={() => setView(undefined)} />
        </Canvas>
        <div className="viewer-zoom">
          <button type="button" className="icon-btn" title={t("builder.zoomIn")} aria-label={t("builder.zoomIn")} onClick={() => zoom(controls.current, 0.8)}><Plus size={18} /></button>
          <button type="button" className="icon-btn" title={t("builder.zoomOut")} aria-label={t("builder.zoomOut")} onClick={() => zoom(controls.current, 1.25)}><Minus size={18} /></button>
          <button type="button" className="icon-btn" title={t("builder.resetView")} aria-label={t("builder.resetView")} onClick={() => changeAngle("overview")}><Scan size={18} /></button>
          {!focus && <button type="button" className="icon-btn" title={t("builder.com")} aria-label={t("builder.com")} aria-pressed={showCom} onClick={() => setShowCom(!showCom)}><Crosshair size={17} /></button>}
        </div>
      </div>
      <div className="viewer-info">
        {label ? (
          <>
            <div>
              <strong>{label}</strong>
              <div className="tiny muted num">
                {number && `#${number} · `}
                {dimension ? `${dimension.len} × ${dimension.wid} × ${dimension.h} ${t("unit.mm")}`
                  : selected?.startsWith("wheel") ? `Ø ${b.wheelDiameterMm} ${t("unit.mm")}` : "40 × 24 mm"}
              </div>
            </div>
            <button type="button" className="btn sm" onClick={() => isolate(!focus)}>
              {focus ? <Undo2 size={16} /> : <Focus size={16} />}
              {focus ? t("builder.whole") : t("builder.solo")}
            </button>
          </>
        ) : (
          <span className="small">{moving ? t("builder.hintMove") : t("builder.hint3d")}</span>
        )}
      </div>
    </dialog>
  );
}
