use crate::models::{DraftTask, LlmMessage, Settings};
use crate::parsers::normalize_draft;
use anyhow::{anyhow, bail, Context, Result};
use chrono::{NaiveDate, Utc};
use serde_json::json;
use std::time::Duration;

const SCHEMA_EXAMPLE: &str = r#"{
  "tasks": [
    {
      "title": "背单词",
      "date": "2026-12-24",
      "start": "08:00",
      "end": "08:40",
      "plannedMinutes": 40,
      "repeat": "FREQ=DAILY;BYDAY=MO,TU,WE,TH,FR",
      "priority": "high",
      "confidence": "high",
      "notes": ""
    }
  ]
}"#;

const SYSTEM_PROMPT: &str = r#"你是一个严谨的日程整理助手。你会收到一份用户上传的日程/课表/计划文档，需要把它转换成结构化任务列表。

只输出一个 JSON 对象，不要输出 Markdown 代码块、解释或其它文字。JSON 结构如下：
SCHEMA

规则：
1. 每个可执行的日程/任务输出一项；不要把重复日程展开成多项，重复规则放到 repeat。
2. date 使用 YYYY-MM-DD；start/end 使用 24 小时制 HH:mm；plannedMinutes 为整数分钟。
3. 文档里没有明确写明年份时，根据“今天”推断最近的合理日期；完全没有日期时使用今天的日期，但 confidence 必须为 "low"。
4. 缺少开始时间时可使用 09:00，但 confidence 必须为 "low"。
5. repeat 是 RFC 5545 RRULE 字符串（例如 FREQ=WEEKLY;BYDAY=MO,WE），不包含 DTSTART；没有重复时给空字符串。
6. priority 只能是 "low" / "normal" / "high"；confidence 只能是 "high" / "low"。
7. 不确定的字段不要编造，降低 confidence 并在 notes 里说明。
8. 忽略纯标题、说明段落、表头、页脚、总计等非任务内容。最多输出 80 项。
9. 不要遗漏同一份文档里不同日期的同类安排；但不要生成文档中不存在的任务。
"#;

fn build_user_prompt(filename: &str, raw_text: &str, today: NaiveDate) -> String {
    let text: String = raw_text.chars().take(14_000).collect();
    format!(
        "今天日期：{}（用户本地时区）。\n文件名：{}\n\n文档内容：\n{}",
        today.format("%Y-%m-%d"),
        filename,
        text
    )
}

fn endpoint_for(base_url: &str) -> String {
    let trimmed = base_url.trim().trim_end_matches('/');
    if trimmed.ends_with("/chat/completions") {
        trimmed.to_string()
    } else {
        format!("{trimmed}/chat/completions")
    }
}

pub fn is_configured(settings: &Settings) -> bool {
    !settings.llm_api_key.trim().is_empty()
        && !settings.llm_base_url.trim().is_empty()
        && !settings.llm_model.trim().is_empty()
}

fn parse_llm_content(content: &str, fallback: NaiveDate) -> Result<Vec<DraftTask>> {
    let cleaned = content
        .trim()
        .trim_start_matches("```json")
        .trim_start_matches("```")
        .trim_end_matches("```")
        .trim();
    let start = cleaned
        .find('{')
        .ok_or_else(|| anyhow!("模型输出里没有 JSON"))?;
    let end = cleaned
        .rfind('}')
        .ok_or_else(|| anyhow!("模型输出的 JSON 不完整"))?;
    if end < start {
        bail!("模型输出的 JSON 不完整");
    }
    let value: serde_json::Value =
        serde_json::from_str(&cleaned[start..=end]).context("模型输出的 JSON 无法解析")?;
    let tasks_value = value
        .get("tasks")
        .cloned()
        .ok_or_else(|| anyhow!("模型输出缺少 tasks 字段"))?;
    let raw_tasks: Vec<DraftTask> = serde_json::from_value(tasks_value)
        .context("模型输出的任务字段不符合约定")?;
    Ok(raw_tasks
        .into_iter()
        .take(80)
        .map(|task| normalize_draft(task, fallback))
        .collect())
}

