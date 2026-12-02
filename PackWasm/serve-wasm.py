"""Preview a staged UE Wasm package with isolation headers and byte ranges."""

import argparse
import functools
import json
import os
import re
import sys
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlsplit


DEFAULT_CONFIG_PATH = Path(__file__).resolve().parent / "wasm-config.json"


class WasmRequestHandler(SimpleHTTPRequestHandler):
    extensions_map = {
        **SimpleHTTPRequestHandler.extensions_map,
        ".wasm": "application/wasm",
        ".js": "text/javascript",
        ".mjs": "text/javascript",
        ".json": "application/json",
        ".pak": "application/octet-stream",
        ".ucas": "application/octet-stream",
        ".utoc": "application/octet-stream",
        ".bin": "application/octet-stream",
    }

    def end_headers(self):
        self.send_header("Cross-Origin-Opener-Policy", "same-origin")
        self.send_header("Cross-Origin-Embedder-Policy", "require-corp")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.send_header("Cache-Control", "no-cache")
        self.send_header("X-Content-Type-Options", "nosniff")
        super().end_headers()

    def resolve_file(self):
        try:
            request_path = unquote(urlsplit(self.path).path, errors="strict")
            if "\\" in request_path or "\0" in request_path or ":" in request_path:
                raise ValueError("Invalid path")
            parts = request_path.split("/")
            if ".." in parts:
                raise ValueError("Path traversal")
            root = Path(self.directory).resolve()
            candidate = root.joinpath(*[part for part in parts if part]).resolve()
            candidate.relative_to(root)
            if candidate.is_dir():
                candidate = (candidate / "index.html").resolve()
                candidate.relative_to(root)
            return candidate
        except (ValueError, OSError):
            return None

    def send_head(self):
        path = self.resolve_file()
        if path is None:
            self.send_error(HTTPStatus.FORBIDDEN, "Invalid package path")
            return None
        try:
            source = path.open("rb") if path.is_file() else None
        except OSError:
            source = None
        if source is None:
            self.send_error(HTTPStatus.NOT_FOUND, "File not found")
            return None

        file_stat = os.fstat(source.fileno())
        size = file_stat.st_size
        start, end = 0, size - 1
        requested_range = self.headers.get("Range")
        if requested_range:
            match = re.fullmatch(r"bytes=([0-9]{0,30})-([0-9]{0,30})", requested_range.strip())
            valid = match is not None and any(match.groups()) and size > 0
            if valid:
                first, last = match.groups()
                if first:
                    start = int(first)
                    end = min(int(last), size - 1) if last else size - 1
                    valid = start < size and start <= end
                else:
                    suffix = int(last)
                    valid = suffix > 0
                    start = max(0, size - suffix)
            if not valid:
                source.close()
                self.send_response(HTTPStatus.REQUESTED_RANGE_NOT_SATISFIABLE)
                self.send_header("Content-Range", f"bytes */{size}")
                self.send_header("Content-Length", "0")
                self.send_header("Accept-Ranges", "bytes")
                self.end_headers()
                return None

        self.remaining = end - start + 1
        self.send_response(HTTPStatus.PARTIAL_CONTENT if requested_range else HTTPStatus.OK)
        self.send_header("Content-Type", self.guess_type(str(path)))
        self.send_header("Content-Length", str(self.remaining))
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Last-Modified", self.date_time_string(file_stat.st_mtime))
        if requested_range:
            self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        self.end_headers()
        source.seek(start)
        return source

    def copyfile(self, source, outputfile):
        while self.remaining > 0:
            chunk = source.read(min(self.remaining, 1024 * 1024))
            if not chunk:
                break
            outputfile.write(chunk)
            self.remaining -= len(chunk)


def create_server(package_dir, host="127.0.0.1", port=8088):
    package_dir = Path(package_dir).resolve()
    if not package_dir.is_dir():
        raise ValueError(f"UE 包目录不存在：{package_dir}")
    handler = functools.partial(WasmRequestHandler, directory=str(package_dir))
    return ThreadingHTTPServer((host, port), handler)


