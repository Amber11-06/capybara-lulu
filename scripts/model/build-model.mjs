/**
 * 水豚噜噜 3D 模型生成器（暖色毛绒/软胶版）
 * ------------------------------------------------------------
 * 只负责生成静态几何与部件层级，颜色/材质/灯光/动画由 src/pet/petTheme.ts 驱动。
 * 比例参数同样来自 petTheme.ts；修改比例后重新运行本脚本。
 *
 *   CapybaraLulu
 *   ├─ Torso / Shorts / ShortsCuffL / ShortsCuffR / Strap
 *   ├─ Pouch -> PouchBody / PouchCap / PouchEarL/R / PouchArmL/R / PouchEyeL/R / PouchNose / PouchCheekL/R
 *   ├─ Head
 *   │  ├─ HeadShape（黄脸 + 一体化橙色嘴筒贴图）
 *   │  ├─ Mouth / OpenMouth / Teeth -> TeethGap
 *   │  ├─ EarL -> EarOuterL / EarInnerL
 *   │  ├─ EarR -> EarOuterR / EarInnerR
 *   │  ├─ EyeSlotL -> EyeL / ClosedEyeL / HappyEyeL / UpperLidL
 *   │  ├─ EyeSlotR -> EyeR / ClosedEyeR / HappyEyeR / UpperLidR
 *   │  └─ Hat -> Orange / Stem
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
  earHeight: P.earSize * 1.32,
  earDepthRatio: 0.58,
  bodyRx: P.bodyWidth * 0.8,
  bodyRy: P.bodyHeight * 0.66,
  bodyRz: P.bodyDepth * 0.72,
  shortsRx: P.shortsWidth * 0.82,
  shortsRy: (P.shortsHeight * 0.85) / 2,
  shortsRz: P.shortsWidth * 0.72,
  legHeight: P.legHeight * 1.28,
  legRx: P.legHeight * 0.9,
  legRz: P.legHeight * 0.96,
  orangeRx: P.orangeRadius * 1.36,
  orangeRy: P.orangeRadius * 1.0,
  orangeRz: P.orangeRadius * 1.36,
  armRadius: P.bodyWidth * 0.21,
  armLength: P.bodyHeight * 0.85,
  cuffRx: P.shortsWidth * 0.31,
  cuffRy: P.legHeight * 0.66,
  cuffRz: P.shortsWidth * 0.36,
  eyeRx: P.headWidth * 0.155,
  eyeRy: P.headHeight * 0.25,
  eyeRz: P.headWidth * 0.058,
  pupilZ: P.headWidth * 0.042,
};

const LAYOUT = {
  groundY: 0,
  torsoY: 1.13,
  torsoZ: 0,
  shortsY: 0.56,
  legX: 0.37,
  legZ: 0.02,
  cuffY: 0.43,
  cuffZ: 0.02,
  headPivotY: 1.3,
  headLocalY: 0.72,
  headLocalZ: 0,
  muzzleLocalY: 0.55,
  eyeLocalX: P.headWidth * 0.32,
  eyeLocalY: 1.0,
  eyeLocalZ: 0.6,
  earLocalX: 0.8,
  earLocalY: 1.11,
  earLocalZ: -0.02,
  hatLocalY: 1.31,
  armX: 0.88,
  armY: 1.32,
  armZ: 0.02,
  armRestAngle: 0.1,
};

const TORSO_PROFILE = [
  [0.0, -1.0],
  [0.55, -0.98],
  [0.82, -0.86],
  [0.92, -0.7],
  [0.98, -0.5],
  [1.0, -0.3],
  [0.99, 0.0],
  [0.94, 0.25],
  [0.89, 0.45],
  [0.86, 0.6],
  [0.84, 0.75],
  [0.78, 0.86],
  [0.6, 0.93],
  [0.35, 0.97],
  [0.0, 1.0],
];

/** 嘴筒不再是一块贴在脸上的独立椭球，而是直接长在头表面的橙色大鼻吻。 */
const FACE = {
  centerY: LAYOUT.muzzleLocalY - LAYOUT.headLocalY,
  shapeRadiusX: BODY.muzzleRx * 1.1,
  shapeRadiusY: BODY.muzzleRy * 1.05,
  colorRadiusX: BODY.muzzleRx * 1.7,
  colorRadiusY: BODY.muzzleRy * 1.45,
  bulge: BODY.muzzleRz * 0.85,
};

