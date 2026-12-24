use crate::models::DraftTask;
use crate::parsers::{format_time_hm, normalize_draft, parse_date_from_text, parse_flexible_date, parse_time_flexible};
use crate::util::now_local_hour;
use chrono::{DateTime, Datelike, Local, NaiveDate, NaiveTime, Utc};
use regex::Regex;
use std::sync::LazyLock;

static DATE_FULL_RE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"\d{4}\s*[-/.年]\s*\d{1,2}\s*[-/.月]\s*\d{1,2}\s*日?").expect("date regex")
});
static DATE_MD_RE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"\d{1,2}\s*月\s*\d{1,2}\s*日?").expect("md date regex")
});
static RANGE_COLON_RE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?P<h1>\d{1,2})\s*[:：]\s*(?P<m1>\d{2})\s*(?:-|~|—|–|到|至)\s*(?P<h2>\d{1,2})\s*[:：]\s*(?P<m2>\d{2})")
        .expect("range colon")
});
static RANGE_CN_RE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?P<h1>\d{1,2})\s*[点时]\s*(?:(?P<m1>\d{1,2})\s*分?)?\s*(?:-|~|—|–|到|至)\s*(?P<h2>\d{1,2})\s*[点时]\s*(?:(?P<m2>\d{1,2})\s*分?)?")
        .expect("range cn")
});
static SINGLE_COLON_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?P<h>\d{1,2})\s*[:：]\s*(?P<m>\d{2})").expect("single colon"));
static SINGLE_CN_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?P<h>\d{1,2})\s*[点时]\s*(?:(?P<m>\d{1,2})\s*分?)?").expect("single cn"));
static DURATION_MIN_RE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)(?P<n>\d+)\s*(?:分钟|min(?:ute)?s?)").expect("duration min")
});
static DURATION_HOUR_RE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)(?P<n>\d+(?:\.\d+)?)\s*(?:小时|h(?:our)?s?)").expect("duration hour")
});
static RRULE_RE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)(FREQ=[A-Z0-9=;,\-:]+)").expect("rrule")
});
static WEEKDAY_LIST_RE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"每周\s*([一二三四五六日天](?:\s*[、,，和及]?\s*[一二三四五六日天])*)").expect("weekly")
});
static MONTH_DAY_RE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"每月\s*(\d{1,2})\s*[号日]").expect("monthly day")
});

fn fallback_date(now: DateTime<Utc>) -> NaiveDate {
    now.with_timezone(&Local).date_naive()
}

fn weekday_rule_char(ch: char) -> Option<&'static str> {
    match ch {
        '一' => Some("MO"),
        '二' => Some("TU"),
        '三' => Some("WE"),
        '四' => Some("TH"),
        '五' => Some("FR"),
        '六' => Some("SA"),
        '日' | '天' => Some("SU"),
        _ => None,
    }
}

fn extract_repeat(text: &str) -> (Option<String>, String) {
    let mut rest = text.to_string();
    if let Some(captures) = RRULE_RE.captures(&rest) {
        if let (Some(full), Some(value)) = (captures.get(0), captures.get(1)) {
            let matched = full.as_str().to_string();
            let rule = value.as_str().trim().to_uppercase();
            rest = rest.replace(&matched, " ");
            return (Some(rule), rest);
        }
    }
    if rest.contains("工作日") {
        rest = rest.replace("工作日", " ");
        return (Some("FREQ=DAILY;BYDAY=MO,TU,WE,TH,FR".into()), rest);
    }
    if let Some(captures) = WEEKDAY_LIST_RE.captures(&rest) {
        let value = captures.get(0).unwrap().as_str().to_string();
        let days_text = captures.get(1).unwrap().as_str().to_string();
        let days: Vec<&str> = days_text.chars().filter_map(weekday_rule_char).collect();
        rest = rest.replace(&value, " ");
        if !days.is_empty() {
            return (Some(format!("FREQ=WEEKLY;BYDAY={}", days.join(","))), rest);
        }
    }
    if let Some(captures) = MONTH_DAY_RE.captures(&rest) {
        let value = captures.get(0).unwrap().as_str().to_string();
        let day = captures.get(1).unwrap().as_str().to_string();
        rest = rest.replace(&value, " ");
        return (Some(format!("FREQ=MONTHLY;BYMONTHDAY={day}")), rest);
    }
    if rest.contains("每天") || rest.contains("每日") || rest.contains("天天") {
        rest = rest
            .replace("每天", " ")
            .replace("每日", " ")
            .replace("天天", " ");
        return (Some("FREQ=DAILY".into()), rest);
    }
    if rest.contains("每周") {
        rest = rest.replace("每周", " ");
        return (Some("FREQ=WEEKLY".into()), rest);
    }
    if rest.contains("每月") {
        rest = rest.replace("每月", " ");
        return (Some("FREQ=MONTHLY".into()), rest);
    }
    (None, rest)
}

