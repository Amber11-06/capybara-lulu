/**
 * 水豚噜噜 3D 模型生成器（柔光软胶版）
 * ------------------------------------------------------------
 * 只负责生成静态几何与部件层级，颜色/材质/灯光/动画由 src/pet/petTheme.ts 驱动。
 * 比例参数同样来自 petTheme.ts；修改比例后重新运行本脚本。
 *
 *   CapybaraLulu
 *   ├─ Torso / Shorts / ShortsCuffL / ShortsCuffR
 *   ├─ Head
 *   │  ├─ HeadShape / Muzzle / Mouth / BlushL / BlushR
 *   │  ├─ EarL -> EarOuterL / EarInnerL
 *   │  ├─ EarR -> EarOuterR / EarInnerR
 *   │  ├─ EyeSlotL -> EyeL / ClosedEyeL / HappyEyeL
 *   │  ├─ EyeSlotR -> EyeR / ClosedEyeR / HappyEyeR
 *   │  └─ Hat -> Orange / Stem / Leaf
 *   ├─ ArmL / ArmR
 *   └─ LegL / LegR
 *
 * 运行：npm run build:model（需要 Node 22.18+ 以直接读取 petTheme.ts）
 */
import * as THREE from "three";
import { Document, NodeIO } from "@gltf-transform/core";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { luluTheme as theme } from "../../src/pet/petTheme.ts";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "../..");

const P = theme.proportions;

/**
 * 比例字段是相对比例（保持 petTheme 里的默认值即可得到参考图比例）。
 * 下面把相对比例换算成模型坐标；以后只改主题里的比例字段并重新生成模型即可。
 */
const BODY = {
  headRx: P.headWidth * 0.85,
  headRy: P.headHeight * 0.86,
  headRz: P.headDepth * 0.88,
  muzzleRx: P.muzzleWidth * 0.87,
  muzzleRy: P.muzzleHeight * 0.77,
  muzzleRz: P.muzzleDepth * 1.0,
  earRadius: P.earSize * 0.78,
  earHeight: P.earSize * 1.58,
  earDepthRatio: 0.54,
  bodyRx: P.bodyWidth * 0.8,
  bodyRy: P.bodyHeight * 0.66,
  bodyRz: P.bodyDepth * 0.72,
  shortsRx: P.shortsWidth * 0.82,
  shortsRy: (P.shortsHeight * 0.85) / 2,
  shortsRz: P.shortsWidth * 0.72,
  legHeight: P.legHeight * 1.28,
  legRx: P.legHeight * 0.88,
  legRz: P.legHeight * 0.94,
  orangeRx: P.orangeRadius * 1.36,
  orangeRy: P.orangeRadius * 1.0,
  orangeRz: P.orangeRadius * 1.36,
  armRadius: P.bodyWidth * 0.195,
  armLength: P.bodyHeight * 0.85,
  cuffRx: P.shortsWidth * 0.31,
  cuffRy: P.legHeight * 0.66,
  cuffRz: P.shortsWidth * 0.36,
  eyeRx: P.headWidth * 0.137,
  eyeRy: P.headHeight * 0.175,
  eyeRz: P.headWidth * 0.06,
  pupilZ: P.headWidth * 0.052,
};

const LAYOUT = {
  groundY: 0,
  torsoY: 1.17,
  torsoZ: 0,
  shortsY: 0.58,
  legX: 0.34,
  legZ: 0.02,
  cuffY: 0.43,
  cuffZ: 0.02,
  headPivotY: 1.3,
  headLocalY: 0.52,
  headLocalZ: 0,
  muzzleLocalY: 0.22,
  muzzleLocalZ: 0.74,
  eyeLocalX: P.headWidth * 0.374,
  eyeLocalY: 0.76,
  eyeLocalZ: 0.76,
  earLocalX: 0.66,
  earLocalY: 1.03,
  earLocalZ: 0.0,
  hatLocalY: 1.22,
  blushLocalX: P.headWidth * 0.626,
  blushLocalY: 0.46,
  blushLocalZ: 0.6,
  armX: 0.75,
  armY: 1.28,
  armZ: 0.03,
  armRestAngle: 0.1,
};

