// Photo-like pictures of the robot from above, used on the field and in the top view of the builder.
import { ACESFilmicToneMapping, Box3, DirectionalLight, Group, Mesh, OrthographicCamera, PMREMGenerator, Quaternion, Scene, Vector3, WebGLRenderer } from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { matrixOf } from "./math";
import { loadPart } from "./partMesh";
import { material } from "./materials";
import { PIN_BLACK } from "../../robot/paint";
import type { Pin, Placed } from "../../robot/pose";

/** x/y/w/h in robot millimetres: x forward (right in the picture), y robot right (down) */
export interface TopImage { url: string; x: number; y: number; w: number; h: number }

let stage: { renderer: WebGLRenderer; scene: Scene } | null = null;
let idle: ReturnType<typeof setTimeout> | undefined;
function getStage() {
  clearTimeout(idle);
  // browsers allow only a few WebGL contexts, so give this one back when it is not needed
  idle = setTimeout(() => {
    stage?.renderer.dispose();
    stage?.renderer.forceContextLoss();
    stage = null;
  }, 4000);
  if (stage) return stage;
  const renderer = new WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
  renderer.toneMapping = ACESFilmicToneMapping;
  const scene = new Scene();
  scene.environment = new PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.75;
  const sun = new DirectionalLight("#fff", 1.6);
  sun.position.set(-140, 400, 120);
  scene.add(sun);
  return (stage = { renderer, scene });
}

async function render(parts: (Placed & { color: string })[], pins: Pin[], pxPerMm: number): Promise<TopImage> {
  const meshes = await Promise.all(parts.map((p) => loadPart(p.geo)));
  const pin = pins.length ? await loadPart("pin2") : null;
  const { renderer, scene } = getStage();
  const robot = new Group();
  parts.forEach((p, i) => {
    const m = new Mesh(meshes[i].geometry, meshes[i].codes.map((c) => material(c, p.color)));
    m.position.set(...p.pos);
    m.quaternion.setFromRotationMatrix(matrixOf(p.rot));
    if (p.scale) m.scale.set(...p.scale);
    robot.add(m);
  });
  if (pin) for (const p of pins) {
    const m = new Mesh(pin.geometry, pin.codes.map((c) => material(c, PIN_BLACK)));
    m.position.set(...p.pos);
    m.quaternion.copy(new Quaternion().setFromUnitVectors(new Vector3(1, 0, 0), new Vector3(...p.dir)));
    robot.add(m);
  }
  scene.add(robot);
  robot.updateMatrixWorld(true);
  const box = new Box3().setFromObject(robot).expandByScalar(1);
  const w = box.max.z - box.min.z, h = box.max.x - box.min.x;
  const cam = new OrthographicCamera(-w / 2, w / 2, h / 2, -h / 2, 1, 2000);
  cam.up.set(-1, 0, 0);
  cam.position.set((box.min.x + box.max.x) / 2, 1000, (box.min.z + box.max.z) / 2);
  cam.lookAt(cam.position.x, 0, cam.position.z);
  renderer.setSize(Math.ceil(w * pxPerMm), Math.ceil(h * pxPerMm), false);
  renderer.render(scene, cam);
  const url = renderer.domElement.toDataURL("image/png");
  scene.remove(robot);
  return { url, x: -box.max.z, y: box.min.x, w, h };
}

const cache = new Map<string, Promise<TopImage>>();
export function topImage(parts: (Placed & { color: string })[], pins: Pin[] = [], pxPerMm = 3): Promise<TopImage> {
  const key = pxPerMm + JSON.stringify(parts.map((p) => [p.geo, p.pos, p.rot, p.color, p.scale]));
  let hit = cache.get(key);
  if (!hit) {
    if (cache.size > 200) cache.clear();
    cache.set(key, (hit = render(parts, pins, pxPerMm)));
    hit.catch(() => cache.delete(key));
  }
  return hit;
}

const thumbs = new Map<string, Promise<string>>();
/** Small product picture of one part, seen from the front left and above. */
export function thumbnail(geo: string, color: string): Promise<string> {
  const key = geo + color;
  let hit = thumbs.get(key);
  if (!hit) {
    hit = loadPart(geo).then((part) => {
      const { renderer, scene } = getStage();
      const mesh = new Mesh(part.geometry, part.codes.map((c) => material(c, color)));
      scene.add(mesh);
      const box = new Box3().setFromObject(mesh);
      const mid = box.getCenter(new Vector3());
      const cam = new OrthographicCamera(-1, 1, 1, -1, 1, 2000);
      cam.position.copy(mid).add(new Vector3(-1, 0.75, 0.62).multiplyScalar(500));
      cam.lookAt(mid);
      cam.updateMatrixWorld();
      let x = 0, y = 0;
      for (const a of [box.min.x, box.max.x]) for (const b of [box.min.y, box.max.y]) for (const c of [box.min.z, box.max.z]) {
        const v = new Vector3(a, b, c).applyMatrix4(cam.matrixWorldInverse);
        x = Math.max(x, Math.abs(v.x));
        y = Math.max(y, Math.abs(v.y));
      }
      // small parts stay visibly small next to long beams
      const half = Math.max(x, y * 1.4, 16) * 1.04;
      cam.left = -half;
      cam.right = half;
      cam.top = half / 1.4;
      cam.bottom = -half / 1.4;
      cam.updateProjectionMatrix();
      renderer.setSize(168, 120, false);
      renderer.render(scene, cam);
      scene.remove(mesh);
      return renderer.domElement.toDataURL("image/png");
    });
    thumbs.set(key, hit);
    hit.catch(() => thumbs.delete(key));
  }
  return hit;
}