fn extract_priority(text: &str) -> (String, String) {
    let mut rest = text.to_string();
    let mut priority = "normal".to_string();
    for keyword in ["高优先级", "高优", "重点", "重要", "紧急", "低优先级", "低优", "次要"] {
        if rest.contains(keyword) {
            priority = if ["低优先级", "低优", "次要"].contains(&keyword) {
                "low".into()
            } else {
                "high".into()
            };
            rest = rest.replace(keyword, " ");
        }
    }
    (priority, rest)
}

fn duration_minutes(text: &str) -> Option<i64> {
    if let Some(captures) = DURATION_HOUR_RE.captures(text) {
        if let Ok(value) = captures.name("n").unwrap().as_str().parse::<f64>() {
            return Some((value * 60.0).round() as i64);
        }
    }
    if let Some(captures) = DURATION_MIN_RE.captures(text) {
        if let Ok(value) = captures.name("n").unwrap().as_str().parse::<i64>() {
            return Some(value);
        }
    }
    None
}

fn strip_duration(text: &str) -> String {
    let mut rest = DURATION_HOUR_RE.replace_all(text, " ").to_string();
    rest = DURATION_MIN_RE.replace_all(&rest, " ").to_string();
    rest
}

fn extract_time_range(text: &str) -> Option<(NaiveTime, NaiveTime, String)> {
    if let Some(captures) = RANGE_COLON_RE.captures(text) {
        let h1 = captures.name("h1")?.as_str().parse::<u32>().ok()?;
        let m1 = captures.name("m1")?.as_str().parse::<u32>().ok()?;
        let h2 = captures.name("h2")?.as_str().parse::<u32>().ok()?;
        let m2 = captures.name("m2")?.as_str().parse::<u32>().ok()?;
        let start = NaiveTime::from_hms_opt(h1, m1, 0)?;
        let end = NaiveTime::from_hms_opt(h2, m2, 0)?;
        return Some((start, end, text.replace(captures.get(0)?.as_str(), " ")));
    }
    if let Some(captures) = RANGE_CN_RE.captures(text) {
        let h1 = captures.name("h1")?.as_str().parse::<u32>().ok()?;
        let m1 = captures
            .name("m1")
            .and_then(|value| value.as_str().parse::<u32>().ok())
            .unwrap_or(0);
        let h2 = captures.name("h2")?.as_str().parse::<u32>().ok()?;
        let m2 = captures
            .name("m2")
            .and_then(|value| value.as_str().parse::<u32>().ok())
            .unwrap_or(0);
        let start = NaiveTime::from_hms_opt(h1, m1, 0)?;
        let end = NaiveTime::from_hms_opt(h2, m2, 0)?;
        return Some((start, end, text.replace(captures.get(0)?.as_str(), " ")));
    }
    None
}

fn extract_single_time(text: &str) -> Option<(NaiveTime, String)> {
    if let Some(captures) = SINGLE_COLON_RE.captures(text) {
        let h = captures.name("h")?.as_str().parse::<u32>().ok()?;
        let m = captures.name("m")?.as_str().parse::<u32>().ok()?;
        let time = NaiveTime::from_hms_opt(h, m, 0)?;
        return Some((time, text.replace(captures.get(0)?.as_str(), " ")));
    }
    if let Some(captures) = SINGLE_CN_RE.captures(text) {
        let h = captures.name("h")?.as_str().parse::<u32>().ok()?;
        let m = captures
            .name("m")
            .and_then(|value| value.as_str().parse::<u32>().ok())
            .unwrap_or(0);
        let time = NaiveTime::from_hms_opt(h, m, 0)?;
        return Some((time, text.replace(captures.get(0)?.as_str(), " ")));
    }
    None
}

