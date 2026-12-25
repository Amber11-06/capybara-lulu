import { Suspense, useEffect, useLayoutEffect, useMemo } from "react";
import { Canvas, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { LuluModel, preloadLulu } from "./PetModel";
import { luluTheme } from "./petTheme";

export { preloadLulu };

function createShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const context = canvas.getContext("2d")!;
  const gradient = context.createRadialGradient(128, 128, 2, 128, 128, 124);
  gradient.addColorStop(0, "rgba(255,255,255,0.95)");
  gradient.addColorStop(0.42, "rgba(255,255,255,0.6)");
  gradient.addColorStop(0.78, "rgba(255,255,255,0.18)");
  gradient.addColorStop(1, "rgba(255,255,255,0)");
  context.fillStyle = gradient;
  context.fillRect(0, 0, 256, 256);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.NoColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function CameraRig() {
  const camera = useThree((state) => state.camera);
  useLayoutEffect(() => {
    camera.position.set(0, 2.05, 8.35);
    camera.lookAt(0, 2.05, 0);
    if (camera instanceof THREE.PerspectiveCamera) {
      camera.fov = 30;
      camera.near = 0.1;
      camera.far = 60;
      camera.updateProjectionMatrix();
    }
  }, [camera]);
  return null;
}

/** PBR + 可配置色调映射（默认 Neutral，保住参考图的黄橙）；透明窗口保留 alpha 背景。 */
function RenderSettings() {
  const gl = useThree((state) => state.gl);
  useLayoutEffect(() => {
    gl.toneMapping =
      luluTheme.light.toneMapping === "aces"
        ? THREE.ACESFilmicToneMapping
        : THREE.NeutralToneMapping;
    gl.toneMappingExposure = luluTheme.light.exposure;
    gl.outputColorSpace = THREE.SRGBColorSpace;
  }, [gl]);
  return null;
}

function DemandTicker({ enabled, fps = 15 }: { enabled: boolean; fps?: number }) {
  const invalidate = useThree((state) => state.invalidate);
  useEffect(() => {
    if (!enabled) return;
    const timer = window.setInterval(() => invalidate(), 1000 / fps);
    return () => window.clearInterval(timer);
  }, [enabled, fps, invalidate]);
  return null;
}

function SceneContent({ frameloop }: { frameloop: "always" | "demand" | "paused" }) {
  const shadowTexture = useMemo(() => createShadowTexture(), []);
  const light = luluTheme.light;
  const shadow = luluTheme.shadow;

  return (
    <>
      <CameraRig />
      <RenderSettings />
      <hemisphereLight args={[light.hemisphereSky, light.hemisphereGround, light.hemisphereIntensity]} />
      <directionalLight
        position={light.keyPosition}
        intensity={light.keyIntensity}
        color={light.keyColor}
      />
      <directionalLight
        position={light.fillPosition}
        intensity={light.fillIntensity}
        color={light.fillColor}
      />
      <directionalLight
        position={light.rimPosition}
        intensity={light.rimIntensity}
        color={light.rimColor}
      />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, shadow.y, shadow.z]}>
        <planeGeometry args={[shadow.width, shadow.depth]} />
        <meshBasicMaterial
          map={shadowTexture}
          color={shadow.color}
          transparent
          opacity={shadow.opacity}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>
      <LuluModel />
      <DemandTicker enabled={frameloop === "demand"} fps={15} />
    </>
  );
}

export function PetScene({ frameloop }: { frameloop: "always" | "demand" | "paused" }) {
  return (
    <Canvas
      className="pet-canvas"
      dpr={[1, 1.5]}
      gl={{ alpha: true, antialias: true, premultipliedAlpha: true }}
      camera={{ fov: 30, near: 0.1, far: 60, position: [0, 2.05, 8.35] }}
      frameloop={frameloop === "paused" ? "demand" : frameloop}
      style={{
        background: "transparent",
        filter: `saturate(${luluTheme.light.saturation})`,
      }}
    >
      <Suspense fallback={null}>
        <SceneContent frameloop={frameloop} />
      </Suspense>
    </Canvas>
  );
}
