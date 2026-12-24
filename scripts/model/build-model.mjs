/**
 * 水豚噜噜 3D 模型生成器
 * ------------------------------------------------------------
 * 这个脚本用程序化几何（球体、胶囊、旋转体、管状曲线）拼出噜噜，
 * 再导出为静态 GLB。所有可动画的部位都是独立命名节点：
 *
 *   CapybaraLulu
 *   ├─ Torso / Shorts / WaistBand
 *   ├─ Head
 *   │  ├─ HeadShape / Muzzle / Mouth / BlushL / BlushR
 *   │  ├─ EarL / EarR
 *   │  ├─ EyeSlotL -> EyeL / ClosedEyeL / HappyEyeL
 *   │  ├─ EyeSlotR -> EyeR / ClosedEyeR / HappyEyeR
 *   │  └─ Hat -> Orange / Stem / Leaf
 *   ├─ ArmL / ArmR
 *   └─ LegL / LegR
 *
 * 运行：npm run build:model
 */
import * as THREE from "three";
import { Document, NodeIO } from "@gltf-transform/core";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "../..");

const PALETTE = {
  yellow: "#FFD95B",
  yellowWarm: "#F6C64B",
  earInner: "#F1B640",
  muzzle: "#F6A43A",
  shorts: "#EF8E36",
  shortsDark: "#DD7A27",
  fruit: "#F7A42A",
  leaf: "#6DA54D",
  stem: "#5F9745",
  mouth: "#6A3E1E",
  eyeRim: "#4F321A",
  sclera: "#FFFFFF",
  iris: "#3E7ED7",
  irisLight: "#73B5F4",
  pupil: "#211B20",
  highlight: "#FFFFFF",
  blush: "#F7A8B8",
  shadow: "#5E3B1B",
};

const materials = new Map();
function material(doc, name) {
  if (materials.has(name)) return materials.get(name);
  const hex = PALETTE[name] ?? "#FF00FF";
  const color = new THREE.Color(hex);
  const mat = doc
    .createMaterial(`Mat_${name}`)
    .setBaseColorFactor([color.r, color.g, color.b, name === "blush" ? 0.74 : 1])
    .setMetallicFactor(0)
    .setRoughnessFactor(name === "eyeRim" || name === "pupil" || name === "mouth" ? 0.65 : 0.88);
  if (name === "blush") mat.setAlphaMode("BLEND").setDoubleSided(false);
  materials.set(name, mat);
  return mat;
}

// ---------- geometry helpers ----------
function ellipsoid(rx, ry, rz, options = {}) {
  const { widthSegments = 28, heightSegments = 18, phiStart = 0, phiLength = Math.PI * 2 } = options;
  const geometry = new THREE.SphereGeometry(1, widthSegments, heightSegments, phiStart, phiLength);
  geometry.scale(rx, ry, rz);
  return geometry;
}

function capsule(radius, length, options = {}) {
  const { radialSegments = 20, capSegments = 8 } = options;
  return new THREE.CapsuleGeometry(radius, length, capSegments, radialSegments);
}

function lathe(profile, { segments = 40, depth = 0.86 } = {}) {
  const points = profile.map(([radius, y]) => new THREE.Vector2(Math.max(radius, 0.0001), y));
  const geometry = new THREE.LatheGeometry(points, segments);
  geometry.scale(1, 1, depth);
  return geometry;
}