fn clean_title(text: &str) -> String {
    let mut value = text
        .replace(['|', '｜'], " ")
        .replace(['：', ':'], " ")
        .replace(['，', ','], " ")
        .replace(['—', '–', '~'], " ");
    value = value
        .replace("开始时间", " ")
        .replace("结束时间", " ")
        .replace("开始", " ")
        .replace("结束", " ")
        .replace("任务", " ")
        .replace("事项", " ")
        .replace("今天", " ")
        .replace("明天", " ")
        .replace("后天", " ");
    if let Some(captures) = WEEKDAY_LIST_RE.captures(&value) {
        value = value.replace(captures.get(0).unwrap().as_str(), " ");
    }
    let value = value.split_whitespace().collect::<Vec<_>>().join(" ");
    value
        .trim_matches(|ch: char| ch.is_whitespace() || "-_/*·•".contains(ch) || ch.is_ascii_punctuation())
        .trim()
        .chars()
        .take(120)
        .collect()
}

fn parse_one_line(line: &str, index: usize, fallback: NaiveDate, _now: DateTime<Utc>) -> Option<DraftTask> {
    let original = line.trim();
    if original.is_empty() || original.starts_with('#') || original.contains("工作表：") {
        return None;
    }
    let mut working = original.to_string();
    let mut has_bullet = false;
    let bullet_patterns = [
        r"^\s*[-*+•]\s*\[[ xX]\]\s*",
        r"^\s*[-*+•]\s*",
        r"^\s*\d+\s*[.、)]\s*",
        r"^\s*[（(]\d+[）)]\s*",
    ];
    for pattern in bullet_patterns {
        if let Ok(regex) = Regex::new(pattern) {
            let replaced = regex.replace(&working, "").to_string();
            if replaced != working {
                has_bullet = true;
                working = replaced;
            }
        }
    }
    working = working.trim().to_string();
    if working.is_empty() {
        return None;
    }

    // 日期
    let mut date = fallback;
    let mut date_found = false;
    if let Ok(regex) = Regex::new(&DATE_FULL_RE.as_str()) {
        if let Some(matched) = regex.find(&working) {
            if let Some(parsed) = parse_flexible_date(matched.as_str(), fallback.year()) {
                date = parsed;
                date_found = true;
                working = working.replace(matched.as_str(), " ");
            }
        }
    }
    if !date_found {
        if let Some(matched) = DATE_MD_RE.find(&working) {
            if let Some(parsed) = parse_date_from_text(matched.as_str(), fallback.year()) {
                date = parsed;
                date_found = true;
                working = working.replace(matched.as_str(), " ");
            }
        }
    }
    if working.contains("明天") {
        date = fallback + chrono::Duration::days(1);
        date_found = true;
        working = working.replace("明天", " ");
    } else if working.contains("后天") {
        date = fallback + chrono::Duration::days(2);
        date_found = true;
        working = working.replace("后天", " ");
    } else if working.contains("今天") || working.contains("今晚") {
        date = fallback;
        date_found = true;
        working = working.replace("今晚", " ").replace("今天", " ");
    }

    let repeat_result = extract_repeat(&working);
    let repeat = repeat_result.0;
    working = repeat_result.1;
    let (priority, priority_rest) = extract_priority(&working);
    working = priority_rest;

    let mut range = extract_time_range(&working);
    let mut has_time = range.is_some();
    if let Some((_, _, rest)) = range.clone() {
        working = rest;
    }
    let mut single_time = None;
    if range.is_none() {
        if let Some((time, rest)) = extract_single_time(&working) {
            has_time = true;
            single_time = Some(time);
            working = rest;
        }
    }
    let duration = duration_minutes(&working);
    working = strip_duration(&working);
    let title = clean_title(&working);
    if title.is_empty() {
        return None;
    }
    // 仅在有时间线索或明确列表标记时解析；避免把标题/说明文字全部当成任务。
    if !has_time && !date_found && repeat.is_none() && duration.is_none() && !has_bullet {
        return None;
    }
    if !has_time && !has_bullet && duration.is_none() && date_found && repeat.is_none() {
        return None;
    }

    let mut draft = DraftTask::new(title.clone(), date.format("%Y-%m-%d").to_string(), "09:00");
    let mut confidence = "high";
    if let Some((start, end, _)) = range.take() {
        draft.start = format_time_hm(start);
        let diff = (end - start).num_minutes();
        draft.planned_minutes = if diff > 0 { diff } else { diff + 24 * 60 };
        draft.end = format_time_hm(end);
    } else if let Some(time) = single_time {
        let planned = duration.unwrap_or(30).clamp(1, 24 * 60);
        draft.start = format_time_hm(time);
        draft.end = format_time_hm(time + chrono::Duration::minutes(planned));
        draft.planned_minutes = planned;
    } else {
        let planned = duration.unwrap_or(30).clamp(1, 24 * 60);
        draft.start = "09:00".into();
        draft.planned_minutes = planned;
        draft.end = format_time_hm(NaiveTime::from_hms_opt(9, 0, 0).unwrap() + chrono::Duration::minutes(planned));
        confidence = "low";
    }
    if !date_found {
        confidence = "low";
    }
    if duration.is_some() && range.is_none() && single_time.is_some() {
        // 单时间 + 时长，保留时长
    }
    draft.repeat = repeat;
    draft.priority = priority;
    draft.confidence = confidence.into();
    draft.source_line = Some(format!("L{index}"));
    Some(normalize_draft(draft, fallback))
}

