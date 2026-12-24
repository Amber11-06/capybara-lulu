import { z } from "zod";

export const draftTaskSchema = z.object({
  id: z.string().min(1),
  title: z.string().trim().min(1, "标题不能为空").max(200, "标题过长"),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "日期格式应为 YYYY-MM-DD"),
  start: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "开始时间格式应为 HH:mm"),
  end: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "结束时间格式应为 HH:mm"),
  plannedMinutes: z.number().int().min(1, "时长至少 1 分钟").max(1440, "单次时长最多 24 小时"),
  repeat: z.string().nullable().optional(),
  priority: z.enum(["low", "normal", "high"]),
  confidence: z.enum(["high", "low"]),
  notes: z.string(),
  sourceLine: z.string().nullable().optional(),
});

export type DraftTaskInput = z.infer<typeof draftTaskSchema>;

export function validateDraftTasks(tasks: unknown[]) {
  return z.array(draftTaskSchema).safeParse(tasks);
}
