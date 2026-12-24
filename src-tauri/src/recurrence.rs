use anyhow::{bail, Result};
use chrono::{Datelike, Duration, NaiveDate, Weekday};

/// 支持 RFC 5545 常用子集：FREQ=DAILY/WEEKLY/MONTHLY/YEARLY，
/// INTERVAL、BYDAY、BYMONTHDAY、COUNT、UNTIL。足够覆盖课程表/习惯类重复日程。
#[derive(Debug, Clone)]
struct Rule {
    freq: String,
    interval: i64,
    byday: Vec<Weekday>,
    bymonthday: Vec<u32>,
    count: Option<u64>,
    until: Option<NaiveDate>,
}

fn weekday_from_code(code: &str) -> Option<Weekday> {
    match code.trim().to_uppercase().as_str() {
        "MO" => Some(Weekday::Mon),
        "TU" => Some(Weekday::Tue),
        "WE" => Some(Weekday::Wed),
        "TH" => Some(Weekday::Thu),
        "FR" => Some(Weekday::Fri),
        "SA" => Some(Weekday::Sat),
        "SU" => Some(Weekday::Sun),
        _ => None,
    }
}

fn parse_until(value: &str) -> Option<NaiveDate> {
    let cleaned = value.trim();
    if cleaned.len() >= 8 && cleaned[..8].chars().all(|ch| ch.is_ascii_digit()) {
        return NaiveDate::parse_from_str(&cleaned[..8], "%Y%m%d").ok();
    }
    NaiveDate::parse_from_str(cleaned, "%Y-%m-%d").ok()
}

fn parse_rule(raw: &str) -> Result<Rule> {
    let mut text = raw.trim().to_string();
    if let Some(rest) = text.strip_prefix("RRULE:") {
        text = rest.to_string();
    }
    if let Some(index) = text.find("RRULE:") {
        text = text[index + 6..].to_string();
    }
    let mut freq = String::new();
    let mut interval = 1i64;
    let mut byday = Vec::new();
    let mut bymonthday = Vec::new();
    let mut count = None;
    let mut until = None;
    for part in text.split(';') {
        let part = part.trim();
        if part.is_empty() {
            continue;
        }
        let Some((key, value)) = part.split_once('=') else { continue };
        match key.trim().to_uppercase().as_str() {
            "FREQ" => freq = value.trim().to_uppercase(),
            "INTERVAL" => interval = value.trim().parse::<i64>().unwrap_or(1).max(1),
            "BYDAY" => {
                byday = value
                    .split(',')
                    .filter_map(|token| {
                        // 忽略 "1MO" 这类序号前缀，取末尾两个字母。
                        let token = token.trim().to_uppercase();
                        let alpha: String = token.chars().filter(|ch| ch.is_ascii_alphabetic()).collect();
                        if alpha.len() >= 2 {
                            weekday_from_code(&alpha[alpha.len() - 2..])
                        } else {
                            None
                        }
                    })
                    .collect();
            }
            "BYMONTHDAY" => {
                bymonthday = value
                    .split(',')
                    .filter_map(|token| token.trim().parse::<u32>().ok())
                    .collect();
            }
            "COUNT" => count = value.trim().parse::<u64>().ok(),
            "UNTIL" => until = parse_until(value),
            _ => {}
        }
    }
    if !["DAILY", "WEEKLY", "MONTHLY", "YEARLY"].contains(&freq.as_str()) {
        bail!("暂不支持这种重复规则：{raw}");
    }
    Ok(Rule {
        freq,
        interval,
        byday,
        bymonthday,
        count,
        until,
    })
}

fn week_start(date: NaiveDate) -> NaiveDate {
    let offset = date.weekday().num_days_from_monday() as i64;
    date - Duration::days(offset)
}

fn months_between(a: NaiveDate, b: NaiveDate) -> i64 {
    (b.year() as i64 - a.year() as i64) * 12 + (b.month() as i64 - a.month() as i64)
}

fn matches_date(rule: &Rule, base: NaiveDate, date: NaiveDate) -> bool {
    let days = (date - base).num_days();
    match rule.freq.as_str() {
        "DAILY" => {
            if days % rule.interval != 0 {
                return false;
            }
            if !rule.byday.is_empty() && !rule.byday.contains(&date.weekday()) {
                return false;
            }
            true
        }
        "WEEKLY" => {
            let weeks = (week_start(date) - week_start(base)).num_days() / 7;
            if weeks % rule.interval != 0 {
                return false;
            }
            if rule.byday.is_empty() {
                date.weekday() == base.weekday()
            } else {
                rule.byday.contains(&date.weekday())
            }
        }
        "MONTHLY" => {
            if months_between(base, date) % rule.interval != 0 {
                return false;
            }
            if !rule.bymonthday.is_empty() {
                rule.bymonthday.contains(&date.day())
            } else {
                date.day() == base.day()
            }
        }
        "YEARLY" => {
            (date.year() - base.year()) as i64 % rule.interval == 0
                && date.month() == base.month()
                && date.day() == base.day()
        }
        _ => false,
    }
}

