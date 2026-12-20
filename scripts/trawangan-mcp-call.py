#!/usr/bin/env python3
"""Helper CLI tanpa dependensi eksternal untuk memanggil Local MCP Bridge trawangan.

Cocok dipakai saat mengakses trawangan MCP lewat Snowgate (atau skrip/terminal lokal)
karena membaca port dan Bearer Token secara dinamis dari `mcp-runtime.json` tanpa
menyimpan kredensial di dalam skrip.

Contoh pemakaian:
  python3 scripts/trawangan-mcp-call.py status
  python3 scripts/trawangan-mcp-call.py list
  python3 scripts/trawangan-mcp-call.py call get_terminal_context
  python3 scripts/trawangan-mcp-call.py call get_ohlcv_candles '{"symbol":"BTCUSDT","timeframe":"15m","limit":50}'
  python3 scripts/trawangan-mcp-call.py resources
  python3 scripts/trawangan-mcp-call.py read trawangan://chart/active
"""

import argparse
import json
import os
import sys
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple


PROTOCOL_VERSION = "2025-11-25"
APP_IDENTIFIER = "com.trawangan.app"
RUNTIME_FILENAME = "mcp-runtime.json"


def resolve_runtime_paths() -> List[Path]:
    """Mengembalikan daftar kandidat lokasi berkas `mcp-runtime.json` lintas OS."""
    home = Path.home()
    candidates: List[Path] = []

    env_path = os.environ.get("TRAWANGAN_MCP_RUNTIME")
    if env_path:
        candidates.append(Path(env_path).expanduser())

    xdg_data = os.environ.get("XDG_DATA_HOME")
    if xdg_data:
        candidates.append(Path(xdg_data) / APP_IDENTIFIER / RUNTIME_FILENAME)

    candidates.extend([
        home / ".local" / "share" / APP_IDENTIFIER / RUNTIME_FILENAME,
        home / "Library" / "Application Support" / APP_IDENTIFIER / RUNTIME_FILENAME,
    ])

    appdata = os.environ.get("APPDATA")
    if appdata:
        candidates.append(Path(appdata) / APP_IDENTIFIER / RUNTIME_FILENAME)

    return candidates


def load_connection() -> Tuple[str, str, Optional[int], Optional[Path]]:
    """Memuat URL endpoint dan Bearer Token dari environment atau `mcp-runtime.json`."""
    env_url = os.environ.get("TRAWANGAN_MCP_URL", "").strip()
    env_token = os.environ.get("TRAWANGAN_MCP_TOKEN", "").strip()
    if env_url and env_token:
        return env_url, env_token, None, None

    for path in resolve_runtime_paths():
        if not path.is_file():
            continue
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError) as exc:
            raise RuntimeError(f"Gagal membaca {path}: {exc}") from exc

        port = data.get("port")
        token = str(data.get("token", "")).strip()
        pid = data.get("pid")
        if not port or not token:
            raise RuntimeError(f"Isi {path} tidak lengkap (port/token kosong).")

        return f"http://127.0.0.1:{int(port)}/mcp", token, pid, path

    checked = "\n  - ".join(str(p) for p in resolve_runtime_paths())
    raise RuntimeError(
        "Berkas mcp-runtime.json tidak ditemukan. "
        "Pastikan aplikasi trawangan sedang berjalan dan Local MCP Bridge aktif.\n"
        f"Lokasi yang diperiksa:\n  - {checked}"
    )


def parse_sse_or_json(raw_body: str, content_type: str) -> Dict[str, Any]:
    """Mengurai respons JSON langsung atau Streamable HTTP SSE (`data: {...}`)."""
    text = raw_body.strip()
    if not text:
        return {}

    if "text/event-stream" in content_type.lower() or text.startswith("data:") or "\ndata:" in text:
        messages: List[Dict[str, Any]] = []
        data_lines: List[str] = []
        for line in text.splitlines():
            if line.startswith("data:"):
                data_lines.append(line[5:].lstrip())
            elif line.strip() == "" and data_lines:
                payload = "\n".join(data_lines).strip()
                data_lines.clear()
                if payload and payload != "[DONE]":
                    try:
                        messages.append(json.loads(payload))
                    except json.JSONDecodeError:
                        continue
        if data_lines:
            payload = "\n".join(data_lines).strip()
            if payload and payload != "[DONE]":
                try:
                    messages.append(json.loads(payload))
                except json.JSONDecodeError:
                    pass
        if not messages:
            raise RuntimeError(f"Respons SSE tidak berisi JSON valid: {text[:300]}")
        # Ambil pesan terakhir yang memiliki result atau error.
        for msg in reversed(messages):
            if isinstance(msg, dict) and ("result" in msg or "error" in msg):
                return msg
        return messages[-1]

    return json.loads(text)