fn parse_lines(raw_text: &str, fallback: NaiveDate, now: DateTime<Utc>) -> Vec<DraftTask> {
    let mut seen = std::collections::HashSet::new();
    let mut tasks = Vec::new();
    for (index, line) in raw_text.lines().enumerate() {
        let Some(task) = parse_one_line(line, index + 1, fallback, now) else {
            continue;
        };
        let key = format!("{}|{}|{}", task.title, task.date, task.start);
        if seen.insert(key) {
            tasks.push(task);
        }
        if tasks.len() >= 80 {
            break;
        }
    }
    tasks
}

fn header_kind(cell: &str) -> Option<&'static str> {
    let cleaned = cell
        .trim()
        .trim_matches('*')
        .trim_matches(':')
        .trim()
        .to_lowercase();
    if cleaned.is_empty() || cleaned.chars().count() > 24 {
        return None;
    }
    let has = |keys: &[&str]| keys.iter().any(|key| cleaned.contains(key));
    if has(&["开始时间", "开始", "start", "from", "起始", "上课时间"]) {
        return Some("start");
    }
    if has(&["结束时间", "结束", "end", "to", "下课时间"]) {
        return Some("end");
    }
    if has(&["时间段", "时间安排", "time", "时间"]) {
        return Some("time");
    }
    if has(&["日期", "date", "哪一天"]) {
        return Some("date");
    }
    if has(&["重复", "频率", "周期", "repeat", "rrule"]) {
        return Some("repeat");
    }
    if has(&["优先级", "priority", "重要程度"]) {
        return Some("priority");
    }
    if has(&["计划时长", "时长", "分钟", "minutes", "planned", "预计", "duration"]) {
        return Some("planned");
    }
    if has(&["备注", "notes", "说明", "note"]) {
        return Some("notes");
    }
    if has(&["任务", "事项", "标题", "内容", "课程", "活动", "安排", "title", "task", "name"]) {
        return Some("title");
    }
    None
}

