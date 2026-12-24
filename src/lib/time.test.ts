import { describe, expect, it } from "vitest";
import {
  addDays,
  addMinutesToTime,
  businessDate,
  formatClock,
  formatDuration,
  localDateString,
  minutesBetweenTimes,
  relativeTime,
} from "./time";

describe("time helpers", () => {
  it("formats clocks and durations", () => {
    expect(formatClock(0)).toBe("00:00");
    expect(formatClock(125)).toBe("02:05");
    expect(formatClock(3725)).toBe("1:02:05");
    expect(formatDuration(2400)).toBe("40 分钟");
    expect(formatDuration(3900)).toBe("1 小时 5 分钟");
  });

  it("uses 04:00 as the local business-day boundary", () => {
    expect(businessDate(new Date(2026, 11, 24, 3, 59, 0))).toBe("2026-12-23");
    expect(businessDate(new Date(2026, 11, 24, 4, 0, 0))).toBe("2026-12-24");
    expect(businessDate(new Date(2026, 11, 23, 23, 59, 59))).toBe("2026-12-23");
  });

  it("adds days and minutes across month boundaries", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addMinutesToTime("23:40", 40)).toBe("00:20");
    expect(minutesBetweenTimes("23:40", "00:20")).toBe(40);
  });

  it("describes recent timestamps in local time", () => {
    const now = new Date(2026, 11, 23, 20, 0, 0);
    expect(relativeTime(new Date(2026, 11, 23, 19, 45, 0).toISOString(), now)).toBe("15 分钟前");
    expect(relativeTime(new Date(2026, 11, 22, 19, 0, 0).toISOString(), now)).toBe("昨天 19:00");
    expect(localDateString(new Date(2026, 0, 5))).toBe("2026-01-05");
  });
});