class McpHttpClient:
    """Klien HTTP minimal untuk endpoint Streamable HTTP trawangan MCP."""

    def __init__(self, url: str, token: str, timeout: float = 15.0) -> None:
        self.url = url
        self.token = token
        self.timeout = timeout
        self.session_id: Optional[str] = None
        self._next_id = 1

    def _post(self, payload: Dict[str, Any]) -> Tuple[int, Dict[str, str], str]:
        body = json.dumps(payload).encode("utf-8")
        headers = {
            "Authorization": f"Bearer {self.token}",
            "Content-Type": "application/json",
            "Accept": "application/json, text/event-stream",
        }
        if self.session_id:
            headers["Mcp-Session-Id"] = self.session_id

        req = urllib.request.Request(self.url, data=body, headers=headers, method="POST")
        try:
            with urllib.request.urlopen(req, timeout=self.timeout) as resp:
                resp_headers = {k.lower(): v for k, v in resp.headers.items()}
                raw = resp.read().decode("utf-8", errors="replace")
                return resp.status, resp_headers, raw
        except urllib.error.HTTPError as exc:
            detail = exc.read().decode("utf-8", errors="replace").strip()
            if exc.code == 401:
                raise RuntimeError("HTTP 401 Unauthorized: Bearer Token tidak valid atau sudah dirotasi.") from exc
            if exc.code == 403:
                raise RuntimeError("HTTP 403 Forbidden: permintaan ditolak oleh validasi Origin/Host server.") from exc
            raise RuntimeError(f"HTTP {exc.code} dari server MCP: {detail or exc.reason}") from exc
        except urllib.error.URLError as exc:
            raise RuntimeError(
                f"Tidak bisa terhubung ke {self.url} ({exc.reason}). "
                "Pastikan trawangan dan Local MCP Bridge sedang berjalan."
            ) from exc

    def initialize(self) -> Dict[str, Any]:
        req_id = self._next_id
        self._next_id += 1
        payload = {
            "jsonrpc": "2.0",
            "id": req_id,
            "method": "initialize",
            "params": {
                "protocolVersion": PROTOCOL_VERSION,
                "capabilities": {},
                "clientInfo": {
                    "name": "trawangan-snowgate-helper",
                    "version": "1.0.0",
                },
            },
        }
        _status, headers, raw = self._post(payload)
        sid = headers.get("mcp-session-id")
        if sid:
            self.session_id = sid

        parsed = parse_sse_or_json(raw, headers.get("content-type", ""))
        if "error" in parsed:
            raise RuntimeError(f"Gagal initialize MCP: {json.dumps(parsed['error'], ensure_ascii=False)}")

        # Kirim notifikasi initialized (abaikan jika server merespons 202 kosong).
        self._post({
            "jsonrpc": "2.0",
            "method": "notifications/initialized",
        })
        return parsed.get("result", {})

    def request(self, method: str, params: Optional[Dict[str, Any]] = None) -> Any:
        req_id = self._next_id
        self._next_id += 1
        payload: Dict[str, Any] = {
            "jsonrpc": "2.0",
            "id": req_id,
            "method": method,
        }
        if params is not None:
            payload["params"] = params

        _status, headers, raw = self._post(payload)
        parsed = parse_sse_or_json(raw, headers.get("content-type", ""))
        if "error" in parsed:
            raise RuntimeError(f"MCP error ({method}): {json.dumps(parsed['error'], ensure_ascii=False)}")
        return parsed.get("result")


