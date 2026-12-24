import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import * as THREE from "three";
import { effectivePetMood, usePetStore } from "@/store/petStore";
import { createBlinkState, createFollowState, updateLuluPose } from "./petAnimations";
import type { LuluRig } from "./petAnimations";
import { luluTheme } from "./petTheme";

const MODEL_URL = "/models/capybara-lulu.glb";
const HIDDEN_BY_DEFAULT = new Set([
  "ClosedEyeL",
  "ClosedEyeR",
  "HappyEyeL",
  "HappyEyeR",
  "OpenMouth",
  "Teeth",
]);
const KNOWN_CATEGORIES = new Set([
  "body",
  "headSkin",
  "earInner",
  "shorts",
  "orange",
  "leaf",
  "stem",
  "mouth",
  "mouthInside",
  "teeth",
  "eyeLine",
  "eyeRim",
  "eyeWhite",
  "iris",
  "irisLight",
  "pupil",
  "highlight",
  "blush",
  "strap",
  "pouch",
  "pouchGreen",
  "pouchNose",
  "pouchCheek",
]);

useGLTF.preload(MODEL_URL);

interface PreparedModel {
  model: THREE.Group;
  rig: LuluRig;
}

const smoothstep = THREE.MathUtils.smoothstep;

/** 由材质名得到主题里的部件分类：Mat_headSkin -> headSkin。 */
function categoryOf(mesh: THREE.Mesh): string {
  const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
  const name = material?.name ?? "";
  const category = name.replace(/^Mat_/, "");
  if (KNOWN_CATEGORIES.has(category)) return category;

  // 兼容旧/改名后的 GLB 节点名。
  const n = mesh.name;
  if (/^(HeadShape|Torso|ArmShape|LegShape|EarOuter)/.test(n)) return "body";
  if (n.startsWith("Shorts") || n === "WaistBand") return "shorts";
  if (n.startsWith("Orange")) return "orange";
  if (n === "Leaf") return "leaf";
  if (n === "Stem") return "stem";
  if (n.startsWith("Blush")) return "blush";
  if (n.startsWith("Sclera")) return "eyeWhite";
  if (n.startsWith("IrisGlow")) return "irisLight";
  if (n.startsWith("Iris")) return "iris";
  if (n.startsWith("PupilCore")) return "pupil";
  if (n.startsWith("Glint")) return "highlight";
  if (n.startsWith("EyeRim")) return "eyeRim";
  if (n.startsWith("ClosedEye") || n.startsWith("HappyEye") || n === "Mouth") return "eyeLine";
  if (n.startsWith("EarInner")) return "earInner";
  return "body";
}

function radialGradientTexture(size: number, draw: (context: CanvasRenderingContext2D, size: number) => void) {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d")!;
  draw(context, size);
  return new THREE.CanvasTexture(canvas);
}

/** HeadShape 的 UV.x 直接编码鼻吻遮罩；这张横向渐变贴图把遮罩变成 body → 橙色鼻吻。 */
function createHeadTexture(theme: typeof luluTheme) {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 32;
  const context = canvas.getContext("2d")!;
  const gradient = context.createLinearGradient(0, 0, canvas.width, 0);
  gradient.addColorStop(0, theme.colors.body);
  gradient.addColorStop(0.05, theme.colors.body);
  gradient.addColorStop(0.18, theme.colors.muzzle);
  gradient.addColorStop(0.9, theme.colors.muzzle);
  gradient.addColorStop(1, theme.colors.muzzleLight);
  context.fillStyle = gradient;
  context.fillRect(0, 0, canvas.width, canvas.height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.needsUpdate = true;
  return texture;
}

function createBlushAlphaTexture() {
  const texture = radialGradientTexture(256, (context, size) => {
    context.fillStyle = "#000";
    context.fillRect(0, 0, size, size);
    const gradient = context.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size * 0.5);
    gradient.addColorStop(0, "rgba(255,255,255,0.95)");
    gradient.addColorStop(0.55, "rgba(255,255,255,0.55)");
    gradient.addColorStop(1, "rgba(255,255,255,0)");
    context.fillStyle = gradient;
    context.fillRect(0, 0, size, size);
  });
  texture.colorSpace = THREE.NoColorSpace;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.needsUpdate = true;
  return texture;
}

function baseMaterialParameters(theme: typeof luluTheme): THREE.MeshPhysicalMaterialParameters {
  return {
    metalness: theme.material.metalness,
    roughness: theme.material.roughness,
    clearcoat: theme.material.clearcoat,
    clearcoatRoughness: theme.material.clearcoatRoughness,
    sheen: theme.material.sheen,
    sheenColor: new THREE.Color(theme.material.sheenColor),
    sheenRoughness: 0.85,
    specularIntensity: 0.25,
  };
}

