// Product-photo lighting made on the fly, nothing to download.
import { Environment, Lightformer } from "@react-three/drei";

export default function Studio({ shadow = 1024, reach = 260 }: { shadow?: number; reach?: number }) {
  return (
    <>
      <Environment resolution={256} frames={1}>
        <color attach="background" args={["#5d6466"]} />
        <Lightformer form="rect" intensity={3.2} position={[0, 6, 0]} scale={[9, 7, 1]} rotation={[Math.PI / 2, 0, 0]} />
        <Lightformer form="rect" intensity={2.4} position={[-7, 2.4, 3]} scale={[1.6, 6, 1]} rotation={[0, Math.PI / 2, 0]} />
        <Lightformer form="rect" intensity={1.6} position={[7, 2, -2]} scale={[3, 5, 1]} rotation={[0, -Math.PI / 2, 0]} color="#ffe2cc" />
        <Lightformer form="rect" intensity={1.2} position={[0, 1.5, -8]} scale={[8, 2, 1]} />
        <Lightformer form="rect" intensity={0.5} position={[0, -6, 0]} scale={[10, 10, 1]} rotation={[-Math.PI / 2, 0, 0]} color="#c9b8a8" />
      </Environment>
      <directionalLight position={[190, 420, 210]} intensity={1.7} castShadow
        shadow-mapSize={[shadow, shadow]} shadow-bias={-0.0006} shadow-normalBias={0.5} shadow-radius={5}
        shadow-camera-left={-reach} shadow-camera-right={reach} shadow-camera-top={reach} shadow-camera-bottom={-reach} shadow-camera-near={50} shadow-camera-far={1200} />
    </>
  );
}
