/**
 * 水豚噜噜的桌宠外观配置。
 *
 * - colors / material / light / anim 在运行时读取，改完刷新前端即可看到效果。
 * - proportions 同时被 scripts/model/build-model.mjs 读取；调整比例后需要重新运行
 *   `npm run build:model` 生成新的 GLB。
 *
 * 目标风格：抖音“合养精灵 / 小火人”里的基础造型——圆头、大块橙色嘴筒、小圆眼、
 * 黄白身体、橙色短裤和头顶带绿芽的小橘子。
 */
export interface LuluTheme {
  colors: {
    body: string;
    belly: string;
    muzzleLight: string;
    muzzle: string;
    muzzleDeep: string;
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
    /** 画布最终输出的饱和度；Neutral 色调映射会压淡高光色，这里补回参考图的鲜亮黄橙。 */
    saturation: number;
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
    body: "#FFD400",
    belly: "#FFDC3A",
    muzzleLight: "#FFA22C",
    muzzle: "#E47928",
    muzzleDeep: "#DD6C22",
    shorts: "#C68B5E",
    orange: "#EDA25E",
    leaf: "#86C84E",
    stem: "#72A83B",
    eyeWhite: "#9BBCFF",
    iris: "#5A71CE",
    irisLight: "#6B7399",
    pupil: "#141212",
    mouth: "#C2681E",
    mouthInside: "#5A2418",
    teeth: "#FFF7E6",
    blush: "#F2AF60",
    eyeRim: "#647ABA",
    eyeLine: "#4A2717",
    earInner: "#E89A4C",
    highlight: "#FFFFFF",
    shadow: "#4A3220",
  },
  material: {
    roughness: 0.6,
    metalness: 0,
    clearcoat: 0.03,
    clearcoatRoughness: 0.7,
    sheen: 0.035,
    sheenColor: "#FFD8A8",
    // 眼睛比身体更清透；高光小球本来就是白色，不靠环境反射制造眼神光。
    eyeRoughness: 0.13,
    eyeClearcoat: 0.5,
    eyeClearcoatRoughness: 0.15,
  },
  proportions: {
    headWidth: 1.1,
    headHeight: 0.86,
    headDepth: 0.8,
    muzzleWidth: 1.0,
    muzzleHeight: 0.58,
    muzzleDepth: 0.46,
    earSize: 0.14,
    bodyWidth: 1.02,
    bodyHeight: 0.9,
    bodyDepth: 0.95,
    shortsHeight: 0.51,
    shortsWidth: 1.01,
    legHeight: 0.24,
    orangeRadius: 0.18,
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
    hemisphereSky: "#FFE9A8",
    hemisphereGround: "#E9AE61",
    hemisphereIntensity: 2.05,
    keyColor: "#FFD784",
    keyIntensity: 3.3,
    keyPosition: [-2.5, 5, 6],
    fillColor: "#FFC987",
    fillIntensity: 1.5,
    fillPosition: [-2.5, 1.5, 7],
    rimColor: "#FFC782",
    rimIntensity: 0.8,
    rimPosition: [2, 4, -5],
    exposure: 1.4,
    saturation: 1.35,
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