const MATERIALS = {
  body: { color: theme.colors.body, roughness: theme.material.roughness },
  earInner: { color: theme.colors.earInner, roughness: theme.material.roughness },
  muzzle: { color: theme.colors.muzzle, roughness: theme.material.roughness },
  shorts: { color: theme.colors.shorts, roughness: theme.material.roughness },
  orange: { color: theme.colors.orange, roughness: theme.material.roughness },
  leaf: { color: theme.colors.leaf, roughness: theme.material.roughness },
  stem: { color: theme.colors.stem, roughness: theme.material.roughness },
  mouth: { color: theme.colors.mouth, roughness: theme.material.roughness },
  eyeLine: { color: theme.colors.eyeLine, roughness: theme.material.roughness },
  eyeRim: { color: theme.colors.eyeRim, roughness: theme.material.eyeRoughness },
  eyeWhite: { color: theme.colors.eyeWhite, roughness: theme.material.eyeRoughness },
  iris: { color: theme.colors.iris, roughness: theme.material.eyeRoughness },
  irisLight: { color: theme.colors.irisLight, roughness: theme.material.eyeRoughness },
  pupil: { color: theme.colors.pupil, roughness: theme.material.eyeRoughness },
  highlight: { color: theme.colors.highlight, roughness: 0.2 },
  blush: { color: theme.colors.blush, roughness: 0.8, alpha: 0.8 },
};

const materials = new Map();
function gltfMaterial(doc, category) {
  if (materials.has(category)) return materials.get(category);
  const info = MATERIALS[category] ?? { color: "#FF00FF", roughness: 0.55 };
  const color = new THREE.Color(info.color);
  const mat = doc
    .createMaterial(`Mat_${category}`)
    .setBaseColorFactor([color.r, color.g, color.b, info.alpha ?? 1])
    .setMetallicFactor(0)
    .setRoughnessFactor(info.roughness);
  if (info.alpha != null) mat.setAlphaMode("BLEND").setDoubleSided(false);
  materials.set(category, mat);
  return mat;
}

// ---------------------------------------------------------------- geometry helpers
function ellipsoid(rx, ry, rz, options = {}) {
  const { widthSegments = 40, heightSegments = 26 } = options;
  const geometry = new THREE.SphereGeometry(1, widthSegments, heightSegments);
  geometry.scale(rx, ry, rz);
  return geometry;
}

function capsule(radius, length, options = {}) {
  const { radialSegments = 20, capSegments = 6 } = options;
  return new THREE.CapsuleGeometry(radius, length, capSegments, radialSegments);
}