fn parse_table(raw_text: &str, fallback: NaiveDate, _now: DateTime<Utc>) -> Vec<DraftTask> {
    let lines: Vec<&str> = raw_text.lines().collect();
    let mut header_index = None;
    let mut columns: std::collections::HashMap<&'static str, usize> = std::collections::HashMap::new();
    for (index, line) in lines.iter().take(12).enumerate() {
        if !line.contains('\t') {
            continue;
        }
        let cells: Vec<&str> = line.split('\t').collect();
        let mut found = std::collections::HashMap::new();
        for (column, cell) in cells.iter().enumerate() {
            if let Some(kind) = header_kind(cell) {
                found.entry(kind).or_insert(column);
            }
        }
        if found.contains_key("title")
            && (found.contains_key("start")
                || found.contains_key("time")
                || found.contains_key("date")
                || found.contains_key("planned"))
        {
            header_index = Some(index);
            columns = found;
            break;
        }
    }
    let Some(header_index) = header_index else {
        return vec![];
    };
    let mut tasks = Vec::new();
    let mut seen = std::collections::HashSet::new();
    for (row_offset, line) in lines.iter().skip(header_index + 1).enumerate() {
        if line.trim().is_empty() || line.starts_with("##") {
            continue;
        }
        let cells: Vec<&str> = line.split('\t').collect();
        let title_cell = cells
            .get(*columns.get("title").unwrap())
            .map(|value| value.trim())
            .unwrap_or("");
        if title_cell.is_empty() {
            continue;
        }
        let joined = cells.join(" ");
        let mut date = fallback;
        let mut date_found = false;
        if let Some(cell) = columns.get("date").and_then(|index| cells.get(*index)) {
            if let Some(parsed) = parse_flexible_date(cell.trim(), fallback.year())
                .or_else(|| parse_date_from_text(cell, fallback.year()))
            {
                date = parsed;
                date_found = true;
            }
        }
        if !date_found {
            if let Some(parsed) = parse_date_from_text(&joined, fallback.year()) {
                date = parsed;
                date_found = true;
            }
        }
        let mut start_time: Option<NaiveTime> = None;
        let mut end_time: Option<NaiveTime> = None;
        let start_cell = columns.get("start").and_then(|index| cells.get(*index));
        let end_cell = columns.get("end").and_then(|index| cells.get(*index));
        let time_cell = columns.get("time").and_then(|index| cells.get(*index));
        if let Some(cell) = start_cell {
            start_time = parse_time_flexible(cell);
        }
        if let Some(cell) = end_cell {
            end_time = parse_time_flexible(cell);
        }
        if start_time.is_none() {
            if let Some(cell) = time_cell {
                if let Some((start, end, _)) = extract_time_range(cell) {
                    start_time = Some(start);
                    end_time = Some(end);
                } else if let Some((time, _)) = extract_single_time(cell) {
                    start_time = Some(time);
                }
            }
        }
        if start_time.is_none() && end_time.is_none() {
            if let Some((start, end, _)) = extract_time_range(&joined) {
                start_time = Some(start);
                end_time = Some(end);
            } else if let Some((time, _)) = extract_single_time(&joined) {
                start_time = Some(time);
            }
        }
        let duration = columns
            .get("planned")
            .and_then(|index| cells.get(*index))
            .and_then(|cell| {
                let value = cell.trim();
                if let Ok(number) = value.parse::<f64>() {
                    Some((number * 60.0).round() as i64)
                } else {
                    duration_minutes(value)
                }
            })
            .or_else(|| duration_minutes(&joined));
        let repeat = columns
            .get("repeat")
            .and_then(|index| cells.get(*index))
            .map(|cell| cell.trim())
            .filter(|value| !value.is_empty())
            .and_then(|value| {
                if value.to_uppercase().contains("FREQ=") {
                    Some(
                        value
                            .to_uppercase()
                            .trim_start_matches("RRULE:")
                            .to_string(),
                    )
                } else {
                    extract_repeat(value).0
                }
            });
        let priority = columns
            .get("priority")
            .and_then(|index| cells.get(*index))
            .map(|cell| crate::parsers::normalize_priority(cell))
            .unwrap_or_else(|| "normal".into());
        let notes = columns
            .get("notes")
            .and_then(|index| cells.get(*index))
            .map(|cell| cell.trim().to_string())
            .unwrap_or_default();
        let mut title = title_cell.trim_matches('*').trim().to_string();
        if title.is_empty() {
            continue;
        }
        let mut confidence = "high";
        let mut planned = duration.unwrap_or(0);
        let mut start_value = "09:00".to_string();
        if let Some(start) = start_time {
            start_value = format_time_hm(start);
            if let Some(end) = end_time {
                let diff = (end - start).num_minutes();
                if diff > 0 {
                    planned = diff;
                } else if diff < 0 {
                    planned = diff + 24 * 60;
                }
            }
            if planned <= 0 {
                planned = 30;
            }
        } else {
            confidence = "low";
            if planned <= 0 {
                planned = 30;
            }
        }
        if !date_found {
            confidence = "low";
        }
        if duration.is_some() && start_time.is_some() {
            if let Some(value) = duration {
                planned = value;
            }
        }
        if planned <= 0 {
            planned = 30;
            confidence = "low";
        }
        // 标题里若也带日期或时间，顺手清掉
        for regex in [&*DATE_FULL_RE, &*DATE_MD_RE] {
            if let Some(matched) = regex.find(&title) {
                title = title.replace(matched.as_str(), " ");
            }
        }
        title = clean_title(&title);
        if title.is_empty() {
            continue;
        }
        let mut draft = DraftTask::new(title.clone(), date.format("%Y-%m-%d").to_string(), start_value);
        draft.planned_minutes = planned;
        draft.end = format_time_hm(
            parse_time_flexible(&draft.start).unwrap_or_else(|| NaiveTime::from_hms_opt(9, 0, 0).unwrap())
                + chrono::Duration::minutes(planned),
        );
        draft.repeat = repeat;
        draft.priority = priority;
        draft.confidence = confidence.into();
        draft.notes = notes;
        draft.source_line = Some(format!("ROW{}", row_offset + 1));
        let task = normalize_draft(draft, fallback);
        let key = format!("{}|{}|{}", task.title, task.date, task.start);
        if seen.insert(key) {
            tasks.push(task);
        }
        if tasks.len() >= 80 {
            break;
        }
    }
    tasks
}