def parse_json_args(args_raw: Optional[str], args_file: Optional[str]) -> Dict[str, Any]:
    """Mem-parsing argumen JSON dari argumen CLI, berkas, atau stdin (`-`)."""
    if args_file:
        text = Path(args_file).read_text(encoding="utf-8")
    elif args_raw == "-":
        text = sys.stdin.read()
    elif args_raw:
        text = args_raw
    else:
        return {}

    text = text.strip()
    if not text:
        return {}

    parsed = json.loads(text)
    if not isinstance(parsed, dict):
        raise ValueError("Argumen tool harus berupa objek JSON (contoh: '{\"symbol\":\"BTCUSDT\"}').")
    return parsed


def print_json(data: Any) -> None:
    print(json.dumps(data, indent=2, ensure_ascii=False))


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Helper CLI untuk memanggil Local MCP Bridge trawangan (kompatibel dengan Snowgate)."
    )
    parser.add_argument(
        "--timeout",
        type=float,
        default=15.0,
        help="Timeout HTTP dalam detik (default: 15).",
    )

    sub = parser.add_subparsers(dest="command", required=True)

    sub.add_parser("status", help="Cek koneksi ke server trawangan MCP tanpa menampilkan token.")

    p_list = sub.add_parser("list", help="Tampilkan daftar tool yang tersedia.")
    p_list.add_argument("--json", action="store_true", help="Tampilkan skema JSON penuh.")

    p_call = sub.add_parser("call", help="Panggil tool MCP.")
    p_call.add_argument("tool", help="Nama tool MCP (mis. get_terminal_context).")
    p_call.add_argument(
        "args",
        nargs="?",
        default=None,
        help="Argumen dalam format JSON string, atau '-' untuk membaca dari stdin.",
    )
    p_call.add_argument(
        "--args-file",
        default=None,
        help="Path berkas JSON berisi argumen tool.",
    )
    p_call.add_argument(
        "--raw",
        action="store_true",
        help="Tampilkan hasil mentah JSON-RPC tanpa menyederhanakan blok teks.",
    )

    sub.add_parser("resources", help="Tampilkan daftar MCP resources.")

    p_read = sub.add_parser("read", help="Baca satu MCP resource berdasarkan URI.")
    p_read.add_argument("uri", help="URI resource (mis. trawangan://chart/active).")

    sub.add_parser("prompts", help="Tampilkan daftar MCP prompts.")

    return parser


def main() -> int:
    parser = build_parser()
    args = parser.parse_args()

    try:
        url, token, pid, runtime_path = load_connection()
        client = McpHttpClient(url=url, token=token, timeout=args.timeout)
        init_result = client.initialize()

        if args.command == "status":
            print_json({
                "ok": True,
                "url": url,
                "pid": pid,
                "runtimeFile": str(runtime_path) if runtime_path else "env",
                "serverInfo": init_result.get("serverInfo"),
                "protocolVersion": init_result.get("protocolVersion"),
            })
            return 0

        if args.command == "list":
            result = client.request("tools/list") or {}
            if args.json:
                print_json(result)
            else:
                tools = result.get("tools", [])
                for tool in tools:
                    name = tool.get("name", "")
                    desc = (tool.get("description") or "").replace("\n", " ").strip()
                    short_desc = desc[:110] + ("..." if len(desc) > 110 else "")
                    print(f"- {name}: {short_desc}")
                print(f"\nTotal: {len(tools)} tool")
            return 0

        if args.command == "call":
            tool_args = parse_json_args(args.args, args.args_file)
            result = client.request(
                "tools/call",
                {"name": args.tool, "arguments": tool_args},
            )
            if args.raw:
                print_json(result)
                return 0

            # Jika respons hanya berupa satu blok text JSON, tampilkan langsung agar rapi.
            content = result.get("content") if isinstance(result, dict) else None
            if (
                isinstance(content, list)
                and len(content) == 1
                and isinstance(content[0], dict)
                and content[0].get("type") == "text"
            ):
                text = content[0].get("text", "")
                try:
                    print_json(json.loads(text))
                except json.JSONDecodeError:
                    print(text)
            else:
                print_json(result)

            return 1 if isinstance(result, dict) and result.get("isError") else 0

        if args.command == "resources":
            print_json(client.request("resources/list"))
            return 0

        if args.command == "read":
            print_json(client.request("resources/read", {"uri": args.uri}))
            return 0

        if args.command == "prompts":
            print_json(client.request("prompts/list"))
            return 0

        parser.error(f"Perintah tidak dikenal: {args.command}")
        return 2

    except Exception as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
