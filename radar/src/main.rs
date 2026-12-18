//! nest-radar —— 鼠窝 Nest 的进展雷达
//!
//! 从 stdin 读一份 JSON 抓取计划，并发抓取：
//!   - arXiv API（Atom，按检索式）
//!   - OpenAlex API（按检索词）
//!   - RSS / Atom 源（科技媒体、公众号同步站、自定义 RSS）
//! 统一归一化后从 stdout 输出一份 JSON。
//!
//! 用法：echo '<plan>' | nest-radar

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::io::{Read, Write};
use std::time::{Duration, Instant};

const UA_APP: &str = "NestRadar/1.0 (private friends nest)";
const UA_DESKTOP: &str =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36";
const MAX_BODY: u64 = 8 * 1024 * 1024;

#[derive(Deserialize)]
struct Plan {
    #[serde(default)]
    arxiv: Vec<ArxivQuery>,
    #[serde(default)]
    openalex: Vec<OpenAlexQuery>,
    #[serde(default)]
    rss: Vec<RssSource>,
}

#[derive(Deserialize)]
struct ArxivQuery {
    id: String,
    query: String,
    #[serde(default = "default_max")]
    max: usize,
}

#[derive(Deserialize)]
struct OpenAlexQuery {
    id: String,
    query: String,
    from: String,
    #[serde(default)]
    to: String,
    #[serde(default = "default_per_page")]
    per_page: usize,
}

#[derive(Deserialize)]
struct RssSource {
    id: String,
    url: String,
    #[serde(default)]
    ua: Option<String>,
}

fn default_max() -> usize {
    6
}
fn default_per_page() -> usize {
    6
}

#[derive(Serialize, Default)]
struct Out {
    items: Vec<Item>,
    errors: Vec<ErrItem>,
    stats: Stats,
}

#[derive(Serialize, Default)]
struct Stats {
    sources: usize,
    ok: usize,
    items: usize,
    ms: u128,
}

#[derive(Serialize)]
struct ErrItem {
    #[serde(rename = "sourceId")]
    source_id: String,
    message: String,
}

#[derive(Serialize, Clone)]
struct Item {
    #[serde(rename = "sourceId")]
    source_id: String,
    #[serde(rename = "externalId")]
    external_id: String,
    title: String,
    url: String,
    summary: String,
    image: String,
    authors: String,
    venue: String,
    #[serde(rename = "publishedAt")]
    published_at: String,
    extra: serde_json::Value,
}

fn tls_config() -> std::sync::Arc<rustls::ClientConfig> {
    let mut roots = rustls::RootCertStore::empty();
    roots.extend(webpki_roots::TLS_SERVER_ROOTS.iter().cloned());
    // 允许通过 NEST_CA_CERT / SSL_CERT_FILE 追加自签 / 网关 CA（公司代理、抓包调试等场景）
    let ca_path = std::env::var("NEST_CA_CERT").or_else(|_| std::env::var("SSL_CERT_FILE"));
    if let Ok(path) = ca_path {
        if let Ok(data) = std::fs::read(&path) {
            let mut cursor = std::io::Cursor::new(data);
            if let Ok(certs) = rustls_pemfile::certs(&mut cursor).collect::<Result<Vec<_>, _>>() {
                for cert in certs {
                    let _ = roots.add(cert);
                }
            }
        }
    }
    std::sync::Arc::new(
        rustls::ClientConfig::builder()
            .with_root_certificates(roots)
            .with_no_client_auth(),
    )
}

fn agent(timeout_secs: u64) -> ureq::Agent {
    ureq::AgentBuilder::new()
        .timeout(Duration::from_secs(timeout_secs))
        .user_agent(UA_APP)
        .tls_config(tls_config())
        .build()
}

fn get_bytes(agent: &ureq::Agent, url: &str, ua: &str) -> Result<(String, Vec<u8>), String> {
    let resp = agent
        .get(url)
        .set("User-Agent", ua)
        .set("Accept", "application/json, application/atom+xml, application/rss+xml, application/xml, text/xml, */*")
        .call()
        .map_err(|e| match e {
            ureq::Error::Status(code, _) => format!("HTTP {}", code),
            ureq::Error::Transport(t) => format!("网络错误: {}", t),
        })?;
    let final_url = resp.get_url().to_string();
    let mut buf = Vec::new();
    resp.into_reader()
        .take(MAX_BODY)
        .read_to_end(&mut buf)
        .map_err(|e| format!("读取响应失败: {}", e))?;
    Ok((final_url, buf))
}

