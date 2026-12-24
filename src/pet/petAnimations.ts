import * as THREE from "three";
import type { PetMood } from "@/lib/types";
import type { TransientState } from "@/store/petStore";
import type { LuluTheme } from "./petTheme";

/** GLB 里用于驱动动画的节点，名称与 scripts/model/build-model.mjs 保持一致。 */
export interface LuluRig {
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
  upperLidL: THREE.Object3D;
  upperLidR: THREE.Object3D;
  pupilL: THREE.Object3D;
  pupilR: THREE.Object3D;
  mouth: THREE.Object3D;
  openMouth: THREE.Object3D;
  teeth: THREE.Object3D;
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
    pupilLZ: number;
    pupilRX: number;
    pupilRY: number;
    pupilRZ: number;
  };
}

export interface BlinkState {
  next: number;
  until: number;
}

export interface FollowState {
  headX: number;
  headZ: number;
}

export interface LuluPoseInput {
  root: THREE.Group;
  rig: LuluRig;
  theme: LuluTheme;
  mood: PetMood;
  transient: TransientState | null;
  nowMs: number;
  delta: number;
  cursorInside: boolean;
  cursorX: number;
  cursorY: number;
  blink: BlinkState;
  follow: FollowState;
}

const clamp = THREE.MathUtils.clamp;
const damp = THREE.MathUtils.damp;

export function createBlinkState(theme: LuluTheme, nowMs = performance.now()): BlinkState {
  return { next: nowMs + theme.anim.blinkInterval * 1000, until: 0 };
}

export function createFollowState(): FollowState {
  return { headX: 0, headZ: 0 };
}

/**
 * 保留原先的 PetMood / 优先级接口，只把姿态参数换成 petTheme 的数据。
 * 注意：PetMood 状态机本身在 store 里，不在本文件中。
 */
