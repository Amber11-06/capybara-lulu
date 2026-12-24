/**
 * 水豚噜噜的桌宠外观配置。
 *
 * - colors / material / light / anim 在运行时读取，改完刷新前端即可看到效果。
 * - proportions 同时被 scripts/model/build-model.mjs 读取；调整比例后需要重新运行
 *   `npm run build:model` 生成新的 GLB。
 *
 * 目标风格：按参考视频重做的暖色毛绒/软胶质感——暖黄身体、长在脸上的大块橙色嘴筒、
 * 淡紫眼白与黑色大瞳孔、焦糖色短裤、鼠尾草绿斜挎带和挂着脸颊的小水豚包。
 */
export interface LuluTheme {
  colors: {
    body: string;
    belly: string;
    muzzleLight: string;
    muzzle: string;
    shorts: string;
    orange: string;
    leaf: string;
    stem: string;
    eyeWhite: string;
    iris: string;
    irisLight: string;
    pupil: string;
    mouth: string;
    mouthInside: string;
    teeth: string;
    blush: string;
    eyeRim: string;
    eyeLine: string;
    earInner: string;
    highlight: string;
    shadow: string;
    strap: string;
    pouch: string;
    pouchGreen: string;
    pouchNose: string;
    pouchCheek: string;
  };
  material: {
    roughness: number;
    metalness: number;
    clearcoat: number;
    clearcoatRoughness: number;
    sheen: number;
    sheenColor: string;
    eyeRoughness: number;
    eyeClearcoat: number;
    eyeClearcoatRoughness: number;
  };
  proportions: {
    headWidth: number;
    headHeight: number;
    headDepth: number;
    muzzleWidth: number;
    muzzleHeight: number;
    muzzleDepth: number;
    earSize: number;
    bodyWidth: number;
    bodyHeight: number;
    bodyDepth: number;
    shortsHeight: number;
    shortsWidth: number;
    legHeight: number;
    orangeRadius: number;
  };
  anim: {
    breath: number;
    sway: number;
    blinkInterval: number;
    bounce: number;
    blinkDuration: number;
    earFollow: number;
    hatFollow: number;
  };
  light: {
    /**
     * 参考视频是明亮黄橙的毛绒/软胶质感；Neutral 比 ACES 更能保住饱和度。
     * 如果确实需要电影感高光，可以改为 "aces"。
     */
    toneMapping: "neutral" | "aces";
    hemisphereSky: string;
    hemisphereGround: string;
    hemisphereIntensity: number;
    keyColor: string;
    keyIntensity: number;
    keyPosition: [number, number, number];
    fillColor: string;
    fillIntensity: number;
    fillPosition: [number, number, number];
    rimColor: string;
    rimIntensity: number;
    rimPosition: [number, number, number];
    exposure: number;
  };
  shadow: {
    width: number;
    depth: number;
    opacity: number;
    color: string;
    y: number;
    z: number;
  };
}

export const luluTheme: LuluTheme = {
  colors: {
    body: "#F3B960",
    belly: "#F8D18A",
    muzzleLight: "#FFA63A",
    muzzle: "#F68012",
    shorts: "#BB7443",
    orange: "#EA932E",
    leaf: "#7D9E57",
    stem: "#6D7839",
    eyeWhite: "#BEB7E0",
    iris: "#201C3A",
    irisLight: "#463F69",
    pupil: "#07060B",
    mouth: "#4F2817",
    mouthInside: "#2B1118",
    teeth: "#FFF8E8",
    blush: "#F2AF60",
    eyeRim: "#231D33",
    eyeLine: "#4A2717",
    earInner: "#EEC05C",
    highlight: "#FFFFFF",
    shadow: "#4A3220",
    strap: "#A6B58C",
    pouch: "#F0EBDF",
    pouchGreen: "#9CB585",
    pouchNose: "#E5879F",
    pouchCheek: "#ECA999",
  },
  material: {
    roughness: 0.68,
    metalness: 0,
    clearcoat: 0.03,
    clearcoatRoughness: 0.8,
    sheen: 0.12,
    sheenColor: "#FFD4A0",
    // 眼睛比身体更清透；高光小球本来就是白色，不靠环境反射制造眼神光。
    eyeRoughness: 0.13,
    eyeClearcoat: 0.5,
    eyeClearcoatRoughness: 0.15,
  },
  proportions: {
    headWidth: 1.24,
    headHeight: 0.76,
    headDepth: 0.97,
    muzzleWidth: 1.18,
    muzzleHeight: 0.54,
    muzzleDepth: 0.46,
    earSize: 0.2,
    bodyWidth: 1.02,
    bodyHeight: 0.9,
    bodyDepth: 0.95,
    shortsHeight: 0.4,
    shortsWidth: 1.04,
    legHeight: 0.27,
    orangeRadius: 0.2,
  },
  anim: {
    breath: 0.04,
    sway: 0.05,
    blinkInterval: 3.5,
    bounce: 1.0,
    blinkDuration: 0.11,
    earFollow: 0.45,
    hatFollow: 0.7,
  },
  light: {
    toneMapping: "neutral",
    hemisphereSky: "#FFF7EA",
    hemisphereGround: "#D4B08C",
    hemisphereIntensity: 1.35,
    keyColor: "#FFF8F0",
    keyIntensity: 2.5,
    keyPosition: [-3, 5, 4],
    fillColor: "#FFEAD8",
    fillIntensity: 0.95,
    fillPosition: [-3, 1.0, 6],
    rimColor: "#FFECD6",
    rimIntensity: 0.65,
    rimPosition: [2, 4, -5],
    exposure: 1.1,
  },
  shadow: {
    width: 2.2,
    depth: 0.88,
    opacity: 0.3,
    color: "#4A3322",
    y: 0.012,
    z: 0.03,
  },
};
