/**
 * 生成品牌头像与 Tauri 应用图标。
 * 运行：npm run build:icon
 */
import sharp from "sharp";
import { mkdir, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "../..");

const FACE = `
  <g>
    <g transform="rotate(-24 154 163)">
      <ellipse cx="154" cy="163" rx="46" ry="63" fill="#FFD95B" stroke="#6B4826" stroke-width="15"/>
      <ellipse cx="154" cy="172" rx="21" ry="34" fill="#F1B640"/>
    </g>
    <g transform="rotate(24 358 163)">
      <ellipse cx="358" cy="163" rx="46" ry="63" fill="#FFD95B" stroke="#6B4826" stroke-width="15"/>
      <ellipse cx="358" cy="172" rx="21" ry="34" fill="#F1B640"/>
    </g>
    <circle cx="256" cy="262" r="202" fill="#FFD95B" stroke="#6B4826" stroke-width="16"/>
    <ellipse cx="256" cy="339" rx="172" ry="94" fill="#F6A43A" stroke="#6B4826" stroke-width="15"/>
    <ellipse cx="256" cy="343" rx="156" ry="78" fill="#F6A43A"/>
    <ellipse cx="112" cy="333" rx="28" ry="16" fill="#F7A8B8" opacity="0.72" transform="rotate(-18 112 333)"/>
    <ellipse cx="400" cy="333" rx="28" ry="16" fill="#F7A8B8" opacity="0.72" transform="rotate(18 400 333)"/>
    <g>
      <ellipse cx="185" cy="251" rx="45" ry="55" fill="#4F321A"/>
      <ellipse cx="185" cy="251" rx="36" ry="46" fill="#FFFFFF"/>
      <ellipse cx="183" cy="254" rx="28" ry="35" fill="#3E7ED7"/>
      <ellipse cx="183" cy="260" rx="19" ry="23" fill="#73B5F4"/>
      <ellipse cx="185" cy="249" rx="16" ry="22" fill="#211B20"/>
      <circle cx="174" cy="237" r="9" fill="#FFFFFF"/>
      <circle cx="194" cy="261" r="4.5" fill="#FFFFFF"/>
    </g>
    <g>
      <ellipse cx="327" cy="251" rx="45" ry="55" fill="#4F321A"/>
      <ellipse cx="327" cy="251" rx="36" ry="46" fill="#FFFFFF"/>
      <ellipse cx="329" cy="254" rx="28" ry="35" fill="#3E7ED7"/>
      <ellipse cx="329" cy="260" rx="19" ry="23" fill="#73B5F4"/>
      <ellipse cx="327" cy="249" rx="16" ry="22" fill="#211B20"/>
      <circle cx="316" cy="237" r="9" fill="#FFFFFF"/>
      <circle cx="336" cy="261" r="4.5" fill="#FFFFFF"/>
    </g>
    <path d="M218 383 Q256 413 294 383" fill="none" stroke="#6A3E1E" stroke-width="12" stroke-linecap="round"/>
    <g>
      <ellipse cx="256" cy="69" rx="72" ry="54" fill="#F7A42A" stroke="#6B4826" stroke-width="14"/>
      <path d="M260 25 C258 7 275 3 286 2" fill="none" stroke="#5F9745" stroke-width="13" stroke-linecap="round"/>
      <ellipse cx="311" cy="12" rx="23" ry="11" fill="#6DA54D" transform="rotate(-22 311 12)"/>
    </g>
  </g>
`;

const faceSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 460">${FACE}</svg>`;

const appSvg = `
<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#FFF9EE"/>
      <stop offset="0.55" stop-color="#F7EBD8"/>
      <stop offset="1" stop-color="#EFDDC1"/>
    </linearGradient>
    <radialGradient id="glow" cx="50%" cy="46%" r="48%">
      <stop offset="0" stop-color="#FFE9B0" stop-opacity="0.95"/>
      <stop offset="1" stop-color="#FFE9B0" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect x="28" y="28" width="968" height="968" rx="238" fill="url(#bg)"/>
  <circle cx="512" cy="500" r="430" fill="url(#glow)"/>
  <g transform="translate(5 72) scale(1.98)">${FACE}</g>
</svg>`;

await mkdir(resolve(ROOT, "public"), { recursive: true });
await mkdir(resolve(ROOT, "src/assets"), { recursive: true });
await mkdir(resolve(ROOT, "scripts/icons"), { recursive: true });
await writeFile(resolve(ROOT, "scripts/icons/lulu-face.svg"), faceSvg);
await writeFile(resolve(ROOT, "scripts/icons/app-icon.svg"), appSvg);

await sharp(Buffer.from(faceSvg)).resize(512, 512).png().toFile(resolve(ROOT, "public/lulu-face.png"));
await sharp(Buffer.from(faceSvg)).resize(512, 512).png().toFile(resolve(ROOT, "src/assets/lulu-face.png"));
await sharp(Buffer.from(appSvg)).resize(1024, 1024).png().toFile(resolve(ROOT, "scripts/icons/app-icon.png"));
// A 32px favicon and a 180px apple-touch-style icon for good measure.
await sharp(Buffer.from(appSvg)).resize(180, 180).png().toFile(resolve(ROOT, "public/apple-touch-icon.png"));
await sharp(Buffer.from(appSvg)).resize(64, 64).png().toFile(resolve(ROOT, "public/favicon.png"));

const tauriCli = resolve(ROOT, "node_modules/@tauri-apps/cli/tauri.js");
try {
  execFileSync(process.execPath, [tauriCli, "icon", resolve(ROOT, "scripts/icons/app-icon.png")], {
    cwd: ROOT,
    stdio: "inherit",
  });
} catch (error) {
  console.warn("tauri icon 生成失败，可稍后重试：", error.message);
}

console.log("icons generated");