function createPartMaterial(
  category: string,
  theme: typeof luluTheme,
  textures: { head: THREE.Texture; blushAlpha: THREE.Texture },
): THREE.Material {
  const base = baseMaterialParameters(theme);
  const colors = theme.colors;
  const eyeParameters = {
    ...base,
    roughness: theme.material.eyeRoughness,
    clearcoat: theme.material.eyeClearcoat,
    clearcoatRoughness: theme.material.eyeClearcoatRoughness,
    sheen: 0,
    specularIntensity: 1,
  };

  switch (category) {
    case "body":
      return new THREE.MeshPhysicalMaterial({
        ...base,
        color: "#ffffff",
        vertexColors: true,
      });
    case "headSkin":
      return new THREE.MeshPhysicalMaterial({
        ...base,
        color: "#ffffff",
        map: textures.head,
      });
    case "earInner":
      return new THREE.MeshPhysicalMaterial({ ...base, color: colors.earInner });
    case "shorts":
      return new THREE.MeshPhysicalMaterial({ ...base, color: colors.shorts });
    case "orange":
      return new THREE.MeshPhysicalMaterial({ ...base, color: colors.orange });
    case "leaf":
      return new THREE.MeshPhysicalMaterial({ ...base, color: colors.leaf });
    case "stem":
      return new THREE.MeshPhysicalMaterial({ ...base, color: colors.stem });
    case "blush":
      return new THREE.MeshPhysicalMaterial({
        ...base,
        color: colors.blush,
        transparent: true,
        opacity: 0.82,
        alphaMap: textures.blushAlpha,
        depthWrite: false,
        clearcoat: 0,
        sheen: 0.1,
      });
    case "mouth":
      return new THREE.MeshPhysicalMaterial({
        ...base,
        color: colors.mouth,
        roughness: 0.82,
        clearcoat: 0.02,
        sheen: 0,
      });
    case "mouthInside":
      return new THREE.MeshPhysicalMaterial({
        ...base,
        color: colors.mouthInside,
        roughness: 0.78,
        clearcoat: 0.02,
        sheen: 0,
      });
    case "teeth":
      return new THREE.MeshPhysicalMaterial({
        ...base,
        color: colors.teeth,
        roughness: 0.34,
        clearcoat: 0.15,
        sheen: 0.1,
      });
    case "eyeLine":
      return new THREE.MeshPhysicalMaterial({
        ...base,
        color: colors.eyeLine,
        roughness: 0.8,
        clearcoat: 0.04,
        sheen: 0,
      });
    case "eyeRim":
      return new THREE.MeshPhysicalMaterial({ ...eyeParameters, color: colors.eyeRim });
    case "eyeWhite":
      return new THREE.MeshPhysicalMaterial({ ...eyeParameters, color: colors.eyeWhite });
    case "iris":
      return new THREE.MeshPhysicalMaterial({ ...eyeParameters, color: colors.iris });
    case "irisLight":
      return new THREE.MeshPhysicalMaterial({ ...eyeParameters, color: colors.irisLight });
    case "pupil":
      return new THREE.MeshPhysicalMaterial({ ...eyeParameters, color: colors.pupil });
    case "highlight":
      return new THREE.MeshPhysicalMaterial({
        ...eyeParameters,
        color: colors.highlight,
        roughness: 0.12,
        clearcoat: 0.85,
        clearcoatRoughness: 0.08,
      });
    case "strap":
      return new THREE.MeshPhysicalMaterial({
        ...base,
        color: colors.strap,
        side: THREE.DoubleSide,
      });
    case "pouch":
      return new THREE.MeshPhysicalMaterial({ ...base, color: colors.pouch });
    case "pouchGreen":
      return new THREE.MeshPhysicalMaterial({ ...base, color: colors.pouchGreen });
    case "pouchNose":
      return new THREE.MeshPhysicalMaterial({ ...base, color: colors.pouchNose });
    case "pouchCheek":
      return new THREE.MeshPhysicalMaterial({ ...base, color: colors.pouchCheek });
    default:
      return new THREE.MeshPhysicalMaterial({ ...base, color: colors.body });
  }
}

