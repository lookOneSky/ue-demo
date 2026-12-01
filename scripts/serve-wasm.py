"""Preview a staged UE Wasm package with isolation headers and byte ranges."""

import argparse
import functools
import os
import re
import sys
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlsplit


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


def main():
    parser = argparse.ArgumentParser(description="本地预览 UE Wasm 包（支持隔离响应头和 Range 读取）。")
    parser.add_argument("package_dir", type=Path, help="UE Wasm 输出目录，包含 index.html")
    parser.add_argument("--host", default="127.0.0.1", help="监听地址，默认仅本机")
    parser.add_argument("--port", type=int, default=8088, help="监听端口，默认 8088")
    args = parser.parse_args()
    if not 0 < args.port < 65536:
        parser.error("端口必须在 1 到 65535 之间。")
    try:
        with create_server(args.package_dir, args.host, args.port) as server:
            display_host = "127.0.0.1" if args.host == "0.0.0.0" else args.host
            if ":" in display_host:
                display_host = f"[{display_host}]"
            print(f"UE Wasm 目录：{args.package_dir.resolve()}", flush=True)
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