struct AgentSet {
    fast: ureq::Agent,
    slow: ureq::Agent,
}

fn fetch_arxiv(set: &AgentSet, q: &ArxivQuery) -> Result<Vec<Item>, String> {
    let encoded = urlencode(&q.query);
    let url = format!(
        "https://export.arxiv.org/api/query?search_query={}&start=0&max_results={}&sortBy=submittedDate&sortOrder=descending",
        encoded, q.max
    );
    // arXiv 限流挺严：遇 429 / 503 退避重试两次
    let mut last_err = String::new();
    let mut bytes_opt: Option<Vec<u8>> = None;
    for attempt in 0..3 {
        match get_bytes(&set.slow, &url, UA_APP) {
            Ok((_, b)) => { bytes_opt = Some(b); break; }
            Err(e) => {
                let retryable = e.contains("429") || e.contains("503") || e.contains("timed out") || e.contains("timed");
                last_err = e;
                if attempt < 2 && retryable {
                    std::thread::sleep(Duration::from_millis(4000 + attempt as u64 * 3000));
                } else {
                    break;
                }
            }
        }
    }
    let bytes = match bytes_opt {
        Some(b) => b,
        None => return Err(last_err),
    };
    let feed = feed_rs::parser::parse(&bytes[..]).map_err(|e| format!("arXiv XML 解析失败: {}", e))?;
    let mut items = Vec::new();
    for entry in feed.entries {
        let title = entry
            .title
            .map(|t| collapse(&t.content))
            .unwrap_or_default();
        if title.is_empty() {
            continue;
        }
        let summary = entry
            .summary
            .map(|s| collapse(&strip_tags(&s.content)))
            .unwrap_or_default();
        let mut url = entry.id.clone();
        for link in &entry.links {
            let rel = link.rel.as_deref().unwrap_or("");
            if rel == "alternate" || rel.is_empty() {
                url = link.href.clone();
                break;
            }
        }
        let url = url.replace("http://", "https://");
        let external_id = format!("arxiv:{}", entry.id);
        let authors: Vec<String> = entry
            .authors
            .iter()
            .map(|a| a.name.clone())
            .filter(|n| !n.is_empty())
            .take(5)
            .collect();
        let venue = entry
            .categories
            .first()
            .map(|c| c.term.clone())
            .unwrap_or_else(|| "arXiv".into());
        let published = entry
            .published
            .or(entry.updated)
            .map(|d| d.to_rfc3339())
            .unwrap_or_default();
        items.push(Item {
            source_id: format!("arxiv:{}", q.id),
            external_id,
            title,
            url,
            summary,
            image: String::new(),
            authors: authors.join(", "),
            venue,
            published_at: published,
            extra: serde_json::json!({ "field": q.id, "via": "arXiv" }),
        });
    }
    Ok(items)
}