function snoutMask(x, yLocal, zLocal) {
  const dx = x / FACE.shapeRadiusX;
  const dy = (yLocal - FACE.centerY) / FACE.shapeRadiusY;
  const distance = Math.hypot(dx, dy);
  const edge = THREE.MathUtils.smoothstep(1 - distance, 0.0, 0.65);
  const front = THREE.MathUtils.smoothstep(zLocal / BODY.headRz, -0.02, 0.32);
  return edge * front;
}

function snoutColorMask(x, yLocal, zLocal) {
  const dx = x / FACE.colorRadiusX;
  const dy = (yLocal - FACE.centerY) / FACE.colorRadiusY;
  const distance = Math.hypot(dx, dy);
  const edge = THREE.MathUtils.smoothstep(1 - distance, 0.0, 0.85);
  const front = THREE.MathUtils.smoothstep(zLocal / BODY.headRz, -0.02, 0.32);
  return edge * front;
}

/** 计算脸部前表面在 Head 局部坐标中的 z，用于把嘴线和张嘴贴在鼻吻上。 */
function faceSurfaceZ(x, yGroup) {
  const yLocal = yGroup - LAYOUT.headLocalY;
  const ny = yLocal / BODY.headRy;
  const taper =
    1 - 0.13 * Math.pow(Math.max(0, ny), 1.45) + 0.025 * Math.max(0, -ny);
  const rx = BODY.headRx * taper;
  const rz = BODY.headRz * taper;
  const nx = x / rx;
  const inside = Math.max(0.0001, 1 - nx * nx - ny * ny);
  const zBase = rz * Math.sqrt(inside);
  return zBase + FACE.bulge * snoutMask(x, yLocal, zBase);
}

const MATERIALS = {
  body: { color: theme.colors.body, roughness: theme.material.roughness },
  headSkin: { color: theme.colors.body, roughness: theme.material.roughness },
  earInner: { color: theme.colors.earInner, roughness: theme.material.roughness },
  shorts: { color: theme.colors.shorts, roughness: theme.material.roughness },
  orange: { color: theme.colors.orange, roughness: theme.material.roughness },
  stem: { color: theme.colors.stem, roughness: theme.material.roughness },
  mouth: { color: theme.colors.mouth, roughness: theme.material.roughness },
  mouthInside: { color: theme.colors.mouthInside, roughness: 0.78 },
  teeth: { color: theme.colors.teeth, roughness: 0.34 },
  eyeLine: { color: theme.colors.eyeLine, roughness: theme.material.roughness },
  eyeRim: { color: theme.colors.eyeRim, roughness: theme.material.eyeRoughness },
  eyeWhite: { color: theme.colors.eyeWhite, roughness: theme.material.eyeRoughness },
  iris: { color: theme.colors.iris, roughness: theme.material.eyeRoughness },
  irisLight: { color: theme.colors.irisLight, roughness: theme.material.eyeRoughness },
  pupil: { color: theme.colors.pupil, roughness: theme.material.eyeRoughness },
  highlight: { color: theme.colors.highlight, roughness: 0.2 },
  strap: { color: theme.colors.strap, roughness: theme.material.roughness },
  pouch: { color: theme.colors.pouch, roughness: theme.material.roughness },
  pouchGreen: { color: theme.colors.pouchGreen, roughness: theme.material.roughness },
  pouchNose: { color: theme.colors.pouchNose, roughness: 0.7 },
  pouchCheek: { color: theme.colors.pouchCheek, roughness: 0.7 },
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
      [w * 0.6, h * 0.03],
      [w * 0.95, h * 0.17],
      [w * 0.99, h * 0.36],
      [w * 0.96, h * 0.55],
      [w * 0.86, h * 0.72],
      [w * 0.68, h * 0.86],
      [w * 0.45, h * 0.94],
      [w * 0.23, h * 0.985],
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
    widthSegments: 64,
    heightSegments: 44,
  });
  const position = geometry.getAttribute("position");
  const uv = geometry.getAttribute("uv");
  for (let index = 0; index < position.count; index++) {
    const ny = position.getY(index) / BODY.headRy;
    // 顶部略收窄、脸颊略饱满：从“扁球”靠近参考图的蛋形/梨形头。
    const factor =
      1 - 0.13 * Math.pow(Math.max(0, ny), 1.45) + 0.025 * Math.max(0, -ny);
    position.setX(index, position.getX(index) * factor);
    position.setZ(index, position.getZ(index) * factor);
  }
  for (let index = 0; index < position.count; index++) {
    const x = position.getX(index);
    const y = position.getY(index);
    const z = position.getZ(index);
    const mask = snoutMask(x, y, z);
    const colorMask = snoutColorMask(x, y, z);
    position.setZ(index, z + FACE.bulge * mask);
    // UV.x 直接编码“鼻吻遮罩”，运行时用它采样 body → muzzle 的渐变贴图。
    if (uv) {
      uv.setXY(index, colorMask, 0.5);
    }
  }
  position.needsUpdate = true;
  if (uv) uv.needsUpdate = true;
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