export function updateLuluPose({
  root,
  rig,
  theme,
  mood,
  transient,
  nowMs,
  delta,
  cursorInside,
  cursorX,
  cursorY,
  blink,
  follow,
}: LuluPoseInput) {
  const dt = Math.min(Math.max(delta, 0), 0.12);
  const time = nowMs / 1000;
  const anim = theme.anim;
  const env = transient
    ? Math.sin(Math.PI * clamp((nowMs - transient.startedAt) / transient.duration, 0, 1))
    : 0;
  const p = transient
    ? clamp((nowMs - transient.startedAt) / transient.duration, 0, 1)
    : 0;

  let lidMode: "open" | "closed" | "happy" = "open";
  if (mood === "paused" || mood === "sleep") lidMode = "closed";
  if (mood === "petted" || mood === "celebrate") lidMode = "happy";

  // 眨眼通过眼球纵向缩放完成；固定的 UpperLid 上眼睑负责半睁的神态。
  if (lidMode === "open") {
    if (nowMs > blink.next) {
      blink.until = nowMs + anim.blinkDuration * 1000;
      blink.next = nowMs + anim.blinkInterval * 1000 * (0.65 + Math.random() * 0.7);
    }
  } else {
    blink.until = 0;
    blink.next = nowMs + anim.blinkInterval * 1000;
  }
  const blinkFactor = lidMode === "open" && nowMs < blink.until ? 0.12 : 1;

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

  const lookX = cursorInside ? clamp((cursorX - 160) / 160, -1, 1) : 0;
  const lookY = cursorInside ? clamp((218 - cursorY) / 190, -1, 1) : 0;
  const lookActive = mood === "idle" || mood === "focus";
  if (lookActive) {
    pupilX = lookX * 0.03;
    pupilY = lookY * 0.022;
    headRy += lookX * 0.045;
    headRx += -lookY * 0.028;
  }

  // 呼吸：默认振幅来自主题；睡眠/暂停更轻。
  const breathFactor: Record<PetMood, number> = {
    idle: 1,
    focus: 0.7,
    paused: 0.55,
    sleep: 0.8,
    dragged: 0.35,
    petted: 0.5,
    remind: 0.4,
    celebrate: 0.5,
  };
  const breathe = Math.sin(time * 2.0) * anim.breath * breathFactor[mood];
  rootScaleY = 1 + breathe;
  rootScaleX = 1 - breathe * 0.3;
  rootScaleZ = 1 - breathe * 0.3;

  const bounce = anim.bounce;
  const sway = anim.sway;

  switch (mood) {
    case "idle": {
      rootRotZ = Math.sin(time * 1.2) * sway;
      eyeDroop = 0.97;
      headRx += Math.sin(time * 1.25) * sway * 0.3;
      headRz += Math.sin(time * 0.8 + 0.6) * sway * 0.45;
      const earTwitch = Math.pow(Math.max(0, Math.sin(time * 0.65 + 0.4)), 18) * 0.45;
      earOut -= earTwitch;
      armLOut += Math.sin(time * 1.1) * sway * 0.32;
      armROut -= Math.sin(time * 1.1) * sway * 0.32;
      hatZ += Math.sin(time * 1.05 + 0.4) * sway * 0.5;
      break;
    }
    case "focus": {
      rootRotZ = Math.sin(time * 0.9) * sway * 0.35;
      rootY -= 0.015;
      headRx += 0.085 + Math.sin(time * 3.1) * 0.012;
      headRy += Math.sin(time * 1.4) * 0.018;
      armLOut += 0.08;
      armROut -= 0.08;
      eyeDroop = 0.92;
      hatZ += Math.sin(time * 3.1) * 0.028;
      mouthScale = 0.92;
      break;
    }
    case "paused": {
      rootRotZ = Math.sin(time * 0.8) * sway * 0.25;
      rootY -= 0.035;
      headRx += 0.12;
      headRz += 0.04;
      earOut += 0.12;
      armLOut -= 0.08;
      armROut += 0.08;
      mouthScale = 0.8;
      hatX += 0.05;
      break;
    }
    case "sleep": {
      rootRotZ = Math.sin(time * 0.7) * sway * 0.18;
      rootY -= 0.045;
      headRx += 0.15;
      headRz += 0.11;
      earOut += 0.14;
      armLOut -= 0.12;
      armROut += 0.12;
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
      rootY += env * 0.035 * bounce + Math.sin(p * Math.PI * 2) * 0.008;
      rootRotZ = Math.sin(p * Math.PI * 2) * 0.035 + Math.sin(time * 1.2) * sway * 0.3;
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
      rootY += 0.06 * hop * bounce;
      rootRotZ = Math.sin(p * Math.PI * 4) * 0.03;
      rootRotY = Math.sin(p * Math.PI * 2) * 0.05;
      headRz = Math.sin(p * Math.PI * 6) * 0.06;
      earOut -= 0.12 * env;
      armUp = env;
      armWave = Math.sin(p * Math.PI * 6) * 0.24;
      hatZ = Math.sin(p * Math.PI * 4) * 0.1;
      eyeScale = 1.04;
      mouthScale = 1.14;
      break;
    }
    case "celebrate": {
      const hop = Math.abs(Math.sin(Math.PI * p * 2.5)) * (1 - p * 0.15);
      rootY += 0.14 * hop * bounce;
      rootRotY = Math.sin(p * Math.PI * 3) * 0.34;
      rootRotZ = Math.sin(p * Math.PI * 5) * 0.04;
      earOut -= 0.12 * env;
      armUp = env * 0.95;
      armWave = Math.sin(p * Math.PI * 8) * 0.26;
      headRz = Math.sin(p * Math.PI * 4) * 0.07;
      hatZ = Math.sin(p * Math.PI * 5) * 0.12;
      mouthScale = 1.2;
      break;
    }
  }

  // 次级运动：耳朵和橘子稍微滞后于头部，形成软胶玩具的跟随感。
  follow.headX = damp(follow.headX, headRx, 4.5, dt);
  follow.headZ = damp(follow.headZ, headRz, 5.0, dt);
  const lagX = headRx - follow.headX;
  const lagZ = headRz - follow.headZ;

  root.position.y = damp(root.position.y, rootY, 16, dt);
  root.rotation.x = damp(root.rotation.x, rootRotX, 14, dt);
  root.rotation.y = damp(root.rotation.y, rootRotY, 14, dt);
  root.rotation.z = damp(root.rotation.z, rootRotZ, 14, dt);
  root.scale.x = damp(root.scale.x, rootScaleX, 10, dt);
  root.scale.y = damp(root.scale.y, rootScaleY, 10, dt);
  root.scale.z = damp(root.scale.z, rootScaleZ, 10, dt);

  rig.head.rotation.x = damp(rig.head.rotation.x, headRx, 12, dt);
  rig.head.rotation.y = damp(rig.head.rotation.y, headRy, 12, dt);
  rig.head.rotation.z = damp(rig.head.rotation.z, headRz, 12, dt);
  rig.earL.rotation.z = damp(
    rig.earL.rotation.z,
    rig.base.earLZ + earOut - lagZ * anim.earFollow,
    12,
    dt,
  );
  rig.earR.rotation.z = damp(
    rig.earR.rotation.z,
    rig.base.earRZ - earOut - lagZ * anim.earFollow,
    12,
    dt,
  );
  rig.armL.rotation.z = damp(
    rig.armL.rotation.z,
    rig.base.armLZ - armUp * 2.05 * bounce - armWave + armLOut,
    12,
    dt,
  );
  rig.armR.rotation.z = damp(
    rig.armR.rotation.z,
    rig.base.armRZ + armUp * 2.05 * bounce + armWave + armROut,
    12,
    dt,
  );
  rig.legL.rotation.x = damp(rig.legL.rotation.x, legSwing, 12, dt);
  rig.legR.rotation.x = damp(rig.legR.rotation.x, -legSwing, 12, dt);
  rig.legL.rotation.z = damp(rig.legL.rotation.z, legLOut, 12, dt);
  rig.legR.rotation.z = damp(rig.legR.rotation.z, legROut, 12, dt);
  rig.hat.rotation.z = damp(
    rig.hat.rotation.z,
    rig.base.hatZ + hatZ - lagZ * anim.hatFollow,
    11,
    dt,
  );
  rig.hat.rotation.x = damp(
    rig.hat.rotation.x,
    rig.base.hatX + hatX - lagX * anim.hatFollow,
    11,
    dt,
  );
  rig.hat.position.y = damp(rig.hat.position.y, rig.base.hatY + hatY, 12, dt);

  rig.eyeL.scale.x = damp(rig.eyeL.scale.x, eyeScale, 14, dt);
  rig.eyeR.scale.x = damp(rig.eyeR.scale.x, eyeScale, 14, dt);
  const eyeTargetY = lidMode === "open" ? eyeDroop * eyeScale * blinkFactor : eyeScale;
  const lidLambda = lidMode === "open" && blinkFactor < 1 ? 34 : 14;
  rig.eyeL.scale.y = damp(rig.eyeL.scale.y, eyeTargetY, lidLambda, dt);
  rig.eyeR.scale.y = damp(rig.eyeR.scale.y, eyeTargetY, lidLambda, dt);

  rig.pupilL.position.set(rig.base.pupilLX + pupilX, rig.base.pupilLY + pupilY, rig.base.pupilLZ);
  rig.pupilR.position.set(rig.base.pupilRX + pupilX, rig.base.pupilRY + pupilY, rig.base.pupilRZ);
  rig.mouth.scale.x = damp(rig.mouth.scale.x, mouthScale, 12, dt);
  rig.mouth.scale.y = damp(rig.mouth.scale.y, mouthScale, 12, dt);

  const happy = lidMode === "happy";
  const closed = lidMode === "closed";
  const mouthOpen = mood === "remind" || lidMode === "happy";
  rig.eyeL.visible = lidMode === "open";
  rig.eyeR.visible = lidMode === "open";
  rig.happyL.visible = happy;
  rig.happyR.visible = happy;
  rig.upperLidL.visible = lidMode === "open";
  rig.upperLidR.visible = lidMode === "open";
  rig.closedL.visible = closed;
  rig.closedR.visible = closed;
  rig.mouth.visible = !mouthOpen;
  rig.openMouth.visible = mouthOpen;
  rig.teeth.visible = mouthOpen;
}