function tube(points, radius = 0.012, tubularSegments = 28, radialSegments = 6) {
  const curve = new THREE.CatmullRomCurve3(points.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
  return new THREE.TubeGeometry(curve, tubularSegments, radius, radialSegments, false);
}

/** 用 Catmull-Rom 平滑旋转体剖面，避免少量折线剖面在柔光下形成横向明暗条纹。 */
function smoothLathe(points, segments, samplesPerSegment = 4) {
  const curve = new THREE.CatmullRomCurve3(
    points.map(([radius, y]) => new THREE.Vector3(radius, y, 0)),
    false,
    "centripetal",
  );
  const sampled = curve
    .getPoints(Math.max(8, (points.length - 1) * samplesPerSegment))
    .map((point) => new THREE.Vector2(Math.max(0.0001, point.x), point.y));
  return new THREE.LatheGeometry(sampled, segments);
}

function earGeometry() {
  const w = BODY.earRadius;
  const h = BODY.earHeight;
  const geometry = smoothLathe(
    [
      [0.0, 0.0],
      [w * 0.55, h * 0.02],
      [w * 0.98, h * 0.2],
      [w * 0.82, h * 0.56],
      [w * 0.38, h * 0.88],
      [0.0, h],
    ],
    22,
    4,
  );
  geometry.scale(1, 1, BODY.earDepthRatio);
  return geometry;
}

function headGeometry() {
  const geometry = ellipsoid(BODY.headRx, BODY.headRy, BODY.headRz, {
    widthSegments: 52,
    heightSegments: 34,
  });
  const position = geometry.getAttribute("position");
  for (let index = 0; index < position.count; index++) {
    const ny = position.getY(index) / BODY.headRy;
    // 顶部略收窄、脸颊略饱满：从“扁球”靠近参考图的蛋形/梨形头。
    const factor =
      1 - 0.13 * Math.pow(Math.max(0, ny), 1.45) + 0.025 * Math.max(0, -ny);
    position.setX(index, position.getX(index) * factor);
    position.setZ(index, position.getZ(index) * factor);
  }
  position.needsUpdate = true;
  geometry.computeVertexNormals();
  return geometry;
}

function legGeometry() {
  const r = BODY.legRx;
  const h = BODY.legHeight;
  const geometry = smoothLathe(
    [
      [0.0, 0.0],
      [r * 0.7, 0.0],
      [r, 0.035],
      [r * 1.02, h * 0.32],
      [r * 0.95, h * 0.66],
      [r * 0.72, h * 0.92],
      [0.0, h],
    ],
    26,
    4,
  );
  geometry.scale(1, 1, BODY.legRz / BODY.legRx);
  return geometry;
}

function torsoGeometry() {
  // 梨形/蛋形躯干：下腹部饱满并与短裤腰线相接，上部藏进头部，避免“细颈 + 飞碟短裤”。
  const profile = [
    [0.0, -1.0],
    [0.55, -0.98],
    [0.82, -0.9],
    [0.97, -0.75],
    [1.0, -0.6],
    [0.98, -0.35],
    [0.9, -0.1],
    [0.78, 0.15],
    [0.62, 0.38],
    [0.44, 0.58],
    [0.24, 0.75],
    [0.08, 0.88],
    [0.0, 1.0],
  ];
  const geometry = smoothLathe(
    profile.map(([radius, y]) => [radius * BODY.bodyRx, y * BODY.bodyRy]),
    44,
    3,
  );
  geometry.scale(1, 1, BODY.bodyRz / BODY.bodyRx);
  return geometry;
}

function shortsGeometry() {
  // 不像一只扁椭球“飞碟”：用有高度的桶形剖面，让短裤从腰线一直包到裤腿上方。
  const profile = [
    [0.0, 0.0],
    [0.5, 0.03],
    [0.78, 0.12],
    [0.92, 0.25],
    [0.98, 0.42],
    [1.0, 0.6],
    [0.99, 0.75],
    [0.95, 0.9],
    [0.92, 1.0],
  ];
  const bottom = LAYOUT.shortsY - BODY.shortsRy;
  const height = BODY.shortsRy * 2;
  const geometry = smoothLathe(
    profile.map(([radius, t]) => [radius * BODY.shortsRx, bottom + t * height]),
    40,
    3,
  );
  geometry.scale(1, 1, BODY.shortsRz / BODY.shortsRx);
  return geometry;
}

function cuffGeometry() {
  const profile = [
    [0.0, -1.0],
    [0.55, -1.0],
    [0.85, -0.97],
    [0.98, -0.88],
    [1.0, -0.6],
    [1.0, 0.35],
    [0.95, 0.75],
    [0.7, 0.96],
    [0.0, 1.0],
  ];
  const geometry = smoothLathe(
    profile.map(([radius, y]) => [radius * BODY.cuffRx, y * BODY.cuffRy]),
    32,
    3,
  );
  geometry.scale(1, 1, BODY.cuffRz / BODY.cuffRx);
  return geometry;
}

/** 把椭球前表面的 UV 改成平面投影，方便把径向渐变/柔边贴图干净地贴在正面。 */
function planarUV(geometry) {
  geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  const width = Math.max(1e-5, box.max.x - box.min.x);
  const height = Math.max(1e-5, box.max.y - box.min.y);
  const position = geometry.getAttribute("position");
  const uv = new Float32Array(position.count * 2);
  for (let i = 0; i < position.count; i++) {
    uv[i * 2] = (position.getX(i) - box.min.x) / width;
    uv[i * 2 + 1] = (position.getY(i) - box.min.y) / height;
  }
  geometry.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  return geometry;
}

/** @param {string} name @param {THREE.BufferGeometry} geometry @param {string} category */
function makeMesh(name, geometry, category) {
  const mesh = new THREE.Mesh(geometry, { name: category, color: new THREE.Color(MATERIALS[category]?.color ?? "#ff00ff") });
  mesh.name = name;
  mesh.userData.matName = category;
  return mesh;
}

/** @param {string} name @param {[number, number, number]} [position] */
function makeGroup(name, position = [0, 0, 0]) {
  const group = new THREE.Group();
  group.name = name;
  group.position.set(...position);
  return group;
}

// ---------------------------------------------------------------- build the pet
const root = makeGroup("CapybaraLulu");
root.userData.generator = "capybara-lulu procedural soft-vinyl model";

// 躯干：圆润的软胶肚子，顶部藏进头部、底部藏进短裤。
const torso = makeMesh(
  "Torso",
  torsoGeometry(),
  "body",
);
torso.position.set(0, LAYOUT.torsoY, LAYOUT.torsoZ);
root.add(torso);

// 短裤：包臀的厚实短裤主体 + 两个圆润裤腿。
const shorts = makeMesh(
  "Shorts",
  shortsGeometry(),
  "shorts",
);
root.add(shorts);

for (const side of [-1, 1]) {
  const suffix = side < 0 ? "L" : "R";
  const cuff = makeMesh(
    `ShortsCuff${suffix}`,
    cuffGeometry(),
    "shorts",
  );
  cuff.position.set(side * LAYOUT.legX, LAYOUT.cuffY, LAYOUT.cuffZ);
  root.add(cuff);
}

// 头部（枢轴在头部下方，便于轻微点头/侧倾）。
const head = makeGroup("Head", [0, LAYOUT.headPivotY, 0]);
root.add(head);

const headShape = makeMesh(
  "HeadShape",
  headGeometry(),
  "body",
);
headShape.position.set(0, LAYOUT.headLocalY, LAYOUT.headLocalZ);
head.add(headShape);

// 大而定焦的橙色嘴筒，前突且带柔和径向渐变。
const muzzleGeometry = planarUV(
  ellipsoid(BODY.muzzleRx, BODY.muzzleRy, BODY.muzzleRz, { widthSegments: 44, heightSegments: 28 }),
);
const muzzle = makeMesh("Muzzle", muzzleGeometry, "muzzle");
muzzle.position.set(0, LAYOUT.muzzleLocalY, LAYOUT.muzzleLocalZ);
head.add(muzzle);

const muzzleSurfaceZ = (x, y) => {
  const dy = (y - LAYOUT.muzzleLocalY) / BODY.muzzleRy;
  const dx = x / BODY.muzzleRx;
  const inside = Math.max(0.001, 1 - dx * dx - dy * dy);
  return LAYOUT.muzzleLocalZ + BODY.muzzleRz * Math.sqrt(inside);
};

// 细黑弧线微笑，轻轻贴在嘴筒前表面。
{
  const half = BODY.muzzleRx * 0.34;
  const xs = [-half, -half * 0.52, 0, half * 0.52, half];
  const ys = [LAYOUT.muzzleLocalY - BODY.muzzleRy * 0.22, LAYOUT.muzzleLocalY - BODY.muzzleRy * 0.36, LAYOUT.muzzleLocalY - BODY.muzzleRy * 0.4, LAYOUT.muzzleLocalY - BODY.muzzleRy * 0.36, LAYOUT.muzzleLocalY - BODY.muzzleRy * 0.22];
  const smile = tube(
    xs.map((x, index) => [x, ys[index], muzzleSurfaceZ(x, ys[index]) + 0.008]),
    0.012,
    28,
    6,
  );
  const mouth = makeMesh("Mouth", smile, "mouth");
  head.add(mouth);
}

// 腮红：薄薄的柔边腮红贴片，使用平面投影 UV + 径向透明贴图。
for (const side of [-1, 1]) {
  const suffix = side < 0 ? "L" : "R";
  const blush = makeMesh(
    `Blush${suffix}`,
    planarUV(ellipsoid(BODY.headRx * 0.13, BODY.headRy * 0.085, 0.035, { widthSegments: 24, heightSegments: 14 })),
    "blush",
  );
  blush.position.set(side * LAYOUT.blushLocalX, LAYOUT.blushLocalY, LAYOUT.blushLocalZ);
  blush.rotation.y = side * 0.3;
  head.add(blush);
}

// 耳朵：小而钝的圆角三角耳，后移并向外倾。
for (const side of [-1, 1]) {
  const suffix = side < 0 ? "L" : "R";
  const ear = makeGroup(`Ear${suffix}`, [side * LAYOUT.earLocalX, LAYOUT.earLocalY, LAYOUT.earLocalZ]);
  ear.rotation.z = side * -0.5;
  const outer = makeMesh(`EarOuter${suffix}`, earGeometry(), "body");
  ear.add(outer);
  const inner = makeMesh(
    `EarInner${suffix}`,
    ellipsoid(BODY.earRadius * 0.46, BODY.earHeight * 0.26, 0.022, { widthSegments: 18, heightSegments: 12 }),
    "earInner",
  );
  inner.position.set(0, BODY.earHeight * 0.36, BODY.earRadius * 0.44);
  ear.add(inner);
  head.add(ear);
}

// 眼睛：白眼球 + 蓝虹膜 + 黑瞳 + 白色高光小球，略微凸出脸部。
for (const side of [-1, 1]) {
  const suffix = side < 0 ? "L" : "R";
  const slot = makeGroup(`EyeSlot${suffix}`, [side * LAYOUT.eyeLocalX, LAYOUT.eyeLocalY, LAYOUT.eyeLocalZ]);
  slot.rotation.y = side * 0.15;
  head.add(slot);

  const eye = makeGroup(`Eye${suffix}`);
  slot.add(eye);

  const eyeDepth = BODY.eyeRz;
  const rim = makeMesh(
    `EyeRim${suffix}`,
    ellipsoid(BODY.eyeRx * 1.04, BODY.eyeRy * 1.04, eyeDepth, { widthSegments: 26, heightSegments: 18 }),
    "eyeRim",
  );
  rim.position.z = -eyeDepth * 0.12;
  eye.add(rim);

  const sclera = makeMesh(
    `Sclera${suffix}`,
    ellipsoid(BODY.eyeRx, BODY.eyeRy, eyeDepth, { widthSegments: 28, heightSegments: 20 }),
    "eyeWhite",
  );
  eye.add(sclera);

  const pupil = makeGroup(`Pupil${suffix}`, [0, 0, BODY.pupilZ]);
  eye.add(pupil);
  const iris = makeMesh(
    `Iris${suffix}`,
    ellipsoid(BODY.eyeRx * 0.64, BODY.eyeRy * 0.68, eyeDepth * 0.52, { widthSegments: 24, heightSegments: 16 }),
    "iris",
  );
  pupil.add(iris);
  const irisGlow = makeMesh(
    `IrisGlow${suffix}`,
    ellipsoid(BODY.eyeRx * 0.43, BODY.eyeRy * 0.45, eyeDepth * 0.32, { widthSegments: 20, heightSegments: 14 }),
    "irisLight",
  );
  irisGlow.position.set(0, -BODY.eyeRy * 0.19, eyeDepth * 0.28);
  pupil.add(irisGlow);
  const pupilCore = makeMesh(
    `PupilCore${suffix}`,
    ellipsoid(BODY.eyeRx * 0.38, BODY.eyeRy * 0.53, eyeDepth * 0.42, { widthSegments: 22, heightSegments: 16 }),
    "pupil",
  );
  pupilCore.position.set(0, 0.005, eyeDepth * 0.42);
  pupil.add(pupilCore);
  const glint = makeMesh(
    `Glint${suffix}`,
    ellipsoid(BODY.eyeRx * 0.16, BODY.eyeRy * 0.17, eyeDepth * 0.18, { widthSegments: 16, heightSegments: 12 }),
    "highlight",
  );
  glint.position.set(-BODY.eyeRx * 0.25, BODY.eyeRy * 0.42, eyeDepth * 0.92);
  pupil.add(glint);
  const glintSmall = makeMesh(
    `GlintSmall${suffix}`,
    ellipsoid(BODY.eyeRx * 0.075, BODY.eyeRy * 0.08, eyeDepth * 0.12, { widthSegments: 12, heightSegments: 10 }),
    "highlight",
  );
  glintSmall.position.set(BODY.eyeRx * 0.3, -BODY.eyeRy * 0.24, eyeDepth * 0.88);
  pupil.add(glintSmall);

  // 闭眼和开心眼弧线（默认隐藏，运行时切换）。
  const curveZ = eyeDepth + 0.045;
  const happy = tube(
    [
      [-BODY.eyeRx * 0.82, BODY.eyeRy * 0.08, curveZ],
      [-BODY.eyeRx * 0.42, BODY.eyeRy * 0.48, curveZ + 0.004],
      [0, BODY.eyeRy * 0.58, curveZ + 0.006],
      [BODY.eyeRx * 0.42, BODY.eyeRy * 0.48, curveZ + 0.004],
      [BODY.eyeRx * 0.82, BODY.eyeRy * 0.08, curveZ],
    ],
    0.016,
    20,
    6,
  );
  const happyEye = makeMesh(`HappyEye${suffix}`, happy, "eyeLine");
  slot.add(happyEye);
  happyEye.visible = false;

  const closed = tube(
    [
      [-BODY.eyeRx * 0.78, BODY.eyeRy * 0.1, curveZ],
      [-BODY.eyeRx * 0.38, -BODY.eyeRy * 0.22, curveZ + 0.004],
      [0, -BODY.eyeRy * 0.32, curveZ + 0.006],
      [BODY.eyeRx * 0.38, -BODY.eyeRy * 0.22, curveZ + 0.004],
      [BODY.eyeRx * 0.78, BODY.eyeRy * 0.1, curveZ],
    ],
    0.015,
    20,
    6,
  );
  const closedEye = makeMesh(`ClosedEye${suffix}`, closed, "eyeLine");
  slot.add(closedEye);
  closedEye.visible = false;
}

// 头顶橘子：扁球 + 短绿梗 + 一片绿叶。
{
  const hat = makeGroup("Hat", [0, LAYOUT.hatLocalY, 0]);
  head.add(hat);
  const orange = makeMesh(
    "Orange",
    ellipsoid(BODY.orangeRx, BODY.orangeRy, BODY.orangeRz, { widthSegments: 34, heightSegments: 24 }),
    "orange",
  );
  orange.position.set(0, BODY.orangeRy * 0.48, 0.01);
  hat.add(orange);
  const stem = makeMesh("Stem", capsule(0.025, 0.065, { radialSegments: 10, capSegments: 4 }), "stem");
  stem.position.set(0.012, BODY.orangeRy * 0.48 + BODY.orangeRy + 0.03, 0.005);
  stem.rotation.z = -0.22;
  hat.add(stem);
  const leaf = makeMesh(
    "Leaf",
    ellipsoid(0.12, 0.026, 0.058, { widthSegments: 18, heightSegments: 12 }),
    "leaf",
  );
  leaf.position.set(0.13, BODY.orangeRy * 0.48 + BODY.orangeRy + 0.055, 0.02);
  leaf.rotation.z = -0.35;
  leaf.rotation.y = 0.25;
  hat.add(leaf);
}

// 手臂：自然垂在身体两侧，末端圆润。
for (const side of [-1, 1]) {
  const suffix = side < 0 ? "L" : "R";
  const arm = makeGroup(`Arm${suffix}`, [side * LAYOUT.armX, LAYOUT.armY, LAYOUT.armZ]);
  arm.rotation.z = side * LAYOUT.armRestAngle;
  const armMesh = makeMesh(
    `ArmShape${suffix}`,
    capsule(BODY.armRadius, Math.max(0.02, BODY.armLength - BODY.armRadius * 2), {
      radialSegments: 22,
      capSegments: 7,
    }),
    "body",
  );
  armMesh.position.set(0, -BODY.armLength / 2, 0);
  arm.add(armMesh);
  root.add(arm);
}

// 短腿：从短裤裤腿里露出，圆润略微外鼓。
for (const side of [-1, 1]) {
  const suffix = side < 0 ? "L" : "R";
  const leg = makeGroup(`Leg${suffix}`, [side * LAYOUT.legX, BODY.legHeight, LAYOUT.legZ]);
  const legMesh = makeMesh(`LegShape${suffix}`, legGeometry(), "body");
  legMesh.position.set(0, -BODY.legHeight, 0);
  leg.add(legMesh);
  root.add(leg);
}

root.updateMatrixWorld(true);

const totalTriangles = (() => {
  let count = 0;
  root.traverse((child) => {
    if (child.isMesh) {
      const geometry = child.geometry;
      count += geometry.index ? geometry.index.count / 3 : geometry.attributes.position.count / 3;
    }
  });
  return Math.round(count);
})();

// ---------------------------------------------------------------- glTF export
const doc = new Document();
const scene = doc.createScene("LuluScene");
const buffer = doc.createBuffer("Buffer");

function accessorFor(attribute) {
  const array = attribute.array;
  const itemSize = attribute.itemSize;
  const type = itemSize === 2 ? "VEC2" : itemSize === 4 ? "VEC4" : "VEC3";
  return doc
    .createAccessor(attribute.name ?? "attr")
    .setType(type)
    .setArray(array instanceof Float32Array ? array : new Float32Array(array))
    .setBuffer(buffer);
}

const meshCache = new Map();
function convertMesh(object3d) {
  if (meshCache.has(object3d.uuid)) return meshCache.get(object3d.uuid);
  const geometry = object3d.geometry;
  const matName = object3d.userData.matName;
  const gltfMat = gltfMaterial(doc, matName);
  const primitive = doc.createPrimitive().setMaterial(gltfMat);
  primitive.setAttribute("POSITION", accessorFor(geometry.getAttribute("position")));
  if (geometry.getAttribute("normal")) primitive.setAttribute("NORMAL", accessorFor(geometry.getAttribute("normal")));
  if (geometry.getAttribute("uv")) primitive.setAttribute("TEXCOORD_0", accessorFor(geometry.getAttribute("uv")));
  if (geometry.index) {
    const indices = geometry.index.array;
    const IndexArray = indices.length > 65535 ? Uint32Array : Uint16Array;
    const indexAccessor = doc
      .createAccessor("indices")
      .setType("SCALAR")
      .setArray(new IndexArray(indices))
      .setBuffer(buffer);
    primitive.setIndices(indexAccessor);
  }
  const mesh = doc.createMesh(object3d.name || "Mesh").addPrimitive(primitive);
  meshCache.set(object3d.uuid, mesh);
  return mesh;
}

function convertNode(object3d, parentNode) {
  const node = doc.createNode(object3d.name || "Node");
  node
    .setTranslation(object3d.position.toArray())
    .setRotation(object3d.quaternion.toArray())
    .setScale(object3d.scale.toArray());
  if (object3d.visible === false) node.setExtras({ visible: false });
  if (object3d.isMesh) node.setMesh(convertMesh(object3d));
  parentNode.addChild(node);
  for (const child of object3d.children) convertNode(child, node);
  return node;
}

const rootNode = convertNode(root, scene);
rootNode.setExtras({
  generator: "capybara-lulu procedural model",
  style: "soft-vinyl PBR",
  triangles: totalTriangles,
});

const io = new NodeIO();
const glb = await io.writeBinary(doc);
const outFiles = [
  resolve(ROOT, "public/models/capybara-lulu.glb"),
  resolve(ROOT, "src-tauri/resources/pets/capybara-lulu.glb"),
];
for (const outFile of outFiles) {
  await mkdir(dirname(outFile), { recursive: true });
  await writeFile(outFile, glb);
}

const manifest = {
  name: "水豚噜噜",
  style: "soft-vinyl PBR",
  generator: "scripts/model/build-model.mjs",
  theme: "src/pet/petTheme.ts",
  format: "glTF 2.0 binary",
  triangles: totalTriangles,
  bytes: glb.byteLength,
  nodeNames: [],
  palette: theme.colors,
  material: theme.material,
  proportions: theme.proportions,
};
root.traverse((node) => {
  if (node.name) manifest.nodeNames.push(node.name);
});
await writeFile(resolve(ROOT, "public/models/capybara-lulu.manifest.json"), JSON.stringify(manifest, null, 2));
console.log(
  JSON.stringify(
    { outFiles, triangles: totalTriangles, bytes: glb.byteLength, sizeKb: Math.round(glb.byteLength / 1024) },
    null,
    2,
  ),
);