fn fetch_openalex(set: &AgentSet, q: &OpenAlexQuery) -> Result<Vec<Item>, String> {
    let mut filter = format!(
        "title_and_abstract.search:{},from_publication_date:{},type:article",
        urlencode(&q.query),
        urlencode(&q.from)
    );
    if !q.to.is_empty() {
        filter.push_str(&format!(",to_publication_date:{}", urlencode(&q.to)));
    }
    let mut url = format!(
        "https://api.openalex.org/works?filter={}&sort=publication_date:desc&per-page={}&select=id,doi,title,publication_date,primary_location,authorships,abstract_inverted_index",
        filter,
        q.per_page.min(15)
    );
    if let Ok(key) = std::env::var("OPENALEX_API_KEY") {
        if !key.trim().is_empty() {
            url.push_str(&format!("&api_key={}", urlencode(key.trim())));
        }
    }
    let (_, bytes) = get_bytes(&set.slow, &url, UA_APP)?;
    let v: serde_json::Value = serde_json::from_slice(&bytes).map_err(|e| format!("OpenAlex JSON 解析失败: {}", e))?;
    let arr = v
        .get("results")
        .and_then(|r| r.as_array())
        .ok_or_else(|| "OpenAlex 返回里没有 results".to_string())?;
    let mut items = Vec::new();
    for w in arr {
        let title = w.get("title").and_then(|t| t.as_str()).unwrap_or("").trim().to_string();
        if title.is_empty() {
            continue;
        }
        let doi = w.get("doi").and_then(|t| t.as_str()).unwrap_or("");
        let oid = w.get("id").and_then(|t| t.as_str()).unwrap_or("");
        let external_id = if !doi.is_empty() {
            format!("doi:{}", doi.trim_start_matches("https://doi.org/"))
        } else {
            format!("openalex:{}", oid.rsplit('/').next().unwrap_or(oid))
        };
        let loc = w.get("primary_location").and_then(|l| l.as_object());
        let venue = loc
            .and_then(|l| l.get("source"))
            .and_then(|s| s.get("display_name"))
            .and_then(|s| s.as_str())
            .unwrap_or("OpenAlex")
            .to_string();
        let url = loc
            .and_then(|l| l.get("landing_page_url"))
            .and_then(|s| s.as_str())
            .or_else(|| if doi.is_empty() { None } else { Some(doi) })
            .unwrap_or(oid)
            .to_string();
        let authors: Vec<String> = w
            .get("authorships")
            .and_then(|a| a.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|a| {
                        a.get("author")
                            .and_then(|x| x.get("display_name"))
                            .and_then(|n| n.as_str())
                            .map(|s| s.to_string())
                    })
                    .take(5)
                    .collect()
            })
            .unwrap_or_default();
        let summary = abstract_from_inverted(w.get("abstract_inverted_index"));
        let date = w.get("publication_date").and_then(|d| d.as_str()).unwrap_or("");
        // OpenAlex 偶有“未来论文”，直接丢掉
        let today = {
            let secs = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
            let days = secs / 86400;
            // 简单的 civil-from-days 转换
            let z = days as i64 + 719468;
            let era = if z >= 0 { z } else { z - 146096 } / 146097;
            let doe = (z - era * 146097) as u64;
            let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
            let y = yoe as i64 + era * 400;
            let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
            let mp = (5 * doy + 2) / 153;
            let d = doy - (153 * mp + 2) / 5 + 1;
            let m = if mp < 10 { mp + 3 } else { mp - 9 };
            let y = if m <= 2 { y + 1 } else { y };
            format!("{:04}-{:02}-{:02}", y, m, d)
        };
        if !date.is_empty() && date > today.as_str() {
            continue;
        }
        let published = if date.is_empty() {
            String::new()
        } else {
            format!("{}T00:00:00Z", date)
        };
        items.push(Item {
            source_id: format!("openalex:{}", q.id),
            external_id,
            title: collapse(&title),
            url: url.replace("http://", "https://"),
            summary,
            image: String::new(),
            authors: authors.join(", "),
            venue,
            published_at: published,
            extra: serde_json::json!({ "field": q.id, "via": "OpenAlex" }),
        });
    }
    Ok(items)
}

fn abstract_from_inverted(v: Option<&serde_json::Value>) -> String {
    let Some(map) = v.and_then(|m| m.as_object()) else {
        return String::new();
    };
    let mut pairs: Vec<(u64, &str)> = Vec::new();
    for (word, positions) in map {
        if let Some(arr) = positions.as_array() {
            for p in arr {
                if let Some(n) = p.as_u64() {
                    pairs.push((n, word.as_str()));
                }
            }
        }
    }
    pairs.sort_by_key(|x| x.0);
    let text: Vec<&str> = pairs.iter().map(|x| x.1).collect();
    let joined = text.join(" ");
    truncate_chars(&joined, 700)
}

