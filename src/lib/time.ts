export const DAY_MS = 86_400_000;
export const BUSINESS_DAY_START_HOUR = 4;

export function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

/** 秒 → mm:ss 或 h:mm:ss */
export function formatClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  return hours > 0 ? `${hours}:${pad2(minutes)}:${pad2(seconds)}` : `${pad2(minutes)}:${pad2(seconds)}`;
}

/** 秒 → "1 小时 20 分钟" / "25 分钟" / "40 秒" */
export function formatDuration(seconds: number, compact = false): string {
  const safe = Math.max(0, Math.round(seconds));
  if (safe < 60) return compact ? `${safe}s` : `${safe} 秒`;
  const totalMinutes = Math.round(safe / 60);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours > 0 && minutes > 0) return compact ? `${hours}h${minutes}m` : `${hours} 小时 ${minutes} 分钟`;
  if (hours > 0) return compact ? `${hours}h` : `${hours} 小时`;
  return compact ? `${minutes}m` : `${minutes} 分钟`;
}

export function formatMinutes(seconds: number): string {
  const minutes = Math.round(Math.max(0, seconds) / 60);
  return `${minutes}`;
}

export function formatPercent(value: number): string {
  if (!Number.isFinite(value)) return "0%";
  return `${Math.round(value * 100)}%`;
}

export function formatPercentFromRatio(ratio: number): string {
  if (!Number.isFinite(ratio)) return "0%";
  return `${Math.round(ratio)}%`;
}

export function parseLocalDate(date: string): Date {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(year, (month ?? 1) - 1, day ?? 1);
}

export function localDateString(input: Date = new Date()): string {
  return `${input.getFullYear()}-${pad2(input.getMonth() + 1)}-${pad2(input.getDate())}`;
}

/** 业务日以本地时区 04:00 为分界（00:00–03:59 算前一天） */
export function businessDate(input: Date = new Date()): string {
  const shifted = new Date(input.getTime() - BUSINESS_DAY_START_HOUR * 3_600_000);
  return localDateString(shifted);
}

export function addDays(date: string, days: number): string {
  const value = parseLocalDate(date);
  value.setDate(value.getDate() + days);
  return localDateString(value);
}

export function daysBetween(from: string, to: string): number {
  const a = parseLocalDate(from).getTime();
  const b = parseLocalDate(to).getTime();
  return Math.round((b - a) / DAY_MS);
}

export function formatTime(iso: string | null | undefined): string {
  if (!iso) return "--:--";
  const value = new Date(iso);
  if (Number.isNaN(value.getTime())) return "--:--";
  return `${pad2(value.getHours())}:${pad2(value.getMinutes())}`;
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const value = new Date(iso);
  if (Number.isNaN(value.getTime())) return "—";
  return `${value.getMonth() + 1}月${value.getDate()}日 ${pad2(value.getHours())}:${pad2(value.getMinutes())}`;
}

export function formatDateCN(date: string): string {
  const value = parseLocalDate(date);
  return `${value.getMonth() + 1}月${value.getDate()}日`;
}

export function formatDateFull(date: string): string {
  const value = parseLocalDate(date);
  const week = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"][value.getDay()];
  return `${value.getFullYear()}年${value.getMonth() + 1}月${value.getDate()}日 · ${week}`;
}

export function formatDateShort(date: string): string {
  const value = parseLocalDate(date);
  return `${value.getMonth() + 1}/${value.getDate()}`;
}

export function weekdayCN(date: string): string {
  return ["周日", "周一", "周二", "周三", "周四", "周五", "周六"][parseLocalDate(date).getDay()];
}

export function relativeTime(iso: string | null | undefined, now: Date = new Date()): string {
  if (!iso) return "—";
  const value = new Date(iso);
  if (Number.isNaN(value.getTime())) return "—";
  const diff = now.getTime() - value.getTime();
  if (diff < 0) {
    return `${formatTime(iso)} 开始`;
  }
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 1) return "刚刚";
  if (minutes < 60) return `${minutes} 分钟前`;
  const hours = Math.floor(minutes / 60);
  const today = localDateString(now);
  const date = localDateString(value);
  if (date === today) return hours < 6 ? `${hours} 小时前` : `今天 ${formatTime(iso)}`;
  if (date === addDays(today, -1)) return `昨天 ${formatTime(iso)}`;
  const days = daysBetween(date, today);
  if (days <= 7) return `${days} 天前`;
  return formatDateCN(date);
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function timeToMinutes(value: string): number {
  const [hours, minutes] = value.split(":").map(Number);
  return (hours || 0) * 60 + (minutes || 0);
}

export function addMinutesToTime(start: string, minutes: number): string {
  const total = timeToMinutes(start) + Math.max(0, Math.round(minutes));
  const normalized = ((total % 1440) + 1440) % 1440;
  return `${pad2(Math.floor(normalized / 60))}:${pad2(normalized % 60)}`;
}

export function minutesBetweenTimes(start: string, end: string): number {
  const diff = timeToMinutes(end) - timeToMinutes(start);
  return diff > 0 ? diff : diff + 1440;
}

export function secondsUntil(iso: string, now: Date = new Date()): number {
  return Math.max(0, Math.floor((new Date(iso).getTime() - now.getTime()) / 1000));
}

export function greetingForNow(now: Date = new Date()): string {
  const hour = now.getHours();
  if (hour < 6) return "夜深了";
  if (hour < 9) return "早上好";
  if (hour < 12) return "上午好";
  if (hour < 14) return "中午好";
  if (hour < 18) return "下午好";
  return "晚上好";
}