/// 本地规则解析（没有 LLM 时的兜底）。xlsx 表格优先按表头识别，其它文本逐行识别。
pub fn parse_local_tasks(raw_text: &str, filename: &str, now: DateTime<Utc>) -> (Vec<DraftTask>, Vec<String>) {
    let fallback = fallback_date(now);
    let extension = std::path::Path::new(filename)
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or("")
        .to_lowercase();
    let mut warnings = Vec::new();
    let tasks = if ["xlsx", "xlsm", "xls", "xlsb"].contains(&extension.as_str()) {
        let mut tasks = parse_table(raw_text, fallback, now);
        if tasks.is_empty() {
            tasks = parse_lines(raw_text, fallback, now);
        }
        tasks
    } else {
        let mut tasks = parse_table(raw_text, fallback, now);
        if tasks.is_empty() {
            tasks = parse_lines(raw_text, fallback, now);
        }
        tasks
    };
    if tasks.is_empty() {
        let hour = now_local_hour();
        let _ = hour;
        warnings.push("本地规则没有识别出明确的时间安排。可以手动编辑文本，或在设置中配置 LLM 后再导入。".into());
    }
    (tasks, warnings)
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::TimeZone;
    use crate::util::fmt_utc;

    #[test]
    fn parses_everyday_schedule_lines() {
        let now = Local.with_ymd_and_hms(2026, 12, 23, 20, 0, 0).single().unwrap().with_timezone(&Utc);
        let text = "- [ ] 背单词 每天 08:00-08:40\n- 高数课 每周一、三、五 14:00-15:40 重点\n- 明天 19:30 阅读 30分钟 低优";
        let (tasks, warnings) = parse_local_tasks(text, "plan.md", now);
        assert!(warnings.is_empty());
        assert_eq!(tasks.len(), 3);
        assert_eq!(tasks[0].title, "背单词");
        assert_eq!(tasks[0].start, "08:00");
        assert_eq!(tasks[0].planned_minutes, 40);
        assert_eq!(tasks[0].repeat.as_deref(), Some("FREQ=DAILY"));
        assert_eq!(tasks[1].title, "高数课");
        assert_eq!(tasks[1].start, "14:00");
        assert_eq!(tasks[1].repeat.as_deref(), Some("FREQ=WEEKLY;BYDAY=MO,WE,FR"));
        assert_eq!(tasks[1].priority, "high");
        assert_eq!(tasks[2].date, "2026-12-24");
        assert_eq!(tasks[2].start, "19:30");
        assert_eq!(tasks[2].planned_minutes, 30);
        assert_eq!(tasks[2].priority, "low");
    }

    #[test]
    fn parses_spreadsheet_tables_with_header() {
        let now = Local.with_ymd_and_hms(2026, 12, 23, 20, 0, 0).single().unwrap().with_timezone(&Utc);
        let text = "日期\t开始\t结束\t任务\t重复\t优先级\t备注\n2026-12-24\t08:00\t08:40\t背单词\t每天\t高\t\n2026-12-25\t14:00\t15:40\t高数\t每周一、三\t普通\t带教材";
        let (tasks, _) = parse_local_tasks(text, "plan.xlsx", now);
        assert_eq!(tasks.len(), 2);
        assert_eq!(tasks[0].title, "背单词");
        assert_eq!(tasks[0].planned_minutes, 40);
        assert_eq!(tasks[0].repeat.as_deref(), Some("FREQ=DAILY"));
        assert_eq!(tasks[0].priority, "high");
        assert_eq!(tasks[1].date, "2026-12-25");
        assert_eq!(tasks[1].start, "14:00");
        assert_eq!(tasks[1].repeat.as_deref(), Some("FREQ=WEEKLY;BYDAY=MO,WE"));
        assert_eq!(tasks[1].notes, "带教材");
    }
}
