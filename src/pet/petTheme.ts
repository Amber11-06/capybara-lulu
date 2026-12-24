/**
 * 水豚噜噜的桌宠外观配置。
 *
 * - colors / material / light / anim 在运行时读取，改完刷新前端即可看到效果。
 * - proportions 同时被 scripts/model/build-model.mjs 读取；调整比例后需要重新运行
 *   `npm run build:model` 生成新的 GLB。
 *
 * 目标风格：无外描边、PBR 软胶/盲盒质感、亮黄与亮橙、柔光与柔和接触阴影。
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
     * 参考图是明亮黄橙的软胶质感；Neutral 比 ACES 更能保住饱和度。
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
    body: "#FFE24A",
    belly: "#FFF1A8",
    muzzleLight: "#FFC43D",
    muzzle: "#FF9B1A",
    shorts: "#FF8A1F",
    orange: "#FFA51F",
    leaf: "#7CB342",
    stem: "#6F9C3A",
    eyeWhite: "#FFFFFF",
    iris: "#4A90D9",
    irisLight: "#8ED0FF",
    pupil: "#111111",
    mouth: "#2B1B0E",
    blush: "#FFB38A",
    eyeRim: "#26334A",
    eyeLine: "#2B1B0E",
    earInner: "#FFD25A",
    highlight: "#FFFFFF",
    shadow: "#4A3322",
  },
  material: {
    roughness: 0.55,
    metalness: 0,
    clearcoat: 0.15,
    clearcoatRoughness: 0.6,
    sheen: 0.3,
    sheenColor: "#FFF3B0",
    // 眼睛比身体更清透；高光小球本来就是白色，不靠环境反射制造眼神光。
    eyeRoughness: 0.18,
    eyeClearcoat: 0.35,
    eyeClearcoatRoughness: 0.25,
  },
  proportions: {
    headWidth: 1.15,
    headHeight: 0.95,
    headDepth: 1.0,
    muzzleWidth: 0.92,
    muzzleHeight: 0.52,
    muzzleDepth: 0.55,
    earSize: 0.22,
    bodyWidth: 0.88,
    bodyHeight: 0.85,
    bodyDepth: 0.78,
    shortsHeight: 0.42,
    shortsWidth: 0.86,
    legHeight: 0.28,
    orangeRadius: 0.22,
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
    hemisphereSky: "#FFF8DC",
    hemisphereGround: "#FFCF99",
    hemisphereIntensity: 1.7,
    keyColor: "#FFF9EF",
    keyIntensity: 2.1,
    keyPosition: [3, 5, 4],
    fillColor: "#FFE0B2",
    fillIntensity: 0.75,
    fillPosition: [-4, 2, 4],
    rimColor: "#FFF2D6",
    rimIntensity: 0.4,
    rimPosition: [2, 4, -4],
    exposure: 1.15,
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