/** 给身体材质写入柔和的顶点色：肚子靠前下方更接近 belly 色，其余为 body 色。 */
function paintBodyVertices(mesh: THREE.Mesh, theme: typeof luluTheme) {
  const geometry = mesh.geometry;
  const position = geometry.getAttribute("position");
  if (!position) return;

  const body = new THREE.Color(theme.colors.body);
  const belly = new THREE.Color(theme.colors.belly);
  const colors = new Float32Array(position.count * 3);
  const isTorso = mesh.name === "Torso";

  let centerY = 0;
  let centerZ = 0;
  let halfY = 1;
  let halfZ = 1;
  let vertex = new THREE.Vector3();
  let color = body.clone();

  if (isTorso) {
    mesh.updateWorldMatrix(true, false);
    const box = new THREE.Box3();
    for (let i = 0; i < position.count; i++) {
      vertex.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
      box.expandByPoint(vertex);
    }
    centerY = (box.min.y + box.max.y) / 2;
    centerZ = (box.min.z + box.max.z) / 2;
    halfY = Math.max(0.001, (box.max.y - box.min.y) / 2);
    halfZ = Math.max(0.001, (box.max.z - box.min.z) / 2);
  }

  for (let i = 0; i < position.count; i++) {
    if (isTorso) {
      vertex.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
      const ny = (vertex.y - centerY) / halfY;
      const nz = (vertex.z - centerZ) / halfZ;
      const front = smoothstep(nz, 0.1, 0.95);
      const lower = smoothstep(-ny, 0.0, 0.85);
      const amount = Math.min(0.85, front * (0.28 + 0.72 * lower) * 0.9);
      color = body.clone().lerp(belly, amount);
    } else {
      color.copy(body);
    }
    colors[i * 3] = color.r;
    colors[i * 3 + 1] = color.g;
    colors[i * 3 + 2] = color.b;
  }
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
}

function prepareModel(source: THREE.Group): PreparedModel {
  const model = source.clone(true);
  model.updateMatrixWorld(true);
  const textures = {
    head: createHeadTexture(luluTheme),
    blushAlpha: createBlushAlphaTexture(),
  };
  const materials = new Map<string, THREE.Material>();

  model.traverse((node) => {
    if (node.name && HIDDEN_BY_DEFAULT.has(node.name)) node.visible = false;
  });

  const meshes: THREE.Mesh[] = [];
  model.traverse((node) => {
    if ((node as THREE.Mesh).isMesh) {
      const mesh = node as THREE.Mesh;
      meshes.push(mesh);
    }
  });

  for (const mesh of meshes) {
    const category = categoryOf(mesh);
    let material = materials.get(category);
    if (!material) {
      material = createPartMaterial(category, luluTheme, textures);
      materials.set(category, material);
    }
    mesh.material = material;
    if (category === "body") paintBodyVertices(mesh, luluTheme);
    if (category === "blush") mesh.renderOrder = 2;
  }

  const find = (name: string): THREE.Object3D => {
    const node = model.getObjectByName(name);
    if (!node) throw new Error(`GLB 缺少节点：${name}`);
    return node;
  };
  const rig: LuluRig = {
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
    upperLidL: find("UpperLidL"),
    upperLidR: find("UpperLidR"),
    pupilL: find("PupilL"),
    pupilR: find("PupilR"),
    mouth: find("Mouth"),
    openMouth: find("OpenMouth"),
    teeth: find("Teeth"),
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
      pupilLZ: find("PupilL").position.z,
      pupilRX: find("PupilR").position.x,
      pupilRY: find("PupilR").position.y,
      pupilRZ: find("PupilR").position.z,
    },
  };
  return { model, rig };
}

export function LuluModel() {
  const gltf = useGLTF(MODEL_URL);
  const prepared = useMemo(() => prepareModel(gltf.scene), [gltf.scene]);
  const rootRef = useRef<THREE.Group>(null);
  const blinkRef = useRef(createBlinkState(luluTheme));
  const followRef = useRef(createFollowState());

  useFrame((_state, rawDelta) => {
    const root = rootRef.current;
    if (!root) return;
    const nowMs = performance.now();
    const store = usePetStore.getState();
    const mood = effectivePetMood(store, nowMs);
    const transient = store.transient && store.transient.until > nowMs ? store.transient : null;
    updateLuluPose({
      root,
      rig: prepared.rig,
      theme: luluTheme,
      mood,
      transient,
      nowMs,
      delta: rawDelta,
      cursorInside: store.cursorInside,
      cursorX: store.cursorX,
      cursorY: store.cursorY,
      blink: blinkRef.current,
      follow: followRef.current,
    });
  });

  return (
    <group ref={rootRef}>
      <primitive object={prepared.model} />
    </group>
  );
}

export function preloadLulu() {
  useGLTF.preload(MODEL_URL);
}