fn fetch_rss(set: &AgentSet, src: &RssSource) -> Result<Vec<Item>, String> {
    let ua = match src.ua.as_deref() {
        Some("desktop") => UA_DESKTOP,
        Some("app") => UA_APP,
        _ => UA_DESKTOP,
    };
    let (final_url, bytes) = get_bytes(&set.fast, &src.url, ua)?;
    let feed = feed_rs::parser::parse(&bytes[..]).map_err(|e| format!("RSS 解析失败: {}", e))?;
    let feed_title = feed.title.map(|t| t.content).unwrap_or_default();
    let mut items = Vec::new();
    for entry in feed.entries.into_iter().take(18) {
        let title = entry.title.map(|t| collapse(&strip_tags(&t.content))).unwrap_or_default();
        if title.is_empty() {
            continue;
        }
        let link = entry
            .links
            .iter()
            .find(|l| l.rel.as_deref().unwrap_or("alternate") == "alternate")
            .or_else(|| entry.links.first())
            .map(|l| l.href.clone())
            .unwrap_or_default();
        let summary_src = entry.summary.as_ref().map(|s| s.content.clone()).unwrap_or_default();
        let content_src = entry.content.as_ref().and_then(|c| c.body.clone()).unwrap_or_default();
        let summary_raw = if summary_src.is_empty() { content_src.clone() } else { summary_src.clone() };
        let summary = truncate_chars(&collapse(&strip_tags(&summary_raw)), 420);
        let mut image = String::new();
        'media_outer: for m in &entry.media {
            for c in &m.content {
                if let Some(u) = &c.url {
                    let is_image = c
                        .content_type
                        .as_ref()
                        .map(|t| t.to_string().starts_with("image"))
                        .unwrap_or(true);
                    let s = u.to_string();
                    if is_image && !s.is_empty() {
                        image = s;
                        break 'media_outer;
                    }
                }
            }
        }
        if image.is_empty() {
            // 从正文里抠第一张图（部分中文 RSS 只给 content:encoded）
            image = first_img_src(&summary_src)
                .or_else(|| first_img_src(&content_src))
                .unwrap_or_default();
        }
        let authors: Vec<String> = entry
            .authors
            .iter()
            .map(|a| a.name.clone())
            .filter(|n| !n.is_empty())
            .take(3)
            .collect();
        let published = entry
            .published
            .or(entry.updated)
            .map(|d| d.to_rfc3339())
            .unwrap_or_default();
        let external_id = if !entry.id.is_empty() && entry.id.starts_with("http") {
            entry.id.clone()
        } else if !link.is_empty() {
            link.clone()
        } else {
            format!("{}-{}", src.id, simple_hash(&title))
        };
        items.push(Item {
            source_id: format!("rss:{}", src.id),
            external_id,
            title,
            url: link,
            summary,
            image,
            authors: authors.join(", "),
            venue: feed_title.clone(),
            published_at: published,
            extra: serde_json::json!({ "feedUrl": final_url }),
        });
    }
    Ok(items)
}

fn urlencode(s: &str) -> String {
    let mut out = String::new();
    for b in s.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => out.push(b as char),
            b' ' => out.push_str("%20"),
            _ => out.push_str(&format!("%{:02X}", b)),
        }
    }
    out
}

fn strip_tags(html: &str) -> String {
    let mut out = String::with_capacity(html.len());
    let mut in_tag = false;
    for ch in html.chars() {
        match ch {
            '<' => in_tag = true,
            '>' => {
                in_tag = false;
                out.push(' ');
            }
            _ if !in_tag => out.push(ch),
            _ => {}
        }
    }
    out.replace("&nbsp;", " ")
        .replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&apos;", "'")
}

