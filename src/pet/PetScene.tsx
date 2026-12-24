import { Suspense, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import * as THREE from "three";
import { effectivePetMood, usePetStore } from "@/store/petStore";

const MODEL_URL = "/models/capybara-lulu.glb";
const OUTLINE_COLOR = "#6d4825";
const HIDDEN_BY_DEFAULT = new Set(["ClosedEyeL", "ClosedEyeR", "HappyEyeL", "HappyEyeR"]);
const NO_OUTLINE = /(Eye|Sclera|Iris|Pupil|Glint|Mouth|Blush|ClosedEye|HappyEye)/;

useGLTF.preload(MODEL_URL);

interface Rig {
  head: THREE.Object3D;
  earL: THREE.Object3D;
  earR: THREE.Object3D;
  armL: THREE.Object3D;
  armR: THREE.Object3D;
  legL: THREE.Object3D;
  legR: THREE.Object3D;
  hat: THREE.Object3D;
  eyeL: THREE.Object3D;
  eyeR: THREE.Object3D;
  closedL: THREE.Object3D;
  closedR: THREE.Object3D;
  happyL: THREE.Object3D;
  happyR: THREE.Object3D;
  pupilL: THREE.Object3D;
  pupilR: THREE.Object3D;
  mouth: THREE.Object3D;
  base: {
    earLZ: number;
    earRZ: number;
    armLZ: number;
    armRZ: number;
    hatZ: number;
    hatX: number;
    hatY: number;
    pupilLX: number;
    pupilLY: number;
    pupilRX: number;
    pupilRY: number;
    pupilLZ: number;
    pupilRZ: number;
  };
}

function createGradientMap(): THREE.DataTexture {
  const steps = new Uint8Array([58, 135, 255]);
  const texture = new THREE.DataTexture(steps, steps.length, 1, THREE.RedFormat);
  texture.minFilter = THREE.NearestFilter;
  texture.magFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}

function createShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const context = canvas.getContext("2d")!;
  const gradient = context.createRadialGradient(64, 64, 2, 64, 64, 62);
  gradient.addColorStop(0, "rgba(90,58,28,0.32)");
  gradient.addColorStop(0.55, "rgba(90,58,28,0.14)");
  gradient.addColorStop(1, "rgba(90,58,28,0)");
  context.fillStyle = gradient;
  context.fillRect(0, 0, 128, 128);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function prepareScene(source: THREE.Group): { model: THREE.Group; rig: Rig } {
  const model = source.clone(true);
  const gradientMap = createGradientMap();
  const outlineMaterial = new THREE.MeshBasicMaterial({
    color: OUTLINE_COLOR,
    side: THREE.BackSide,
  });

  const meshes: THREE.Mesh[] = [];
  model.traverse((node) => {
    if (HIDDEN_BY_DEFAULT.has(node.name)) node.visible = false;
    if (!(node as THREE.Mesh).isMesh) return;
    meshes.push(node as THREE.Mesh);
  });
  for (const mesh of meshes) {
    if (mesh.name.endsWith("__outline")) continue;
    const sourceMaterial = mesh.material as THREE.MeshStandardMaterial;
    const materialName = mesh.name;
    const isBlush = materialName.startsWith("Blush");
    const toon = new THREE.MeshToonMaterial({
      color: sourceMaterial.color?.clone() ?? new THREE.Color("#ffffff"),
      gradientMap,
      transparent: isBlush,
      opacity: isBlush ? 0.74 : 1,
      depthWrite: !isBlush,
    });
    mesh.material = toon;
    if (!NO_OUTLINE.test(mesh.name)) {
      const outline = new THREE.Mesh(mesh.geometry, outlineMaterial);
      outline.scale.setScalar(1.045);
      outline.name = `${mesh.name}__outline`;
      outline.renderOrder = -1;
      mesh.add(outline);
    }
  }

  const find = (name: string): THREE.Object3D => {
    const node = model.getObjectByName(name);
    if (!node) throw new Error(`GLB 缺少节点：${name}`);
    return node;
  };
  const rig: Rig = {
    head: find("Head"),
    earL: find("EarL"),
    earR: find("EarR"),
    armL: find("ArmL"),
    armR: find("ArmR"),
    legL: find("LegL"),
    legR: find("LegR"),
    hat: find("Hat"),
    eyeL: find("EyeL"),
    eyeR: find("EyeR"),
    closedL: find("ClosedEyeL"),
    closedR: find("ClosedEyeR"),
    happyL: find("HappyEyeL"),
    happyR: find("HappyEyeR"),
    pupilL: find("PupilL"),
    pupilR: find("PupilR"),
    mouth: find("Mouth"),
    base: {
      earLZ: find("EarL").rotation.z,
      earRZ: find("EarR").rotation.z,
      armLZ: find("ArmL").rotation.z,
      armRZ: find("ArmR").rotation.z,
      hatZ: find("Hat").rotation.z,
      hatX: find("Hat").rotation.x,
      hatY: find("Hat").position.y,
      pupilLX: find("PupilL").position.x,
      pupilLY: find("PupilL").position.y,
      pupilRX: find("PupilR").position.x,
      pupilRY: find("PupilR").position.y,
      pupilLZ: find("PupilL").position.z,
      pupilRZ: find("PupilR").position.z,
    },
  };
  return { model, rig };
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

function DemandTicker({ enabled, fps = 15 }: { enabled: boolean; fps?: number }) {
  const invalidate = useThree((state) => state.invalidate);
  useEffect(() => {
    if (!enabled) return;
    const timer = window.setInterval(() => invalidate(), 1000 / fps);
    return () => window.clearInterval(timer);
  }, [enabled, fps, invalidate]);
  return null;
}

function LuluModel({
  model,
  rig,
}: {
  model: THREE.Group;
  rig: Rig;
}) {
  const rootRef = useRef<THREE.Group>(null);
  const blinkRef = useRef({ next: performance.now() + 1800, until: 0 });

  useFrame((state, rawDelta) => {
    const root = rootRef.current;
    if (!root) return;
    const delta = Math.min(rawDelta, 0.12);
    const nowMs = performance.now();
    const time = nowMs / 1000;
    const store = usePetStore.getState();
    const mood = effectivePetMood(store, nowMs);
    const transient = store.transient && store.transient.until > nowMs ? store.transient : null;
    const p = transient
      ? THREE.MathUtils.clamp((nowMs - transient.startedAt) / transient.duration, 0, 1)
      : 0;
    const env = transient ? Math.sin(Math.PI * p) : 0;

    // Blink scheduler
    if (mood !== "sleep" && mood !== "petted" && mood !== "celebrate") {
      if (nowMs > blinkRef.current.next) {
        blinkRef.current.until = nowMs + 115;
        blinkRef.current.next = nowMs + 2300 + Math.random() * 3400;
      }
    }
    let lidMode: "open" | "closed" | "happy" = "open";
    if (nowMs < blinkRef.current.until) lidMode = "closed";

    let rootY = 0;
    let rootRotX = 0;
    let rootRotY = 0;
    let rootRotZ = 0;
    let rootScaleX = 1;
    let rootScaleY = 1;
    let rootScaleZ = 1;
    let headRx = 0;
    let headRy = 0;
    let headRz = 0;
    let earOut = 0;
    let armLOut = 0;
    let armROut = 0;
    let armUp = 0;
    let armWave = 0;
    let legSwing = 0;
    let legLOut = 0;
    let legROut = 0;
    let hatZ = 0;
    let hatX = 0;
    let hatY = 0;
    let eyeDroop = 1;
    let eyeScale = 1;
    let mouthScale = 1;
    let pupilX = 0;
    let pupilY = 0;

    const lookX = store.cursorInside ? THREE.MathUtils.clamp((store.cursorX - 160) / 160, -1, 1) : 0;
    const lookY = store.cursorInside ? THREE.MathUtils.clamp((218 - store.cursorY) / 190, -1, 1) : 0;
    const lookActive = mood === "idle" || mood === "focus";
    if (lookActive) {
      pupilX = lookX * 0.028;
      pupilY = lookY * 0.02;
      headRy += lookX * 0.045;
      headRx += -lookY * 0.028;
    }

    // Shared breathing
    const breathe = Math.sin(time * 2.1);
    rootScaleY = 1 + breathe * 0.006;
    rootScaleX = 1 - breathe * 0.002;
    rootScaleZ = 1 - breathe * 0.002;
    rootY += breathe * 0.005;

    switch (mood) {
      case "idle": {
        headRx += Math.sin(time * 1.25) * 0.014;
        headRz += Math.sin(time * 0.8 + 0.6) * 0.018;
        const earTwitch = Math.pow(Math.max(0, Math.sin(time * 0.65 + 0.4)), 18) * 0.45;
        earOut -= earTwitch;
        armLOut += Math.sin(time * 1.1) * 0.018;
        armROut -= Math.sin(time * 1.1) * 0.018;
        hatZ += Math.sin(time * 1.05 + 0.4) * 0.018;
        break;
      }
      case "focus": {
        rootY -= 0.015;
        headRx += 0.085 + Math.sin(time * 3.1) * 0.012;
        headRy += Math.sin(time * 1.4) * 0.018;
        armLOut += 0.08;
        armROut -= 0.08;
        eyeDroop = 0.9;
        hatZ += Math.sin(time * 3.1) * 0.028;
        mouthScale = 0.92;
        break;
      }
      case "paused": {
        rootY -= 0.035;
        headRx += 0.12;
        headRz += 0.04;
        earOut += 0.12;
        armLOut -= 0.08;
        armROut += 0.08;
        eyeDroop = 0.6;
        mouthScale = 0.8;
        hatX += 0.05;
        break;
      }
      case "sleep": {
        rootY -= 0.045;
        rootScaleY = 1 + Math.sin(time * 1.1) * 0.012;
        headRx += 0.15;
        headRz += 0.11;
        earOut += 0.14;
        armLOut -= 0.12;
        armROut += 0.12;
        lidMode = "closed";
        mouthScale = 0.74;
        hatX += 0.06;
        break;
      }
      case "dragged": {
        const swing = Math.sin(time * 5.2);
        const swing2 = Math.sin(time * 5.2 + 0.7);
        rootY += 0.1 + Math.sin(time * 2.2) * 0.012;
        rootRotZ = Math.sin(time * 4.8) * 0.12;
        rootRotX = -0.04;
        rootRotY = Math.sin(time * 2.4) * 0.05;
        headRz = -rootRotZ * 0.55;
        headRx = -0.03;
        armUp = 0.65;
        armWave = swing * 0.16;
        legSwing = swing2 * 0.4;
        legLOut = 0.16;
        legROut = -0.16;
        earOut -= 0.1;
        hatZ += swing * 0.08;
        mouthScale = 0.85;
        break;
      }
      case "petted": {
        lidMode = "happy";
        rootY += env * 0.035 + Math.sin(p * Math.PI * 2) * 0.008;
        rootRotZ = Math.sin(p * Math.PI * 2) * 0.035;
        headRz += env * 0.1;
        headRx += env * 0.02;
        earOut -= env * 0.1;
        armUp = env * 0.32;
        armWave = Math.sin(p * Math.PI * 4) * 0.08;
        mouthScale = 1 + env * 0.18;
        hatZ += Math.sin(p * Math.PI * 2) * 0.05;
        break;
      }
      case "remind": {
        const hop = Math.abs(Math.sin(Math.PI * p * 2)) * (1 - p * 0.25);
        rootY += 0.22 * hop;
        rootRotZ = Math.sin(p * Math.PI * 4) * 0.03;
        rootRotY = Math.sin(p * Math.PI * 2) * 0.05;
        headRz = Math.sin(p * Math.PI * 6) * 0.06;
        earOut -= 0.12 * env;
        armUp = env * 1.0;
        armWave = Math.sin(p * Math.PI * 6) * 0.24;
        hatZ = Math.sin(p * Math.PI * 4) * 0.1;
        eyeScale = 1.04;
        mouthScale = 1.14;
        break;
      }
      case "celebrate": {
        const hop = Math.abs(Math.sin(Math.PI * p * 2.5)) * (1 - p * 0.15);
        rootY += 0.3 * hop;
        rootRotY = Math.sin(p * Math.PI * 3) * 0.34;
        rootRotZ = Math.sin(p * Math.PI * 5) * 0.04;
        lidMode = "happy";
        earOut -= 0.12 * env;
        armUp = env * 0.95;
        armWave = Math.sin(p * Math.PI * 8) * 0.26;
        headRz = Math.sin(p * Math.PI * 4) * 0.07;
        hatZ = Math.sin(p * Math.PI * 5) * 0.12;
        mouthScale = 1.2;
        break;
      }
    }

    const damp = THREE.MathUtils.damp;
    root.position.y = damp(root.position.y, rootY, 16, delta);
    root.rotation.x = damp(root.rotation.x, rootRotX, 14, delta);
    root.rotation.y = damp(root.rotation.y, rootRotY, 14, delta);
    root.rotation.z = damp(root.rotation.z, rootRotZ, 14, delta);
    root.scale.x = damp(root.scale.x, rootScaleX, 10, delta);
    root.scale.y = damp(root.scale.y, rootScaleY, 10, delta);
    root.scale.z = damp(root.scale.z, rootScaleZ, 10, delta);

    rig.head.rotation.x = damp(rig.head.rotation.x, headRx, 12, delta);
    rig.head.rotation.y = damp(rig.head.rotation.y, headRy, 12, delta);
    rig.head.rotation.z = damp(rig.head.rotation.z, headRz, 12, delta);
    rig.earL.rotation.z = damp(rig.earL.rotation.z, rig.base.earLZ + earOut, 12, delta);
    rig.earR.rotation.z = damp(rig.earR.rotation.z, rig.base.earRZ - earOut, 12, delta);
    rig.armL.rotation.z = damp(
      rig.armL.rotation.z,
      rig.base.armLZ - armUp * 2.05 - armWave + armLOut,
      12,
      delta,
    );
    rig.armR.rotation.z = damp(
      rig.armR.rotation.z,
      rig.base.armRZ + armUp * 2.05 + armWave + armROut,
      12,
      delta,
    );
    rig.legL.rotation.x = damp(rig.legL.rotation.x, legSwing, 12, delta);
    rig.legR.rotation.x = damp(rig.legR.rotation.x, -legSwing, 12, delta);
    rig.legL.rotation.z = damp(rig.legL.rotation.z, legLOut, 12, delta);
    rig.legR.rotation.z = damp(rig.legR.rotation.z, legROut, 12, delta);
    rig.hat.rotation.z = damp(rig.hat.rotation.z, rig.base.hatZ + hatZ, 12, delta);
    rig.hat.rotation.x = damp(rig.hat.rotation.x, rig.base.hatX + hatX, 12, delta);
    rig.hat.position.y = damp(rig.hat.position.y, rig.base.hatY + hatY, 12, delta);

    rig.eyeL.scale.y = damp(rig.eyeL.scale.y, eyeDroop * eyeScale, 14, delta);
    rig.eyeR.scale.y = damp(rig.eyeR.scale.y, eyeDroop * eyeScale, 14, delta);
    rig.eyeL.scale.x = damp(rig.eyeL.scale.x, eyeScale, 14, delta);
    rig.eyeR.scale.x = damp(rig.eyeR.scale.x, eyeScale, 14, delta);
    rig.pupilL.position.set(
      rig.base.pupilLX + pupilX,
      rig.base.pupilLY + pupilY,
      rig.base.pupilLZ,
    );
    rig.pupilR.position.set(
      rig.base.pupilRX + pupilX,
      rig.base.pupilRY + pupilY,
      rig.base.pupilRZ,
    );
    rig.mouth.scale.x = damp(rig.mouth.scale.x, mouthScale, 12, delta);
    rig.mouth.scale.y = damp(rig.mouth.scale.y, mouthScale, 12, delta);

    const happy = lidMode === "happy";
    const closed = lidMode === "closed";
    rig.eyeL.visible = !happy && !closed;
    rig.eyeR.visible = !happy && !closed;
    rig.happyL.visible = happy;
    rig.happyR.visible = happy;
    rig.closedL.visible = closed;
    rig.closedR.visible = closed;
  });

  return (
    <group ref={rootRef}>
      <primitive object={model} />
    </group>
  );
}

function SceneContent({ frameloop }: { frameloop: "always" | "demand" | "paused" }) {
  const gltf = useGLTF(MODEL_URL);
  const prepared = useMemo(() => prepareScene(gltf.scene), [gltf.scene]);
  const shadowTexture = useMemo(() => createShadowTexture(), []);

  return (
    <>
      <CameraRig />
      <ambientLight intensity={1.9} color="#fff9f1" />
      <directionalLight position={[3.4, 5.2, 5.5]} intensity={2.8} color="#fff9ef" />
      <directionalLight position={[-4, 2, 2]} intensity={0.8} color="#ffe7c8" />
      <directionalLight position={[0, 3, -4]} intensity={0.55} color="#ffffff" />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.012, 0.03]}>
        <planeGeometry args={[2.75, 1.5]} />
        <meshBasicMaterial map={shadowTexture} transparent depthWrite={false} opacity={0.95} />
      </mesh>
      <LuluModel model={prepared.model} rig={prepared.rig} />
      <DemandTicker enabled={frameloop === "demand"} fps={15} />
    </>
  );
}

export function PetScene({ frameloop }: { frameloop: "always" | "demand" | "paused" }) {
  return (
    <Canvas
      className="pet-canvas"
      dpr={[1, 1.5]}
      flat
      gl={{ alpha: true, antialias: true, premultipliedAlpha: true }}
      camera={{ fov: 30, near: 0.1, far: 60, position: [0, 2.05, 8.35] }}
      frameloop={frameloop === "paused" ? "demand" : frameloop}
      style={{ background: "transparent" }}
    >
      <Suspense fallback={null}>
        <SceneContent frameloop={frameloop} />
      </Suspense>
    </Canvas>
  );
}

export function preloadLulu() {
  useGLTF.preload(MODEL_URL);
}