def load_config(config_path):
    config_file = Path(config_path)
    if not config_file.is_file():
        raise ValueError(f"配置文件不存在：{config_file}")
    try:
        raw = json.loads(config_file.read_text(encoding="utf-8-sig"))
    except (OSError, UnicodeDecodeError, ValueError) as error:
        raise ValueError(f"配置文件解析失败（{config_file}）：{error}") from error
    if not isinstance(raw, dict):
        raise ValueError(f"配置文件根节点必须是 JSON 对象：{config_file}")
    base_dir = config_file.resolve().parent
    result = {}
    package_value = raw.get("packageDir") if "packageDir" in raw else raw.get("package_dir")
    if package_value is not None:
        if not isinstance(package_value, str) or not package_value.strip():
            raise ValueError("配置文件中的 packageDir 必须是非空路径字符串。")
        path = Path(package_value)
        result["package_dir"] = path if path.is_absolute() else base_dir / path
    host_value = raw.get("previewHost") if "previewHost" in raw else raw.get("host")
    if host_value is not None:
        if not isinstance(host_value, str) or not host_value.strip():
            raise ValueError("配置文件中的 previewHost 必须是非空字符串。")
        result["host"] = host_value
    port_value = raw.get("previewPort") if "previewPort" in raw else raw.get("port")
    if port_value is not None:
        if isinstance(port_value, bool) or not isinstance(port_value, int):
            raise ValueError("配置文件中的 previewPort 必须是整数。")
        result["port"] = port_value
    return result


def resolve_cli_options(args):
    config = {}
    package_dir = args.package_dir
    if args.config is not None:
        config = load_config(args.config)
    elif package_dir is not None:
        candidate = Path(package_dir)
        if candidate.suffix.lower() == ".json" and not candidate.is_dir():
            config = load_config(candidate)
            package_dir = None
    else:
        config = load_config(DEFAULT_CONFIG_PATH)

    resolved_package = package_dir if package_dir is not None else config.get("package_dir")
    if resolved_package is None:
        raise ValueError("未指定 UE Wasm 发布包目录：请在 JSON 中设置 packageDir，或通过命令行传入路径。")
    resolved_host = args.host if args.host is not None else config.get("host", "127.0.0.1")
    resolved_port = args.port if args.port is not None else config.get("port", 8088)
    if not 0 < resolved_port < 65536:
        raise ValueError("端口必须在 1 到 65535 之间。")
    return Path(resolved_package), resolved_host, resolved_port


def main(argv=None):
    parser = argparse.ArgumentParser(description="本地预览 UE Wasm 包（支持隔离响应头和 Range 读取）。")
    parser.add_argument("package_dir", nargs="?", default=None, type=Path, help="UE Wasm 输出目录或 JSON 配置文件路径；省略时默认读取 PackWasm/wasm-config.json")
    parser.add_argument("--config", type=Path, default=None, help="JSON 配置文件路径，默认 PackWasm/wasm-config.json")
    parser.add_argument("--host", default=None, help="监听地址，默认仅本机 (127.0.0.1)")
    parser.add_argument("--port", type=int, default=None, help="监听端口，默认 8088")
    args = parser.parse_args(argv)
    try:
        package_dir, host, port = resolve_cli_options(args)
        with create_server(package_dir, host, port) as server:
            display_host = "127.0.0.1" if host == "0.0.0.0" else host
            if ":" in display_host:
                display_host = f"[{display_host}]"
            print(f"UE Wasm 目录：{package_dir.resolve()}", flush=True)
            print(f"打开地址：http://{display_host}:{server.server_port}/", flush=True)
            print("按 Ctrl+C 停止预览。", flush=True)
            server.serve_forever()
    except KeyboardInterrupt:
        return 0
    except (OSError, ValueError) as error:
        print(f"预览启动失败：{error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