function armGeometry() {
  const r = BODY.armRadius;
  const h = BODY.armLength;
  const geometry = smoothLathe(
    [
      [0.0, -h],
      [r * 0.55, -h * 0.985],
      [r * 0.85, -h * 0.93],
      [r * 0.9, -h * 0.83],
      [r * 0.84, -h * 0.7],
      [r * 0.9, -h * 0.5],
      [r * 0.97, -h * 0.28],
      [r * 0.9, -h * 0.12],
      [r * 0.6, -h * 0.04],
      [0.0, 0.0],
    ],
    26,
    4,
  );
  geometry.scale(1, 1, 0.92);
  return geometry;
}

function torsoGeometry() {
  // 参考视频里的短胖水豚：肩胸宽、下腹圆，头以下几乎没有脖子。
  const geometry = smoothLathe(
    TORSO_PROFILE.map(([radius, y]) => [radius * BODY.bodyRx, y * BODY.bodyRy]),
    48,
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

function torsoRatioAt(ny) {
  if (ny <= TORSO_PROFILE[0][1]) return TORSO_PROFILE[0][0];
  for (let i = 1; i < TORSO_PROFILE.length; i++) {
    const [r0, y0] = TORSO_PROFILE[i - 1];
    const [r1, y1] = TORSO_PROFILE[i];
    if (ny <= y1) {
      const t = (ny - y0) / Math.max(1e-6, y1 - y0);
      return r0 + (r1 - r0) * t;
    }
  }
  return TORSO_PROFILE[TORSO_PROFILE.length - 1][0];
}

/** 肚子正面在给定世界坐标处的 z。斜挎带用它贴着身体走。 */
function torsoFrontZ(x, yWorld) {
  const ny = (yWorld - LAYOUT.torsoY) / BODY.bodyRy;
  const ratio = torsoRatioAt(ny);
  const rx = BODY.bodyRx * ratio;
  const rz = BODY.bodyRz * ratio;
  if (rx <= 0.0001) return 0;
  const inside = 1 - (x / rx) * (x / rx);
  return inside > 0 ? rz * Math.sqrt(inside) : 0;
}

function strapGeometry() {
  // 从角色左肩斜到右腰的扁平布带，贴着肚子表面。
  const curve = new THREE.CatmullRomCurve3(
    [
      [0.42, 1.62],
      [0.4, 1.5],
      [0.32, 1.34],
      [0.08, 1.15],
      [-0.2, 0.99],
      [-0.48, 0.83],
      [-0.52, 0.74],
    ].map(([x, y]) => new THREE.Vector3(x, y, 0)),
    false,
    "centripetal",
  );
  const samples = 36;
  const width = 0.16;
  const lift = 0.03;
  const points = curve.getPoints(samples);
  const positions = [];
  const uvs = [];
  const indices = [];
  for (let i = 0; i <= samples; i++) {
    const previous = points[Math.max(0, i - 1)];
    const next = points[Math.min(samples, i + 1)];
    const tx = next.x - previous.x;
    const ty = next.y - previous.y;
    const tangentLength = Math.hypot(tx, ty) || 1;
    const nx = -ty / tangentLength;
    const ny = tx / tangentLength;
    const center = points[i];
    const leftX = center.x + nx * width * 0.5;
    const leftY = center.y + ny * width * 0.5;
    const rightX = center.x - nx * width * 0.5;
    const rightY = center.y - ny * width * 0.5;
    positions.push(
      leftX,
      leftY,
      torsoFrontZ(leftX, leftY) + lift,
      rightX,
      rightY,
      torsoFrontZ(rightX, rightY) + lift,
    );
    uvs.push(i / samples, 0, i / samples, 1);
    if (i < samples) {
      const a = i * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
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
root.userData.generator = "capybara-lulu procedural warm-plush model";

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

// 斜挎带：从角色左肩斜到右腰，视频里是一条鼠尾草绿色布带。
const strap = makeMesh("Strap", strapGeometry(), "strap");
root.add(strap);

// 挂在右腰的小水豚/青蛙布包，奶白脸、绿色顶和粉色鼻子。
{
  const pouch = makeGroup("Pouch", [-0.49, 0.74, 0.64]);
  pouch.rotation.y = 0.16;
  pouch.scale.setScalar(1.42);
  root.add(pouch);

  const pouchBody = makeMesh(
    "PouchBody",
    ellipsoid(0.158, 0.158, 0.098, { widthSegments: 24, heightSegments: 16 }),
    "pouch",
  );
  pouch.add(pouchBody);

  const pouchCap = makeMesh(
    "PouchCap",
    ellipsoid(0.15, 0.1, 0.102, { widthSegments: 24, heightSegments: 16 }),
    "pouchGreen",
  );
  pouchCap.position.set(0, 0.085, -0.004);
  pouch.add(pouchCap);

  for (const side of [-1, 1]) {
    const suffix = side < 0 ? "L" : "R";
    const ear = makeMesh(
      `PouchEar${suffix}`,
      ellipsoid(0.045, 0.06, 0.03, { widthSegments: 14, heightSegments: 10 }),
      "pouchGreen",
    );
    ear.position.set(side * 0.12, 0.155, 0.0);
    ear.rotation.z = side * -0.38;
    pouch.add(ear);

    const arm = makeMesh(
      `PouchArm${suffix}`,
      ellipsoid(0.038, 0.06, 0.042, { widthSegments: 14, heightSegments: 10 }),
      "pouchGreen",
    );
    arm.position.set(side * 0.145, 0.005, 0.022);
    arm.rotation.z = side * -0.55;
    pouch.add(arm);

    const eye = makeMesh(
      `PouchEye${suffix}`,
      ellipsoid(0.021, 0.022, 0.012, { widthSegments: 12, heightSegments: 8 }),
      "pupil",
    );
    eye.position.set(side * 0.054, 0.024, 0.089);
    pouch.add(eye);

    const glint = makeMesh(
      `PouchEyeGlint${suffix}`,
      ellipsoid(0.006, 0.006, 0.004, { widthSegments: 10, heightSegments: 8 }),
      "highlight",
    );
    glint.position.set(side * 0.054 - 0.005, 0.031, 0.105);
    pouch.add(glint);
  }

  const pouchNose = makeMesh(
    "PouchNose",
    ellipsoid(0.038, 0.025, 0.018, { widthSegments: 14, heightSegments: 10 }),
    "pouchNose",
  );
  pouchNose.position.set(0, -0.03, 0.092);
  pouch.add(pouchNose);

  for (const side of [-1, 1]) {
    const cheek = makeMesh(
      `PouchCheek${side < 0 ? "L" : "R"}`,
      ellipsoid(0.032, 0.019, 0.006, { widthSegments: 14, heightSegments: 10 }),
      "pouchCheek",
    );
    cheek.position.set(side * 0.09, -0.058, 0.072);
    pouch.add(cheek);
  }
}

// 头部（枢轴在头部下方，便于轻微点头/侧倾）。
const head = makeGroup("Head", [0, LAYOUT.headPivotY, 0]);
root.add(head);

const headShape = makeMesh(
  "HeadShape",
  headGeometry(),
  "headSkin",
);
headShape.position.set(0, LAYOUT.headLocalY, LAYOUT.headLocalZ);
head.add(headShape);

// 细棕弧线微笑，轻轻贴在嘴筒前表面；开心/提醒时再切换为张嘴。
const mouthCenterY = LAYOUT.muzzleLocalY - BODY.muzzleRy * 0.14;
{
  const half = BODY.muzzleRx * 0.24;
  const xs = [-half, -half * 0.52, 0, half * 0.52, half];
  const ys = [
    LAYOUT.muzzleLocalY - BODY.muzzleRy * 0.02,
    LAYOUT.muzzleLocalY - BODY.muzzleRy * 0.08,
    LAYOUT.muzzleLocalY - BODY.muzzleRy * 0.12,
    LAYOUT.muzzleLocalY - BODY.muzzleRy * 0.08,
    LAYOUT.muzzleLocalY - BODY.muzzleRy * 0.02,
  ];
  const smile = tube(
    xs.map((x, index) => [x, ys[index], faceSurfaceZ(x, ys[index]) + 0.008]),
    0.011,
    28,
    6,
  );
  const mouth = makeMesh("Mouth", smile, "mouth");
  head.add(mouth);
}

// 视频中开心时的大张嘴：深色口腔 + 白色上排牙齿，默认隐藏。
{
  const mouthZ = faceSurfaceZ(0, mouthCenterY) + 0.016;
  const cavityRx = BODY.muzzleRx * 0.24;
  const cavityRy = BODY.muzzleRy * 0.3;
  const cavity = makeMesh(
    "OpenMouth",
    ellipsoid(cavityRx, cavityRy, 0.035, { widthSegments: 28, heightSegments: 18 }),
    "mouthInside",
  );
  cavity.position.set(0, mouthCenterY, mouthZ);
  cavity.visible = false;
  head.add(cavity);

  const teeth = makeMesh(
    "Teeth",
    ellipsoid(cavityRx * 0.58, cavityRy * 0.3, 0.022, { widthSegments: 20, heightSegments: 12 }),
    "teeth",
  );
  teeth.position.set(0, mouthCenterY + cavityRy * 0.42, mouthZ + 0.022);
  teeth.visible = false;
  const teethGap = makeMesh(
    "TeethGap",
    ellipsoid(0.007, cavityRy * 0.26, 0.01, { widthSegments: 12, heightSegments: 10 }),
    "mouthInside",
  );
  teethGap.position.set(0, 0.004, 0.02);
  teeth.add(teethGap);
  head.add(teeth);
}

// 耳朵：小而钝的圆角三角耳，后移并向外倾。
for (const side of [-1, 1]) {
  const suffix = side < 0 ? "L" : "R";
  const ear = makeGroup(`Ear${suffix}`, [side * LAYOUT.earLocalX, LAYOUT.earLocalY, LAYOUT.earLocalZ]);
  ear.rotation.z = side * -0.6;
  const outer = makeMesh(`EarOuter${suffix}`, earGeometry(), "body");
  ear.add(outer);
  const inner = makeMesh(
    `EarInner${suffix}`,
    ellipsoid(BODY.earRadius * 0.32, BODY.earHeight * 0.18, 0.018, { widthSegments: 18, heightSegments: 12 }),
    "earInner",
  );
  inner.position.set(0, BODY.earHeight * 0.36, BODY.earRadius * 0.44);
  ear.add(inner);
  head.add(ear);
}

// 眼睛：淡紫眼白 + 深靛蓝虹膜环 + 大黑瞳 + 白色高光，略微凸出脸部。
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
    ellipsoid(BODY.eyeRx * 1.03, BODY.eyeRy * 1.03, eyeDepth, { widthSegments: 26, heightSegments: 18 }),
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
    ellipsoid(BODY.eyeRx * 0.76, BODY.eyeRy * 0.8, eyeDepth * 0.56, { widthSegments: 28, heightSegments: 20 }),
    "iris",
  );
  pupil.add(iris);
  const pupilCore = makeMesh(
    `PupilCore${suffix}`,
    ellipsoid(BODY.eyeRx * 0.66, BODY.eyeRy * 0.71, eyeDepth * 0.42, { widthSegments: 24, heightSegments: 18 }),
    "pupil",
  );
  pupilCore.position.set(0, 0.005, eyeDepth * 0.4);
  pupil.add(pupilCore);
  const glint = makeMesh(
    `Glint${suffix}`,
    ellipsoid(BODY.eyeRx * 0.17, BODY.eyeRy * 0.16, eyeDepth * 0.18, { widthSegments: 16, heightSegments: 12 }),
    "highlight",
  );
  glint.position.set(-BODY.eyeRx * 0.27, BODY.eyeRy * 0.43, eyeDepth * 0.93);
  pupil.add(glint);
  const glintSmall = makeMesh(
    `GlintSmall${suffix}`,
    ellipsoid(BODY.eyeRx * 0.065, BODY.eyeRy * 0.07, eyeDepth * 0.12, { widthSegments: 12, heightSegments: 10 }),
    "highlight",
  );
  glintSmall.position.set(BODY.eyeRx * 0.33, -BODY.eyeRy * 0.23, eyeDepth * 0.89);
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

  // 上半眼睑：淡黄色的小穹顶遮住眼球上缘，让眼睛更接近原视频里松弛、半睁的样子。
  const upperLid = makeMesh(
    `UpperLid${suffix}`,
    (() => {
      const geometry = new THREE.SphereGeometry(1, 26, 14, 0, Math.PI * 2, 0, 0.8);
      geometry.scale(BODY.eyeRx * 1.02, BODY.eyeRy * 1.04, BODY.eyeRz * 1.05);
      return geometry;
    })(),
    "body",
  );
  slot.add(upperLid);
}

// 头顶橘子：扁球 + 一根短短的小梗（参考视频里没有明显大叶子）。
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
  const stemTop = BODY.orangeRy * 0.48 + BODY.orangeRy;
  const stem = makeMesh(
    "Stem",
    tube(
      [
        [0.0, stemTop - 0.015, 0.005],
        [0.006, stemTop + 0.045, 0.0],
        [0.035, stemTop + 0.055, 0.008],
      ],
      0.011,
      14,
      6,
    ),
    "stem",
  );
  hat.add(stem);
}

// 手臂：自然垂在身体两侧，末端圆润。
for (const side of [-1, 1]) {
  const suffix = side < 0 ? "L" : "R";
  const arm = makeGroup(`Arm${suffix}`, [side * LAYOUT.armX, LAYOUT.armY, LAYOUT.armZ]);
  arm.rotation.z = side * LAYOUT.armRestAngle;
  const armMesh = makeMesh(
    `ArmShape${suffix}`,
    armGeometry(),
    "body",
  );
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
  generator: "capybara-lulu procedural model (video reference)",
  style: "warm matte plush PBR",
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
  style: "warm matte plush PBR",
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
