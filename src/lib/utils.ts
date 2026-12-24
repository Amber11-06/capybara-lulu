import { clsx, type ClassValue } from "clsx";

export function cn(...inputs: ClassValue[]): string {
  return clsx(inputs);
}

export function clampText(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max)}…` : value;
}

export function avatarTone(name: string): string {
  const tones = [
    "from-[#F4C95B] to-[#E6A43B]",
    "from-[#EFA7B5] to-[#DE8599]",
    "from-[#9FBE9C] to-[#6F9B6D]",
    "from-[#B9A8DD] to-[#9785C5]",
    "from-[#E8B58D] to-[#D28D5D]",
  ];
  let hash = 0;
  for (const char of name) hash = (hash + char.charCodeAt(0)) % tones.length;
  return tones[hash];
}

export function initialOf(name: string): string {
  return name.trim().slice(0, 1) || "我";
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
