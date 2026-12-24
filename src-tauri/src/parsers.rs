use crate::models::DraftTask;
use crate::recurrence::{normalize_repeat, repeat_is_valid};
use anyhow::{anyhow, bail, Context, Result};
use calamine::{open_workbook_auto, Data, Reader};
use chrono::{
    DateTime, Datelike, Local, LocalResult, NaiveDate, NaiveDateTime, NaiveTime, TimeZone, Utc,
};
use chrono_tz::Tz;
use quick_xml::events::Event;
use quick_xml::Reader as XmlReader;
use std::fs::File;
use std::io::Read;
use std::path::Path;
use std::str::FromStr;
use zip::ZipArchive;

pub struct ParsedDocument {
    pub raw_text: String,
    pub mime: String,
}

pub fn parse_document_file(path: &Path) -> Result<ParsedDocument> {
    let extension = path
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or("")
        .to_lowercase();
    let (raw_text, mime) = match extension.as_str() {
        "md" | "markdown" => (read_text_file(path)?, "text/markdown"),
        "txt" | "text" | "csv" => (read_text_file(path)?, if extension == "csv" { "text/csv" } else { "text/plain" }),
        "ics" | "ical" => (read_text_file(path)?, "text/calendar"),
        "xlsx" | "xlsm" | "xls" | "xlsb" => (extract_xlsx_text(path)?, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"),
        "docx" => (
            extract_docx_text(path)?,
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        ),
        "pdf" => bail!("PDF 需要 OCR，本期请先导出为 .docx / .xlsx / .md / .ics 后再导入"),
        "png" | "jpg" | "jpeg" | "webp" | "gif" => bail!("图片日程需要 OCR + 多模态模型，本期请先整理为文本文件后再导入"),
        other => bail!("暂不支持 .{other} 文件，目前支持 xlsx / docx / md / txt / ics"),
    };
    let raw_text = raw_text.trim().trim_start_matches('\u{feff}').to_string();
    if raw_text.trim().is_empty() {
        bail!("文件里没有可读取的文本");
    }
    let text = truncate_chars(&raw_text, 120_000);
    Ok(ParsedDocument {
        raw_text: text,
        mime: mime.to_string(),
    })
}

fn read_text_file(path: &Path) -> Result<String> {
    std::fs::read_to_string(path).with_context(|| format!("无法读取文本文件：{}", path.display()))
}

fn truncate_chars(value: &str, max_chars: usize) -> String {
    if value.chars().count() <= max_chars {
        value.to_string()
    } else {
        value.chars().take(max_chars).collect()
    }
}

fn cell_to_text(cell: &Data) -> String {
    match cell {
        Data::Empty => String::new(),
        Data::String(value) => value.trim().to_string(),
        Data::Float(value) => {
            if value.fract().abs() < 1e-9 {
                format!("{}", *value as i64)
            } else {
                format!("{value}")
            }
        }
        Data::Int(value) => value.to_string(),
        Data::Bool(value) => {
            if *value {
                "true".into()
            } else {
                "false".into()
            }
        }
        Data::DateTime(value) => {
            if let Some(dt) = value.as_datetime() {
                if dt.year() <= 1900 {
                    dt.format("%H:%M").to_string()
                } else if dt.time() == NaiveTime::from_hms_opt(0, 0, 0).unwrap() {
                    dt.format("%Y-%m-%d").to_string()
                } else {
                    dt.format("%Y-%m-%d %H:%M").to_string()
                }
            } else {
                value.to_string()
            }
        }
        Data::DateTimeIso(value) => value.clone(),
        Data::DurationIso(value) => value.clone(),
        Data::Error(value) => format!("#{value:?}"),
    }
}

fn extract_xlsx_text(path: &Path) -> Result<String> {
    let mut workbook = open_workbook_auto(path).with_context(|| format!("无法打开表格：{}", path.display()))?;
    let sheet_names = workbook.sheet_names().to_vec();
    let mut lines: Vec<String> = Vec::new();
    let mut total_chars = 0usize;
    for sheet_name in sheet_names {
        let Ok(range) = workbook.worksheet_range(&sheet_name) else {
            continue;
        };
        if range.is_empty() {
            continue;
        }
        lines.push(format!("## 工作表：{sheet_name}"));
        for (row_index, row) in range.rows().enumerate() {
            if row_index >= 500 {
                lines.push("…（表格行数过多，已截取前 500 行）".into());
                break;
            }
            let cells: Vec<String> = row.iter().take(40).map(cell_to_text).collect();
            if cells.iter().all(|value| value.trim().is_empty()) {
                continue;
            }
            let line = cells.join("\t").trim_end().to_string();
            total_chars += line.chars().count() + 1;
            lines.push(line);
            if total_chars > 100_000 {
                lines.push("…（内容过长，已截取）".into());
                break;
            }
        }
        if total_chars > 100_000 {
            break;
        }
    }
    if lines.is_empty() {
        bail!("表格里没有数据");
    }
    Ok(lines.join("\n"))
}

fn extract_docx_text(path: &Path) -> Result<String> {
    let file = File::open(path).with_context(|| format!("无法打开 docx：{}", path.display()))?;
    let mut archive = ZipArchive::new(file).context("这个 .docx 文件不是有效的压缩文档")?;
    let mut xml = String::new();
    {
        let mut document = archive
            .by_name("word/document.xml")
            .context("docx 中找不到 word/document.xml")?;
        document.read_to_string(&mut xml).context("读取 docx 正文失败")?;
    }
    let mut reader = XmlReader::from_str(&xml);
    reader.config_mut().trim_text(false);
    let mut output = String::new();
    let mut cell_depth: i32 = 0;
    let mut in_text = false;
    loop {
        match reader.read_event() {
            Ok(Event::Start(event)) => match event.local_name().as_ref() {
                b"tc" => cell_depth += 1,
                b"t" => in_text = true,
                b"tab" => output.push('\t'),
                b"br" => output.push('\n'),
                _ => {}
            },
            Ok(Event::Empty(event)) => match event.local_name().as_ref() {
                b"tab" => output.push('\t'),
                b"br" => output.push('\n'),
                _ => {}
            },
            Ok(Event::End(event)) => match event.local_name().as_ref() {
                b"p" => {
                    if cell_depth > 0 {
                        output.push('\t');
                    } else {
                        output.push('\n');
                    }
                }
                b"tr" => output.push('\n'),
                b"tc" => {
                    cell_depth = (cell_depth - 1).max(0);
                }
                b"t" => in_text = false,
                _ => {}
            },
            Ok(Event::Text(event)) => {
                if in_text {
                    let text = event.unescape().unwrap_or_default();
                    output.push_str(&text);
                }
            }
            Ok(Event::Eof) => break,
            Err(error) => return Err(anyhow!("解析 docx 正文失败：{error}")),
            _ => {}
        }
    }
    let output = output
        .lines()
        .map(|line| line.split('\t').map(|cell| cell.trim()).collect::<Vec<_>>().join("\t"))
        .collect::<Vec<_>>()
        .join("\n");
    let output = output
        .lines()
        .map(|line| line.trim_end())
        .filter(|line| !line.trim().is_empty())
        .collect::<Vec<_>>()
        .join("\n");
    if output.trim().is_empty() {
        bail!("docx 里没有可读取的文字");
    }
    Ok(output)
}

// ---------------------------------------------------------------------------
// Flexible date/time helpers shared by the local parser and LLM normalisation
// ---------------------------------------------------------------------------

pub fn parse_flexible_date(raw: &str, default_year: i32) -> Option<NaiveDate> {
    let mut value = raw.trim().to_string();
    if value.is_empty() {
        return None;
    }
    // 去掉可能跟随在日期后的时间
    if let Some(index) = value.find('T') {
        value = value[..index].to_string();
    }
    if let Some(index) = value.find(' ') {
        value = value[..index].to_string();
    }
    let normalized = value
        .replace('年', "-")
        .replace('月', "-")
        .replace('日', "")
        .replace('/', "-")
        .replace('.', "-")
        .trim_matches('-')
        .to_string();
    for format in ["%Y-%m-%d", "%Y-%m-%d"] {
        if let Ok(date) = NaiveDate::parse_from_str(&normalized, format) {
            return Some(date);
        }
    }
    if let Ok(date) = NaiveDate::parse_from_str(&normalized, "%Y%m%d") {
        return Some(date);
    }
    let parts: Vec<&str> = normalized.split('-').filter(|part| !part.is_empty()).collect();
    match parts.as_slice() {
        [month, day] => {
            let month = month.parse::<u32>().ok()?;
            let day = day.parse::<u32>().ok()?;
            NaiveDate::from_ymd_opt(default_year, month, day)
        }
        _ => None,
    }
}

pub fn parse_date_from_text(text: &str, default_year: i32) -> Option<NaiveDate> {
    let patterns = [
        r"(\d{4})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})\s*日?",
        r"(\d{1,2})\s*月\s*(\d{1,2})\s*日?",
    ];
    for (index, pattern) in patterns.iter().enumerate() {
        let Ok(regex) = regex::Regex::new(pattern) else { continue };
        let Some(caps) = regex.captures(text) else { continue };
        if index == 0 {
            let year = caps.get(1)?.as_str().parse::<i32>().ok()?;
            let month = caps.get(2)?.as_str().parse::<u32>().ok()?;
            let day = caps.get(3)?.as_str().parse::<u32>().ok()?;
            if let Some(date) = NaiveDate::from_ymd_opt(year, month, day) {
                return Some(date);
            }
        } else {
            let month = caps.get(1)?.as_str().parse::<u32>().ok()?;
            let day = caps.get(2)?.as_str().parse::<u32>().ok()?;
            if let Some(date) = NaiveDate::from_ymd_opt(default_year, month, day) {
                return Some(date);
            }
        }
    }
    None
}

pub fn parse_time_flexible(raw: &str) -> Option<NaiveTime> {
    let value = raw.trim().replace('：', ":");
    if value.is_empty() {
        return None;
    }
    if let Ok(time) = NaiveTime::parse_from_str(&value, "%H:%M:%S") {
        return Some(time);
    }
    if let Ok(time) = NaiveTime::parse_from_str(&value, "%H:%M") {
        return Some(time);
    }
    // "8点半" / "8点" / "8点30分" / "8时30分"
    let mut chars = value.chars().peekable();
    let mut hour_text = String::new();
    while let Some(ch) = chars.peek() {
        if ch.is_ascii_digit() {
            hour_text.push(*ch);
            chars.next();
        } else {
            break;
        }
    }
    if hour_text.is_empty() {
        return None;
    }
    let hour = hour_text.parse::<u32>().ok()?;
    let rest: String = chars.collect();
    if rest.is_empty() {
        return NaiveTime::from_hms_opt(hour, 0, 0);
    }
    let rest = rest.trim();
    if let Some(rest) = rest.strip_prefix(':') {
        let mut digits = String::new();
        for ch in rest.chars() {
            if ch.is_ascii_digit() && digits.len() < 2 {
                digits.push(ch);
            } else {
                break;
            }
        }
        if digits.is_empty() {
            return None;
        }
        let minute = digits.parse::<u32>().ok()?;
        return NaiveTime::from_hms_opt(hour, minute, 0);
    }
    if let Some(rest) = rest.strip_prefix('点').or_else(|| rest.strip_prefix('时')) {
        let trimmed = rest.trim();
        if trimmed.is_empty() || trimmed == "整" {
            return NaiveTime::from_hms_opt(hour, 0, 0);
        }
        if trimmed.starts_with("半") {
            return NaiveTime::from_hms_opt(hour, 30, 0);
        }
        let digits: String = trimmed.chars().take_while(|ch| ch.is_ascii_digit()).collect();
        if digits.is_empty() {
            return NaiveTime::from_hms_opt(hour, 0, 0);
        }
        let minute = digits.parse::<u32>().ok()?;
        return NaiveTime::from_hms_opt(hour, minute, 0);
    }
    None
}

pub fn format_time_hm(time: NaiveTime) -> String {
    time.format("%H:%M").to_string()
}

pub fn normalize_priority(raw: &str) -> String {
    let value = raw.trim().to_lowercase();
    match value.as_str() {
        "high" | "h" | "高" | "高优先级" | "高优" | "重点" | "紧急" | "重要" => "high".into(),
        "low" | "l" | "低" | "低优先级" | "低优" | "次要" => "low".into(),
        _ => "normal".into(),
    }
}

/// 将任意来源（LLM / 本地规则）的任务整理成可落库的 DraftTask。
pub fn normalize_draft(mut draft: DraftTask, fallback_date: NaiveDate) -> DraftTask {
    let mut low = draft.confidence.eq_ignore_ascii_case("low");
    draft.id = if draft.id.trim().is_empty() {
        uuid::Uuid::new_v4().to_string()
    } else {
        draft.id.trim().to_string()
    };
    draft.title = draft.title.trim().trim_matches('"').to_string();
    if draft.title.is_empty() {
        draft.title = "未命名任务".into();
        low = true;
    }
    let date_value = parse_flexible_date(&draft.date, fallback_date.year())
        .or_else(|| parse_date_from_text(&draft.date, fallback_date.year()));
    let date = match date_value {
        Some(date) => date,
        None => {
            low = true;
            fallback_date
        }
    };
    draft.date = date.format("%Y-%m-%d").to_string();
    let start_value = parse_time_flexible(&draft.start);
    let start = start_value.unwrap_or_else(|| NaiveTime::from_hms_opt(9, 0, 0).unwrap());
    if start_value.is_none() {
        low = true;
    }
    let end_value = parse_time_flexible(&draft.end);
    let mut planned = draft.planned_minutes;
    if planned <= 0 {
        if let Some(end) = end_value {
            let diff = (end - start).num_minutes();
            planned = if diff > 0 { diff } else { diff + 24 * 60 };
        }
    }
    if planned <= 0 {
        planned = 30;
        low = true;
    }
    if planned > 24 * 60 {
        planned = 24 * 60;
    }
    if planned <= 0 {
        planned = 30;
    }
    if let Some(end) = end_value {
        let diff = (end - start).num_minutes();
        if diff > 0 {
            // 结束时间与开始时间都合法时，以 end 为准；除非它明显缺省。
            if draft.planned_minutes <= 0 {
                planned = diff;
            }
        }
    }
    let end = start + chrono::Duration::minutes(planned);
    draft.planned_minutes = planned;
    draft.start = format_time_hm(start);
    draft.end = format_time_hm(end);
    let repeat = normalize_repeat(draft.repeat.as_deref());
    if let Some(rule) = repeat.as_deref() {
        if !rule.is_empty() && !repeat_is_valid(rule) {
            low = true;
        }
    }
    draft.repeat = repeat.filter(|value| !value.is_empty());
    draft.priority = normalize_priority(&draft.priority);
    draft.confidence = if low { "low".into() } else { "high".into() };
    draft.notes = draft.notes.trim().chars().take(2000).collect();
    draft.source_line = draft.source_line.map(|line| line.trim().chars().take(500).collect());
    draft
}

// ---------------------------------------------------------------------------
// ICS parser
// ---------------------------------------------------------------------------

fn unfold_ics(content: &str) -> Vec<String> {
    let normalized = content.replace("\r\n", "\n").replace('\r', "\n");
    let mut lines: Vec<String> = Vec::new();
    for line in normalized.split('\n') {
        if line.starts_with(' ') || line.starts_with('\t') {
            if let Some(last) = lines.last_mut() {
                last.push_str(&line[1..]);
            }
        } else {
            lines.push(line.to_string());
        }
    }
    lines
}

fn unescape_ics(value: &str) -> String {
    let mut output = String::new();
    let mut chars = value.chars().peekable();
    while let Some(ch) = chars.next() {
        if ch == '\\' {
            match chars.next() {
                Some('n') | Some('N') => output.push('\n'),
                Some('t') => output.push('\t'),
                Some(',') => output.push(','),
                Some(';') => output.push(';'),
                Some('\\') => output.push('\\'),
                Some(other) => {
                    output.push('\\');
                    output.push(other);
                }
                None => output.push('\\'),
            }
        } else {
            output.push(ch);
        }
    }
    output
}

fn ics_datetime(value: &str, params: &[(String, String)]) -> Option<(DateTime<Utc>, bool)> {
    let value = value.trim();
    if value.len() == 8 && value.chars().all(|ch| ch.is_ascii_digit()) {
        let date = NaiveDate::parse_from_str(value, "%Y%m%d").ok()?;
        let naive = date.and_hms_opt(9, 0, 0)?;
        let local = match Local.from_local_datetime(&naive) {
            LocalResult::Single(value) => value,
            LocalResult::Ambiguous(first, _) => first,
            LocalResult::None => return None,
        };
        return Some((local.with_timezone(&Utc), true));
    }
    let tzid = params
        .iter()
        .find(|(key, _)| key.eq_ignore_ascii_case("TZID"))
        .map(|(_, value)| value.trim_matches('"').to_string());
    let (core, is_utc) = if let Some(rest) = value.strip_suffix('Z').or_else(|| value.strip_suffix('z')) {
        (rest, true)
    } else {
        (value, false)
    };
    let naive = NaiveDateTime::parse_from_str(core, "%Y%m%dT%H%M%S")
        .or_else(|_| NaiveDateTime::parse_from_str(core, "%Y%m%dT%H%M"))
        .ok()?;
    if is_utc {
        return Some((Utc.from_utc_datetime(&naive), false));
    }
    if let Some(tzid) = tzid {
        if let Ok(tz) = Tz::from_str(&tzid) {
            let dt = match tz.from_local_datetime(&naive) {
                LocalResult::Single(value) => value,
                LocalResult::Ambiguous(first, _) => first,
                LocalResult::None => return None,
            };
            return Some((dt.with_timezone(&Utc), false));
        }
    }
    let local = match Local.from_local_datetime(&naive) {
        LocalResult::Single(value) => value,
        LocalResult::Ambiguous(first, _) => first,
        LocalResult::None => return None,
    };
    Some((local.with_timezone(&Utc), false))
}

pub fn parse_ics_tasks(raw_text: &str, fallback_date: NaiveDate) -> (Vec<DraftTask>, Vec<String>) {
    let lines = unfold_ics(raw_text);
    let mut events: Vec<Vec<(String, Vec<(String, String)>, String)>> = Vec::new();
    let mut current: Option<Vec<(String, Vec<(String, String)>, String)>> = None;
    for line in lines {
        let trimmed = line.trim_end();
        if trimmed.is_empty() {
            continue;
        }
        let upper = trimmed.to_uppercase();
        if upper == "BEGIN:VEVENT" {
            current = Some(Vec::new());
            continue;
        }
        if upper == "END:VEVENT" {
            if let Some(event) = current.take() {
                events.push(event);
            }
            continue;
        }
        let Some(event) = current.as_mut() else { continue };
        let Some((head, value)) = trimmed.split_once(':') else { continue };
        let mut parts = head.split(';');
        let name = parts.next().unwrap_or("").trim().to_uppercase();
        let params = parts
            .filter_map(|part| part.split_once('=').map(|(k, v)| (k.trim().to_string(), v.trim().to_string())))
            .collect::<Vec<_>>();
        event.push((name, params, value.to_string()));
    }
    let mut drafts = Vec::new();
    let mut warnings = Vec::new();
    for event in events {
        let get = |name: &str| -> Option<&(String, Vec<(String, String)>, String)> {
            event.iter().find(|(key, _, _)| key == name)
        };
        let Some(summary_prop) = get("SUMMARY") else {
            warnings.push("忽略了一个没有 SUMMARY 的日程".into());
            continue;
        };
        let title = unescape_ics(&summary_prop.2).trim().to_string();
        if title.is_empty() {
            continue;
        }
        let Some(start_prop) = get("DTSTART") else {
            warnings.push(format!("「{title}」缺少 DTSTART，已跳过"));
            continue;
        };
        let Some((start_utc, all_day)) = ics_datetime(&start_prop.2, &start_prop.1) else {
            warnings.push(format!("「{title}」的开始时间无法解析，已跳过"));
            continue;
        };
    let all_day_flag = all_day;
    let planned = if all_day {
        60
    } else if let Some(end_prop) = get("DTEND") {
        if let Some((end_utc, _)) = ics_datetime(&end_prop.2, &end_prop.1) {
                (end_utc - start_utc).num_minutes().max(1)
        } else {
            30
        }
    } else {
        30
    };
        let local = start_utc.with_timezone(&Local);
        let date = local.date_naive();
        let time = local.time();
        let mut draft = DraftTask::new(title.clone(), date.format("%Y-%m-%d").to_string(), format_time_hm(time));
        draft.planned_minutes = planned;
        draft.end = format_time_hm(time + chrono::Duration::minutes(planned));
        draft.notes = get("DESCRIPTION")
            .map(|(_, _, value)| unescape_ics(value).trim().replace('\n', " "))
            .unwrap_or_default();
        draft.repeat = get("RRULE").map(|(_, _, value)| value.clone()).and_then(|value| {
            let cleaned = value.trim().trim_start_matches("RRULE:").to_string();
            if cleaned.is_empty() { None } else { Some(cleaned) }
        });
        let priority = get("PRIORITY").and_then(|(_, _, value)| value.trim().parse::<i64>().ok());
        draft.priority = match priority {
            Some(value) if (1..=4).contains(&value) => "high".into(),
            Some(value) if value >= 6 => "low".into(),
            _ => "normal".into(),
        };
        draft.confidence = if all_day_flag { "low".into() } else { "high".into() };
        if all_day_flag {
            draft.notes = format!(
                "{}（原为全天日程，默认安排在 09:00，可修改）",
                if draft.notes.is_empty() { String::new() } else { format!("{}；", draft.notes) }
            );
        }
        draft.source_line = Some("ICS".into());
        let mut normalized = normalize_draft(draft, fallback_date);
        if all_day_flag {
            normalized.confidence = "low".into();
        }
        drafts.push(normalized);
    }
    (drafts, warnings)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_flexible_dates_and_times() {
        assert_eq!(parse_flexible_date("2026-12-24", 2026).unwrap().to_string(), "2026-12-24");
        assert_eq!(parse_flexible_date("12月24日", 2026).unwrap().to_string(), "2026-12-24");
        assert_eq!(parse_time_flexible("8:05").unwrap().to_string(), "08:05:00");
        assert_eq!(parse_time_flexible("8点半").unwrap().to_string(), "08:30:00");
        assert_eq!(parse_time_flexible("19点45分").unwrap().to_string(), "19:45:00");
    }

    #[test]
    fn normalizes_a_draft() {
        let draft = DraftTask {
            id: String::new(),
            title: " 背单词 ".into(),
            date: "12月24日".into(),
            start: "8:00".into(),
            end: "".into(),
            planned_minutes: 40,
            repeat: Some("RRULE:FREQ=DAILY;BYDAY=MO,TU,WE,TH,FR".into()),
            priority: "高".into(),
            confidence: "high".into(),
            notes: "".into(),
            source_line: None,
        };
        let normalized = normalize_draft(draft, NaiveDate::from_ymd_opt(2026, 12, 23).unwrap());
        assert_eq!(normalized.title, "背单词");
        assert_eq!(normalized.start, "08:00");
        assert_eq!(normalized.end, "08:40");
        assert_eq!(normalized.repeat.as_deref(), Some("FREQ=DAILY;BYDAY=MO,TU,WE,TH,FR"));
        assert_eq!(normalized.priority, "high");
        assert_eq!(normalized.confidence, "high");
    }

    #[test]
    fn parses_ics_with_rrule_and_priority() {
        let raw = "BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nSUMMARY:背单词\\, List 12\r\nDTSTART;TZID=Asia/Shanghai:20261224T080000\r\nDTEND;TZID=Asia/Shanghai:20261224T084000\r\nRRULE:FREQ=DAILY;BYDAY=MO,TU,WE,TH,FR\r\nPRIORITY:1\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n";
        let (drafts, warnings) = parse_ics_tasks(raw, NaiveDate::from_ymd_opt(2026, 12, 23).unwrap());
        assert!(warnings.is_empty());
        assert_eq!(drafts.len(), 1);
        let task = &drafts[0];
        assert_eq!(task.title, "背单词, List 12");
        assert_eq!(task.date, "2026-12-24");
        assert_eq!(task.start, "08:00");
        assert_eq!(task.end, "08:40");
        assert_eq!(task.planned_minutes, 40);
        assert_eq!(task.priority, "high");
        assert_eq!(task.repeat.as_deref(), Some("FREQ=DAILY;BYDAY=MO,TU,WE,TH,FR"));
    }
}