fn collapse(s: &str) -> String {
    s.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn truncate_chars(s: &str, n: usize) -> String {
    let chars: Vec<char> = s.chars().collect();
    if chars.len() <= n {
        return s.to_string();
    }
    let mut t: String = chars[..n].iter().collect();
    t.push('…');
    t
}

fn first_img_src(html: &str) -> Option<String> {
    let lower = html.to_lowercase();
    let idx = lower.find("<img")?;
    let rest = &html[idx..];
    let end = rest.find('>')?;
    let tag = &rest[..end];
    let attr = ["data-original=", "data-src=", "src="]
        .iter()
        .find_map(|key| {
            let lower_tag = tag.to_lowercase();
            let pos = lower_tag.find(key)?;
            let after = &tag[pos + key.len()..];
            let quote = after.chars().next()?;
            if quote == '"' || quote == '\'' {
                let inner = &after[1..];
                let close = inner.find(quote)?;
                Some(inner[..close].to_string())
            } else {
                let close = after.find(|c: char| c.is_whitespace() || c == '>').unwrap_or(after.len());
                Some(after[..close].to_string())
            }
        })?;
    if attr.starts_with("http") {
        Some(attr.replace("http://", "https://"))
    } else {
        None
    }
}

fn simple_hash(s: &str) -> u64 {
    let mut h: u64 = 1469598103934665603;
    for b in s.bytes() {
        h ^= b as u64;
        h = h.wrapping_mul(1099511628211);
    }
    h
}

fn main() {
    let started = Instant::now();
    let mut input = String::new();
    if std::io::stdin().read_to_string(&mut input).is_err() {
        eprintln!("读取 stdin 失败");
        std::process::exit(1);
    }
    let plan: Plan = match serde_json::from_str(&input) {
        Ok(p) => p,
        Err(e) => {
            eprintln!("抓取计划 JSON 解析失败: {}", e);
            std::process::exit(1);
        }
    };

    let total_sources = plan.arxiv.len() + plan.openalex.len() + plan.rss.len();
    let mut out = Out::default();
    let mut ok_sources = 0usize;

    // 三个采集器并行：arXiv（遵守 3s 礼貌间隔）、OpenAlex、RSS
    let plan_ref = &plan;
    let (arxiv_results, openalex_results, rss_results) = std::thread::scope(|scope| {
        let h_arxiv = scope.spawn(|| {
            let set = AgentSet { fast: agent(15), slow: agent(45) };
            let mut res = Vec::new();
            for (i, q) in plan_ref.arxiv.iter().enumerate() {
                if i > 0 {
                    std::thread::sleep(Duration::from_millis(3000));
                }
                res.push((format!("arxiv:{}", q.id), fetch_arxiv(&set, q)));
            }
            res
        });
        let h_openalex = scope.spawn(|| {
            let set = AgentSet { fast: agent(15), slow: agent(45) };
            let mut res = Vec::new();
            for q in &plan_ref.openalex {
                res.push((format!("openalex:{}", q.id), fetch_openalex(&set, q)));
            }
            res
        });
        let h_rss = scope.spawn(|| {
            let mut res = Vec::new();
            // 4 个线程并行抓 RSS
            let chunks: Vec<&RssSource> = plan_ref.rss.iter().collect();
            let n = chunks.len();
            let workers = 4.min(n.max(1));
            let mut handles = Vec::new();
            for w in 0..workers {
                let slice: Vec<&RssSource> = chunks.iter().skip(w).step_by(workers).cloned().collect();
                handles.push(scope.spawn(move || {
                    let set = AgentSet { fast: agent(15), slow: agent(45) };
                    let mut local = Vec::new();
                    for src in slice {
                        local.push((format!("rss:{}", src.id), fetch_rss(&set, src)));
                    }
                    local
                }));
            }
            for h in handles {
                if let Ok(part) = h.join() {
                    res.extend(part);
                }
            }
            res
        });
        (
            h_arxiv.join().unwrap_or_default(),
            h_openalex.join().unwrap_or_default(),
            h_rss.join().unwrap_or_default(),
        )
    });

    let mut seen: HashMap<String, ()> = HashMap::new();
    for (source_id, result) in arxiv_results
        .into_iter()
        .chain(openalex_results)
        .chain(rss_results)
    {
        match result {
            Ok(mut items) => {
                ok_sources += 1;
                for item in items.drain(..) {
                    if seen.insert(item.external_id.clone(), ()).is_none() {
                        out.items.push(item);
                    }
                }
            }
            Err(message) => out.errors.push(ErrItem { source_id, message }),
        }
    }

    out.stats = Stats {
        sources: total_sources,
        ok: ok_sources,
        items: out.items.len(),
        ms: started.elapsed().as_millis(),
    };

    let json = serde_json::to_string(&out).expect("serialize");
    let mut stdout = std::io::stdout();
    if stdout.write_all(json.as_bytes()).is_err() {
        std::process::exit(1);
    }
    let _ = stdout.flush();
}
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn urlencode_handles_cjk_and_spaces() {
        assert_eq!(urlencode("a b&c"), "a%20b%26c");
        assert_eq!(urlencode("电池"), "%E7%94%B5%E6%B1%A0");
    }

    #[test]
    fn strip_tags_removes_markup_and_entities() {
        assert_eq!(collapse(&strip_tags("<p>Hello <b>world</b>&amp; more</p>")), "Hello world & more");
    }

    #[test]
    fn first_img_src_finds_lazy_and_plain() {
        assert_eq!(first_img_src("<p><img data-src=\"https://a.com/x.jpg\"></p>"), Some("https://a.com/x.jpg".into()));
        assert_eq!(first_img_src("<img src='http://b.com/y.png'>"), Some("https://b.com/y.png".into()));
        assert_eq!(first_img_src("<img alt=nothing>"), None);
    }

    #[test]
    fn truncate_chars_respects_cjk() {
        assert_eq!(truncate_chars("一二三四五", 3), "一二三…");
        assert_eq!(truncate_chars("abc", 5), "abc");
    }

    #[test]
    fn abstract_from_inverted_rebuilds_sentence() {
        let v = serde_json::json!({"world": [1], "hello": [0], "again": [2]});
        assert_eq!(abstract_from_inverted(Some(&v)), "hello world again");
        assert_eq!(abstract_from_inverted(None), "");
    }
}
