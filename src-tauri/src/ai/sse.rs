//! Parser SSE (*Server-Sent Events*) zero-crate di atas byte stream `reqwest::Response::chunk()`.
//!
//! Mendukung:
//! - Event bernama (`event: content_block_delta` milik Anthropic)
//! - Baris `data:` multi-baris (`OpenAI-Compatible`, `Anthropic`, `Gemini`)
//! - Batas chunk yang terbelah di tengah karakter UTF-8 maupun pasangan `CRLF` (`\r\n`)

/// Satu event SSE utuh yang siap diproses adapter wire protocol.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SseEvent {
    pub event: Option<String>,
    pub data: String,
}

/// Akumulator streaming SSE berbasis `Vec<u8>` agar aman untuk chunk UTF-8 terbelah.
#[derive(Debug, Default)]
pub struct SseParser {
    buffer: Vec<u8>,
}

impl SseParser {
    pub fn new() -> Self {
        Self { buffer: Vec::new() }
    }

    /// Menambahkan potongan byte baru dari HTTP stream dan mengembalikan seluruh event lengkap.
    pub fn push_chunk(&mut self, chunk: &[u8]) -> Vec<SseEvent> {
        self.buffer.extend_from_slice(chunk);
        let mut events = Vec::new();

        while let Some((event_end, delim_len)) = find_event_delimiter(&self.buffer) {
            let raw_block = self.buffer.drain(..event_end).collect::<Vec<u8>>();
            self.buffer.drain(..delim_len);
            if let Some(ev) = parse_event_block(&raw_block) {
                events.push(ev);
            }
        }

        events
    }

    /// Memproses sisa buffer saat stream EOF tanpa trailing blank line.
    pub fn finish(&mut self) -> Vec<SseEvent> {
        if self.buffer.is_empty() {
            return Vec::new();
        }
        let raw_block = std::mem::take(&mut self.buffer);
        parse_event_block(&raw_block).into_iter().collect()
    }
}

/// Mencari pemisah blok SSE (`\n\n`, `\r\n\r\n`, atau `\r\r`).
fn find_event_delimiter(buf: &[u8]) -> Option<(usize, usize)> {
    let mut i = 0;
    while i + 1 < buf.len() {
        if buf[i] == b'\n' && buf[i + 1] == b'\n' {
            return Some((i, 2));
        }
        if i + 3 < buf.len()
            && buf[i] == b'\r'
            && buf[i + 1] == b'\n'
            && buf[i + 2] == b'\r'
            && buf[i + 3] == b'\n'
        {
            return Some((i, 4));
        }
        i += 1;
    }
    None
}

fn parse_event_block(raw: &[u8]) -> Option<SseEvent> {
    let text = String::from_utf8_lossy(raw);
    let mut event_name: Option<String> = None;
    let mut data_lines: Vec<&str> = Vec::new();

    for line in text.lines() {
        // Baris komentar / keep-alive SSE (`: ping`)
        if line.starts_with(':') || line.trim().is_empty() {
            continue;
        }
        if let Some(rest) = line.strip_prefix("event:") {
            let trimmed = rest.trim();
            if !trimmed.is_empty() {
                event_name = Some(trimmed.to_string());
            }
        } else if let Some(rest) = line.strip_prefix("data:") {
            let value = rest.strip_prefix(' ').unwrap_or(rest);
            data_lines.push(value);
        }
    }

    if data_lines.is_empty() {
        return None;
    }

    Some(SseEvent {
        event: event_name,
        data: data_lines.join("\n"),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_sse_handles_split_utf8_and_crlf() {
        let mut parser = SseParser::new();
        let full = "event: content_block_delta\r\ndata: {\"text\":\"Halo 🚀\"}\r\n\r\ndata: [DONE]\r\n\r\n";
        let bytes = full.as_bytes();
        let rocket_pos = full.find('🚀').unwrap() + 2; // potong di tengah multibyte UTF-8

        let first = parser.push_chunk(&bytes[..rocket_pos]);
        assert!(first.is_empty());

        let second = parser.push_chunk(&bytes[rocket_pos..]);
        assert_eq!(second.len(), 2);
        assert_eq!(second[0].event.as_deref(), Some("content_block_delta"));
        assert_eq!(second[0].data, "{\"text\":\"Halo 🚀\"}");
        assert_eq!(second[1].event, None);
        assert_eq!(second[1].data, "[DONE]");
    }

    #[test]
    fn test_sse_ignores_comments_and_handles_multiline_data() {
        let mut parser = SseParser::new();
        let evs = parser.push_chunk(b": keepalive\n\ndata: line1\ndata: line2\n\n");
        assert_eq!(evs.len(), 1);
        assert_eq!(evs[0].data, "line1\nline2");
    }

    #[test]
    fn test_sse_finish_flushes_trailing_block() {
        let mut parser = SseParser::new();
        assert!(parser.push_chunk(b"data: {\"done\":true}").is_empty());
        let tail = parser.finish();
        assert_eq!(tail.len(), 1);
        assert_eq!(tail[0].data, "{\"done\":true}");
    }
}