function tube(points, radius = 0.015, tubularSegments = 20, radialSegments = 6) {
  const curve = new THREE.CatmullRomCurve3(points.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
  return new THREE.TubeGeometry(curve, tubularSegments, radius, radialSegments, false);
}

/** @param {string} name @param {THREE.BufferGeometry} geometry @param {string} matName */
function makeMesh(name, geometry, matName) {
  const mesh = new THREE.Mesh(geometry, { name: matName, color: new THREE.Color(PALETTE[matName]) });
  mesh.name = name;
  mesh.userData.matName = matName;
  return mesh;
}

/** @param {string} name @param {[number,number,number]} [position] */
function makeGroup(name, position = [0, 0, 0]) {
  const group = new THREE.Group();
  group.name = name;
  group.position.set(...position);
  return group;
}

// ---------- palette materials referenced by makeMesh (Three-only placeholder) ----------
// glTF materials are created at export time; we use a custom mesh paint function below.
function paint(object) {
  object.traverse((child) => {
    if (child.isMesh) {
      const matName = child.userData.matName;
      child.material = new THREE.MeshBasicMaterial({
        color: new THREE.Color(PALETTE[matName] ?? "#ff00ff"),
        transparent: matName === "blush",
        opacity: matName === "blush" ? 0.74 : 1,
      });
      child.userData.matName = matName;
    }
  });
}

// ---------- the capybara ----------
const root = makeGroup("CapybaraLulu");

// Torso: pear / mochi body
const torsoProfile = [
  [0.0, 0.14],
  [0.34, 0.13],
  [0.52, 0.19],
  [0.64, 0.31],
  [0.72, 0.47],
  [0.75, 0.64],
  [0.73, 0.80],
  [0.66, 0.96],
  [0.54, 1.10],
  [0.36, 1.22],
  [0.0, 1.30],
];
const torso = makeMesh("Torso", lathe(torsoProfile, { depth: 0.84 }), "yellow");
root.add(torso);

// Orange shorts shell — another lathe, a hair wider than the torso
const shortsProfile = [
  [0.0, 0.06],
  [0.32, 0.055],
  [0.53, 0.105],
  [0.68, 0.22],
  [0.755, 0.38],
  [0.775, 0.52],
  [0.77, 0.62],
];
const shorts = makeMesh("Shorts", lathe(shortsProfile, { depth: 0.86 }), "shorts");
root.add(shorts);

// Shorts waistband (torus ring)
{
  const bandGeometry = new THREE.TorusGeometry(0.762, 0.028, 10, 48);
  bandGeometry.rotateX(Math.PI / 2);
  bandGeometry.scale(1, 1, 0.86);
  const band = makeMesh("WaistBand", bandGeometry, "shortsDark");
  band.position.y = 0.612;
  root.add(band);
}

// Head (pivot at the neck-ish root)
const head = makeGroup("Head", [0, 1.1, 0]);
root.add(head);

const headShape = makeMesh("HeadShape", ellipsoid(0.93, 0.76, 0.8, { widthSegments: 36, heightSegments: 24 }), "yellow");
headShape.position.y = 0.57;
head.add(headShape);

// Big orange muzzle / snout
const muzzle = makeMesh("Muzzle", ellipsoid(0.7, 0.34, 0.48, { widthSegments: 32, heightSegments: 20 }), "muzzle");
muzzle.position.set(0, 0.285, 0.56);
head.add(muzzle);

// Smile — a soft curve on the muzzle
{
  const smile = tube(
    [
      [-0.16, 0.01, 0],
      [-0.08, -0.035, 0],
      [0, -0.055, 0],
      [0.08, -0.035, 0],
      [0.16, 0.01, 0],
    ],
    0.014,
    24,
    7,
  );
  const mouth = makeMesh("Mouth", smile, "mouth");
  mouth.position.set(0, 0.24, 1.035);
  head.add(mouth);
}

// Blush
for (const side of [-1, 1]) {
  const blush = makeMesh(
    side < 0 ? "BlushL" : "BlushR",
    ellipsoid(0.12, 0.065, 0.028, { widthSegments: 20, heightSegments: 12 }),
    "blush",
  );
  blush.position.set(side * 0.67, 0.5, 0.555);
  blush.rotation.y = side * 0.42;
  head.add(blush);
}

// Ears
for (const side of [-1, 1]) {
  const ear = makeGroup(side < 0 ? "EarL" : "EarR", [side * 0.58, 1.16, -0.05]);
  ear.rotation.z = side * -0.34;
  const outer = makeMesh(side < 0 ? "EarOuterL" : "EarOuterR", ellipsoid(0.135, 0.22, 0.095, { widthSegments: 22, heightSegments: 14 }), "yellow");
  outer.position.y = 0.11;
  const inner = makeMesh(side < 0 ? "EarInnerL" : "EarInnerR", ellipsoid(0.07, 0.13, 0.03, { widthSegments: 18, heightSegments: 12 }), "earInner");
  inner.position.set(0, 0.125, 0.075);
  ear.add(outer, inner);
  head.add(ear);
}

// Eyes — slots hold the open eye, the blink line, and the happy arc
for (const side of [-1, 1]) {
  const suffix = side < 0 ? "L" : "R";
  const slot = makeGroup(`EyeSlot${suffix}`, [side * 0.36, 0.74, 0.725]);
  slot.rotation.y = side * 0.17;
  slot.rotation.x = 0.06;
  head.add(slot);

  const eye = makeGroup(`Eye${suffix}`);
  slot.add(eye);

  const rim = makeMesh(`EyeRim${suffix}`, ellipsoid(0.158, 0.192, 0.065, { widthSegments: 26, heightSegments: 18 }), "eyeRim");
  rim.position.z = -0.012;
  eye.add(rim);

  const sclera = makeMesh(`Sclera${suffix}`, ellipsoid(0.145, 0.178, 0.065, { widthSegments: 26, heightSegments: 18 }), "sclera");
  eye.add(sclera);

  const pupil = makeGroup(`Pupil${suffix}`, [side * -0.01, 0.0, 0.055]);
  eye.add(pupil);
  const iris = makeMesh(`Iris${suffix}`, ellipsoid(0.108, 0.128, 0.036, { widthSegments: 24, heightSegments: 16 }), "iris");
  pupil.add(iris);
  const irisGlow = makeMesh(`IrisGlow${suffix}`, ellipsoid(0.075, 0.08, 0.028, { widthSegments: 20, heightSegments: 14 }), "irisLight");
  irisGlow.position.set(side * 0.008, -0.035, 0.024);
  pupil.add(irisGlow);
  const pupilCore = makeMesh(`PupilCore${suffix}`, ellipsoid(0.062, 0.08, 0.03, { widthSegments: 22, heightSegments: 16 }), "pupil");
  pupilCore.position.set(side * 0.005, 0.005, 0.035);
  pupil.add(pupilCore);
  const glint = makeMesh(`Glint${suffix}`, ellipsoid(0.028, 0.033, 0.02, { widthSegments: 16, heightSegments: 12 }), "highlight");
  glint.position.set(-0.035, 0.055, 0.066);
  pupil.add(glint);
  const glintSmall = makeMesh(`GlintSmall${suffix}`, ellipsoid(0.013, 0.015, 0.012, { widthSegments: 12, heightSegments: 10 }), "highlight");
  glintSmall.position.set(0.045, -0.045, 0.063);
  pupil.add(glintSmall);

  // Closed-eye "smile" curves (hidden by default at runtime)
  const happy = tube(
    [
      [-0.105, 0.018, 0.086],
      [-0.06, 0.09, 0.095],
      [0, 0.112, 0.098],
      [0.06, 0.09, 0.095],
      [0.105, 0.018, 0.086],
    ],
    0.016,
    20,
    7,
  );
  const happyEye = makeMesh(`HappyEye${suffix}`, happy, "eyeRim");
  slot.add(happyEye);
  happyEye.visible = false;

  const closed = tube(
    [
      [-0.1, 0.025, 0.086],
      [-0.055, -0.04, 0.095],
      [0, -0.058, 0.1],
      [0.055, -0.04, 0.095],
      [0.1, 0.025, 0.086],
    ],
    0.014,
    20,
    7,
  );
  const closedEye = makeMesh(`ClosedEye${suffix}`, closed, "eyeRim");
  slot.add(closedEye);
  closedEye.visible = false;
}

// Hat — a little orange with a green stem and leaf
{
  const hat = makeGroup("Hat", [0, 1.275, 0.01]);
  head.add(hat);
  const orange = makeMesh("Orange", ellipsoid(0.27, 0.215, 0.27, { widthSegments: 28, heightSegments: 20 }), "fruit");
  orange.position.y = 0.125;
  hat.add(orange);
  // tiny dimple detail
  const dimple = makeMesh("OrangeDimple", ellipsoid(0.035, 0.018, 0.035, { widthSegments: 12, heightSegments: 8 }), "shortsDark");
  dimple.position.set(0, 0.335, 0);
  hat.add(dimple);
  const stem = makeMesh("Stem", capsule(0.027, 0.065, { radialSegments: 10, capSegments: 5 }), "stem");
  stem.position.set(0.015, 0.375, 0);
  stem.rotation.z = -0.24;
  hat.add(stem);
  const leaf = makeMesh("Leaf", ellipsoid(0.11, 0.026, 0.058, { widthSegments: 18, heightSegments: 10 }), "leaf");
  leaf.position.set(0.12, 0.402, 0.02);
  leaf.rotation.z = -0.42;
  leaf.rotation.y = 0.35;
  hat.add(leaf);
}

// Arms
for (const side of [-1, 1]) {
  const arm = makeGroup(side < 0 ? "ArmL" : "ArmR", [side * 0.71, 1.02, 0.02]);
  arm.rotation.z = side * 0.24;
  const armMesh = makeMesh(
    side < 0 ? "ArmShapeL" : "ArmShapeR",
    capsule(0.148, 0.24, { radialSegments: 20, capSegments: 7 }),
    "yellow",
  );
  armMesh.position.set(side * 0.015, -0.22, 0.02);
  arm.add(armMesh);
  root.add(arm);
}

// Feet / legs
for (const side of [-1, 1]) {
  const leg = makeGroup(side < 0 ? "LegL" : "LegR", [side * 0.32, 0.16, 0.05]);
  const foot = makeMesh(
    side < 0 ? "FootL" : "FootR",
    ellipsoid(0.225, 0.125, 0.29, { widthSegments: 24, heightSegments: 16 }),
    "yellow",
  );
  foot.position.set(side * 0.01, -0.04, 0.09);
  leg.add(foot);
  root.add(leg);
}

paint(root);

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

// ---------- export to glTF ----------
const doc = new Document();
const scene = doc.createScene("LuluScene");
const buffer = doc.createBuffer("Buffer");

function accessorFor(attribute) {
  const array = attribute.array;
  const itemSize = attribute.itemSize;
  const type = itemSize === 4 ? "VEC4" : "VEC3";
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
  const gltfMaterial = material(doc, matName);
  const primitive = doc.createPrimitive().setMaterial(gltfMaterial);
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
rootNode.setExtras({ generator: "capybara-lulu procedural model", triangles: totalTriangles });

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

// A small manifest helps QA and documents in the README.
const manifest = {
  name: "水豚噜噜",
  generator: "scripts/model/build-model.mjs",
  format: "glTF 2.0 binary",
  triangles: totalTriangles,
  bytes: glb.byteLength,
  nodeNames: [],
  palette: PALETTE,
};
root.traverse((node) => {
  if (node.name) manifest.nodeNames.push(node.name);
});
await writeFile(resolve(ROOT, "public/models/capybara-lulu.manifest.json"), JSON.stringify(manifest, null, 2));
console.log(JSON.stringify({ outFiles, triangles: totalTriangles, bytes: glb.byteLength, sizeKb: Math.round(glb.byteLength / 1024) }, null, 2));