/// 通过 OpenAI 兼容的 Chat Completions 接口把文档转成结构化任务。
pub async fn extract_tasks(
    settings: &Settings,
    filename: &str,
    raw_text: &str,
    now: chrono::DateTime<Utc>,
) -> Result<Vec<DraftTask>> {
    if !is_configured(settings) {
        bail!("尚未配置 LLM（Base URL / Model / API Key 至少有一项为空）");
    }
    let endpoint = endpoint_for(&settings.llm_base_url);
    if !endpoint.starts_with("http://") && !endpoint.starts_with("https://") {
        bail!("LLM Base URL 必须以 http:// 或 https:// 开头");
    }
    let today = now.with_timezone(&chrono::Local).date_naive();
    let user_prompt = build_user_prompt(filename, raw_text, today);
    let system_prompt = SYSTEM_PROMPT.replace("SCHEMA", SCHEMA_EXAMPLE);

    let client = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(12))
        .timeout(Duration::from_secs(100))
        .build()
        .context("无法创建网络客户端")?;

    let mut body = json!({
        "model": settings.llm_model,
        "temperature": 0.1,
        "response_format": { "type": "json_object" },
        "messages": [
            { "role": "system", "content": system_prompt },
            { "role": "user", "content": user_prompt }
        ]
    });

    let send = |body: serde_json::Value| {
        let client = client.clone();
        let endpoint = endpoint.clone();
        let api_key = settings.llm_api_key.clone();
        async move {
            client
                .post(&endpoint)
                .bearer_auth(api_key)
                .header("Content-Type", "application/json")
                .json(&body)
                .send()
                .await
        }
    };

    let mut response = send(body.clone()).await.context("无法连接 LLM 服务")?;
    let mut status = response.status();
    if !status.is_success() && status.as_u16() == 400 {
        let text = response.text().await.unwrap_or_default();
        if text.to_lowercase().contains("response_format") {
            if let Some(object) = body.as_object_mut() {
                object.remove("response_format");
            }
            response = send(body.clone()).await.context("重试 LLM 请求失败")?;
            status = response.status();
            if status.is_success() {
                let payload: serde_json::Value = response.json().await.context("LLM 返回内容不是 JSON")?;
                return finish_llm_response(&payload, fallback_today(now));
            }
            let error_text = response.text().await.unwrap_or_default();
            bail!("LLM 请求失败（{status}）：{}", error_text.chars().take(300).collect::<String>());
        }
        bail!("LLM 请求失败（{status}）：{}", text.chars().take(300).collect::<String>());
    }
    if !status.is_success() {
        let error_text = response.text().await.unwrap_or_default();
        bail!("LLM 请求失败（{status}）：{}", error_text.chars().take(300).collect::<String>());
    }
    let payload: serde_json::Value = response.json().await.context("LLM 返回内容不是合法 JSON")?;
    finish_llm_response(&payload, fallback_today(now))
}

fn extract_chat_content(payload: &serde_json::Value) -> Option<String> {
    let content = payload
        .pointer("/choices/0/message/content")
        .or_else(|| payload.pointer("/choices/0/text"))?;
    match content {
        serde_json::Value::String(text) => Some(text.clone()),
        serde_json::Value::Array(parts) => {
            let text = parts
                .iter()
                .filter_map(|part| {
                    part.get("text")
                        .and_then(|value| value.as_str())
                        .or_else(|| part.get("content").and_then(|value| value.as_str()))
                })
                .collect::<Vec<_>>()
                .join("");
            if text.is_empty() {
                None
            } else {
                Some(text)
            }
        }
        serde_json::Value::Object(object) => {
            object.get("text").and_then(|value| value.as_str()).map(ToOwned::to_owned)
        }
        _ => None,
    }
}