/// 展开 repeat，返回 [base, base + horizon_days) 内且不早于 window_start 的日期。
/// window_start 通常取 max(base, 今天)，horizon_days 默认 14。
pub fn expand_repeat_dates(
    repeat: Option<&str>,
    base: NaiveDate,
    window_start: NaiveDate,
    horizon_days: i64,
) -> Vec<NaiveDate> {
    let Some(repeat) = repeat.map(str::trim).filter(|value| !value.is_empty()) else {
        return if base >= window_start && base < window_start + Duration::days(horizon_days) {
            vec![base]
        } else {
            vec![]
        };
    };
    let rule = match parse_rule(repeat) {
        Ok(rule) => rule,
        Err(_) => {
            return if base >= window_start && base < window_start + Duration::days(horizon_days) {
                vec![base]
            } else {
                vec![]
            }
        }
    };
    let start = base.max(window_start);
    let end_exclusive = window_start + Duration::days(horizon_days.max(1));
    let last = window_start + Duration::days(horizon_days.max(1)) - Duration::days(1);
    let mut dates = Vec::new();
    let mut occurrences: u64 = 0;
    let mut cursor = base;
    let mut guard = 0;
    while cursor <= last && guard < 20_000 {
        guard += 1;
        if let Some(until) = rule.until {
            if cursor > until {
                break;
            }
        }
        if matches_date(&rule, base, cursor) {
            occurrences += 1;
            if let Some(count) = rule.count {
                if occurrences > count {
                    break;
                }
            }
            if cursor >= start && cursor < end_exclusive {
                dates.push(cursor);
            }
        }
        cursor += Duration::days(1);
    }
    dates
}

pub fn repeat_is_valid(raw: &str) -> bool {
    let trimmed = raw.trim();
    trimmed.is_empty() || parse_rule(trimmed).is_ok()
}

pub fn normalize_repeat(raw: Option<&str>) -> Option<String> {
    let value = raw?.trim();
    if value.is_empty() {
        return None;
    }
    let mut cleaned = value.to_uppercase();
    if let Some(index) = cleaned.find("RRULE:") {
        cleaned = cleaned[index + 6..].to_string();
    }
    let cleaned = cleaned.trim_start_matches(';').to_string();
    if parse_rule(&cleaned).is_ok() {
        Some(cleaned)
    } else {
        Some(cleaned)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn date(value: &str) -> NaiveDate {
        NaiveDate::parse_from_str(value, "%Y-%m-%d").unwrap()
    }

    #[test]
    fn daily_weekdays_expands_correctly() {
        // 2026-12-24 is a Thursday.
        let dates = expand_repeat_dates(
            Some("FREQ=DAILY;BYDAY=MO,TU,WE,TH,FR"),
            date("2026-12-24"),
            date("2026-12-24"),
            7,
        );
        let values: Vec<String> = dates.iter().map(|d| d.to_string()).collect();
        assert_eq!(values, vec!["2026-12-24", "2026-12-25", "2026-12-28", "2026-12-29", "2026-12-30"]);
    }

    #[test]
    fn count_and_until_are_respected() {
        let dates = expand_repeat_dates(Some("FREQ=DAILY;COUNT=3"), date("2026-12-24"), date("2026-12-24"), 14);
        assert_eq!(dates.len(), 3);
        let dates = expand_repeat_dates(Some("FREQ=DAILY;UNTIL=20261226"), date("2026-12-24"), date("2026-12-24"), 14);
        assert_eq!(dates.len(), 3);
    }

    #[test]
    fn old_rule_is_rebased_to_current_window() {
        let dates = expand_repeat_dates(
            Some("FREQ=WEEKLY;BYDAY=MO,WE"),
            date("2026-01-05"),
            date("2026-12-21"),
            8,
        );
        assert_eq!(dates, vec![date("2026-12-21"), date("2026-12-23"), date("2026-12-28")]);
    }

    #[test]
    fn invalid_rule_falls_back_to_single_date() {
        let dates = expand_repeat_dates(Some("FREQ=HOURLY"), date("2026-12-24"), date("2026-12-24"), 14);
        assert_eq!(dates, vec![date("2026-12-24")]);
    }
}
