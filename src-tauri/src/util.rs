use anyhow::{anyhow, Result};
use chrono::{
    DateTime, Duration, Local, LocalResult, NaiveDate, NaiveTime, SecondsFormat,
    TimeZone, Timelike, Utc,
};

pub const BUSINESS_DAY_START_HOUR: i64 = 4;

pub fn now_utc() -> DateTime<Utc> {
    Utc::now()
}

pub fn fmt_utc(value: DateTime<Utc>) -> String {
    value.to_rfc3339_opts(SecondsFormat::Millis, true)
}

pub fn now_iso() -> String {
    fmt_utc(Utc::now())
}

pub fn parse_utc(value: &str) -> Option<DateTime<Utc>> {
    DateTime::parse_from_rfc3339(value)
        .ok()
        .map(|dt| dt.with_timezone(&Utc))
}

pub fn parse_local_date(value: &str) -> Result<NaiveDate> {
    NaiveDate::parse_from_str(value, "%Y-%m-%d").map_err(|err| anyhow!("日期格式应为 YYYY-MM-DD：{err}"))
}

pub fn parse_local_time(value: &str) -> Result<NaiveTime> {
    NaiveTime::parse_from_str(value, "%H:%M").map_err(|err| anyhow!("时间格式应为 HH:mm：{err}"))
}

/// 本地日期 + HH:mm → UTC 时刻
pub fn local_datetime_to_utc(date: &str, time: &str) -> Result<DateTime<Utc>> {
    let naive = parse_local_date(date)?.and_time(parse_local_time(time)?);
    match Local.from_local_datetime(&naive) {
        LocalResult::Single(value) => Ok(value.with_timezone(&Utc)),
        LocalResult::Ambiguous(first, second) => Ok(first.min(second).with_timezone(&Utc)),
        LocalResult::None => Err(anyhow!("本地时间不存在（夏令时切换）：{date} {time}")),
    }
}

/// 业务日以本地 04:00 分界
pub fn business_date_at(now: DateTime<Utc>) -> NaiveDate {
    let local = now.with_timezone(&Local).naive_local();
    (local - Duration::hours(BUSINESS_DAY_START_HOUR)).date()
}

pub fn business_date_string(now: DateTime<Utc>) -> String {
    business_date_at(now).format("%Y-%m-%d").to_string()
}

pub fn date_string(date: NaiveDate) -> String {
    date.format("%Y-%m-%d").to_string()
}

pub fn seconds_between(start: DateTime<Utc>, end: DateTime<Utc>) -> i64 {
    (end - start).num_seconds().max(0)
}

pub fn format_duration_zh(total_seconds: i64) -> String {
    let safe = total_seconds.max(0);
    if safe < 60 {
        return format!("{safe} 秒");
    }
    let minutes = (safe + 30) / 60;
    let hours = minutes / 60;
    let mins = minutes % 60;
    match (hours, mins) {
        (0, m) => format!("{m} 分钟"),
        (h, 0) => format!("{h} 小时"),
        (h, m) => format!("{h} 小时 {m} 分钟"),
    }
}

pub fn format_clock_zh(total_seconds: i64) -> String {
    let safe = total_seconds.max(0);
    let hours = safe / 3600;
    let minutes = (safe % 3600) / 60;
    let seconds = safe % 60;
    if hours > 0 {
        format!("{hours}:{minutes:02}:{seconds:02}")
    } else {
        format!("{minutes:02}:{seconds:02}")
    }
}

pub fn local_hm(utc: DateTime<Utc>) -> String {
    utc.with_timezone(&Local).format("%H:%M").to_string()
}

pub fn parse_report_time(value: &str) -> NaiveTime {
    NaiveTime::parse_from_str(value, "%H:%M:%S")
        .or_else(|_| NaiveTime::parse_from_str(value, "%H:%M"))
        .unwrap_or_else(|_| NaiveTime::from_hms_opt(23, 59, 50).expect("valid report time"))
}

pub fn now_local_hour() -> u32 {
    Local::now().hour()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn business_day_starts_at_four() {
        // 本地 2026-12-24 03:30 属于 2026-12-23 业务日。测试里用本地构造再转 UTC，
        // 这样不依赖测试机时区。
        let early = Local
            .with_ymd_and_hms(2026, 12, 24, 3, 30, 0)
            .single()
            .unwrap()
            .with_timezone(&Utc);
        assert_eq!(business_date_string(early), "2026-12-23");
        let morning = Local
            .with_ymd_and_hms(2026, 12, 24, 4, 0, 0)
            .single()
            .unwrap()
            .with_timezone(&Utc);
        assert_eq!(business_date_string(morning), "2026-12-24");
    }

    #[test]
    fn durations_are_human_readable() {
        assert_eq!(format_duration_zh(2400), "40 分钟");
        assert_eq!(format_duration_zh(3900), "1 小时 5 分钟");
        assert_eq!(format_clock_zh(125), "02:05");
        assert_eq!(format_clock_zh(3725), "1:02:05");
    }
}