/// 通用 OpenAI 兼容 Chat Completions 调用，供桌宠聊天与自动短句复用。
pub async fn chat_completion(
    settings: &Settings,
    messages: &[LlmMessage],
    temperature: f32,
    max_tokens: Option<u32>,
    timeout_secs: u64,
) -> Result<String> {
    if !is_configured(settings) {
        bail!("尚未配置 LLM（Base URL / Model / API Key 至少有一项为空）");
    }
    if messages.is_empty() {
        bail!("没有可发送的聊天消息");
    }
    let endpoint = endpoint_for(&settings.llm_base_url);
    if !endpoint.starts_with("http://") && !endpoint.starts_with("https://") {
        bail!("LLM Base URL 必须以 http:// 或 https:// 开头");
    }
    let client = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(12))
        .timeout(Duration::from_secs(timeout_secs.clamp(5, 120)))
        .build()
        .context("无法创建网络客户端")?;
    let mut body = json!({
        "model": settings.llm_model,
        "temperature": temperature,
        "messages": messages,
    });
    if let Some(max_tokens) = max_tokens {
        body["max_tokens"] = json!(max_tokens.min(4096));
    }

    let send = |body: serde_json::Value| {
        let client = client.clone();
        let endpoint = endpoint.clone();
        let api_key = settings.llm_api_key.clone();
        async move {
            client
                .post(&endpoint)
                .bearer_auth(api_key)
                .header("Content-Type", "application/json")
                .json(&body)
                .send()
                .await
        }
    };

    let mut response = send(body.clone()).await.context("无法连接 LLM 服务")?;
    let mut status = response.status();
    if !status.is_success() && status.as_u16() == 400 {
        let text = response.text().await.unwrap_or_default();
        let lower = text.to_lowercase();
        if body.get("max_tokens").is_some()
            && (lower.contains("max_tokens")
                || lower.contains("max_completion_tokens")
                || lower.contains("unknown field"))
        {
            if let Some(object) = body.as_object_mut() {
                object.remove("max_tokens");
            }
            response = send(body.clone()).await.context("重试 LLM 请求失败")?;
            status = response.status();
            if !status.is_success() {
                let error_text = response.text().await.unwrap_or_default();
                bail!(
                    "LLM 请求失败（{status}）：{}",
                    error_text.chars().take(300).collect::<String>()
                );
            }
        } else {
            bail!(
                "LLM 请求失败（{status}）：{}",
                text.chars().take(300).collect::<String>()
            );
        }
    }
    if !status.is_success() {
        let error_text = response.text().await.unwrap_or_default();
        bail!(
            "LLM 请求失败（{status}）：{}",
            error_text.chars().take(300).collect::<String>()
        );
    }
    let payload: serde_json::Value = response.json().await.context("LLM 返回内容不是合法 JSON")?;
    let text = extract_chat_content(&payload)
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
        .ok_or_else(|| anyhow!("LLM 返回了空内容"))?;
    Ok(text)
}

fn fallback_today(now: chrono::DateTime<Utc>) -> NaiveDate {
    now.with_timezone(&chrono::Local).date_naive()
}

fn finish_llm_response(payload: &serde_json::Value, fallback: NaiveDate) -> Result<Vec<DraftTask>> {
    let content = payload
        .pointer("/choices/0/message/content")
        .and_then(|value| value.as_str())
        .ok_or_else(|| anyhow!("LLM 响应里没有 choices[0].message.content"))?;
    parse_llm_content(content, fallback)
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::NaiveDate;

    #[test]
    fn parses_fenced_json_from_model() {
        let content = "```json\n{\"tasks\":[{\"title\":\"背单词\",\"date\":\"2026-12-24\",\"start\":\"8:00\",\"end\":\"08:40\",\"plannedMinutes\":40,\"repeat\":\"FREQ=DAILY\",\"priority\":\"high\",\"confidence\":\"high\",\"notes\":\"\"}]}\n```";
        let tasks = parse_llm_content(content, NaiveDate::from_ymd_opt(2026, 12, 23).unwrap()).unwrap();
        assert_eq!(tasks.len(), 1);
        assert_eq!(tasks[0].title, "背单词");
        assert_eq!(tasks[0].start, "08:00");
        assert_eq!(tasks[0].planned_minutes, 40);
    }

    #[test]
    fn missing_fields_mark_low_confidence() {
        let content = r#"{"tasks":[{"title":"阅读","notes":"没写时间"}]}"#;
        let tasks = parse_llm_content(content, NaiveDate::from_ymd_opt(2026, 12, 23).unwrap()).unwrap();
        assert_eq!(tasks.len(), 1);
        assert_eq!(tasks[0].date, "2026-12-23");
        assert_eq!(tasks[0].confidence, "low");
    }

    #[test]
    fn extracts_chat_content_from_string_and_segments() {
        let simple = json!({"choices":[{"message":{"content":"你好呀"}}]});
        assert_eq!(extract_chat_content(&simple).as_deref(), Some("你好呀"));
        let segments = json!({"choices":[{"message":{"content":[{"type":"text","text":"噜噜"},{"type":"text","text":"来了"}]}}]});
        assert_eq!(extract_chat_content(&segments).as_deref(), Some("噜噜来了"));
        assert_eq!(extract_chat_content(&json!({"choices":[]})), None);
    }

    #[test]
    fn llm_configuration_requires_all_three_fields() {
        let mut settings = Settings::default();
        assert!(!is_configured(&settings));
        settings.llm_base_url = "https://api.example.com/v1".into();
        settings.llm_model = "demo".into();
        assert!(!is_configured(&settings));
        settings.llm_api_key = "sk-test".into();
        assert!(is_configured(&settings));
    }
}
