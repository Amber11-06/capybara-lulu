import { describe, expect, it } from "vitest";
import { validateDraftTasks } from "./schema";

const validDraft = {
  id: "draft-1",
  title: "背单词",
  date: "2026-12-24",
  start: "08:00",
  end: "08:40",
  plannedMinutes: 40,
  repeat: "FREQ=DAILY",
  priority: "high",
  confidence: "high",
  notes: "",
};

describe("draft validation", () => {
  it("accepts a complete draft", () => {
    expect(validateDraftTasks([validDraft]).success).toBe(true);
  });

  it("rejects a bad date or empty title", () => {
    const result = validateDraftTasks([
      { ...validDraft, date: "2026/12/24" },
      { ...validDraft, title: "   " },
    ]);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.length).toBeGreaterThanOrEqual(2);
    }
  });

  it("requires a valid time format and duration", () => {
    const result = validateDraftTasks([
      { ...validDraft, start: "25:00" },
      { ...validDraft, plannedMinutes: 0 },
    ]);
    expect(result.success).toBe(false);
  });
});
