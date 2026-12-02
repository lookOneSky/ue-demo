import functools
import http.client
import importlib.util
import tempfile
import threading
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path


SPEC = importlib.util.spec_from_file_location(
    "serve_wasm", Path(__file__).resolve().parents[1] / "PackWasm" / "serve-wasm.py"
)
MODULE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MODULE)


class QuietHandler(MODULE.WasmRequestHandler):
    def log_message(self, format, *args):
        pass


class WasmServerTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temporary = tempfile.TemporaryDirectory()
        cls.root = Path(cls.temporary.name) / "package"
        cls.root.mkdir()
        (cls.root / "index.html").write_text("<title>Wasm</title>", encoding="utf-8")
        cls.data = b"0123456789abcdefghijklmnopqrstuvwxyz"
        (cls.root / "game.ucas").write_bytes(cls.data)
        (cls.root / "game.wasm").write_bytes(b"\0asm")
        (cls.root / "game.js").write_text("export {}", encoding="utf-8")
        (cls.root / "empty.bin").write_bytes(b"")
        (cls.root / "unlisted").mkdir()
        (cls.root.parent / "outside.txt").write_text("secret", encoding="utf-8")
        handler = functools.partial(QuietHandler, directory=str(cls.root))
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.thread.join()
        cls.temporary.cleanup()

    def request(self, path, method="GET", headers=None):
        connection = http.client.HTTPConnection("127.0.0.1", self.server.server_port)
        try:
            connection.request(method, path, headers=headers or {})
            response = connection.getresponse()
            return response.status, dict(response.getheaders()), response.read()
        finally:
            connection.close()

    def test_full_file_and_isolation_headers(self):
        status, headers, body = self.request("/game.ucas")
        self.assertEqual((status, body), (200, self.data))
        self.assertEqual(headers["Content-Length"], str(len(self.data)))
        self.assertEqual(headers["Content-Type"], "application/octet-stream")
        self.assertEqual(headers["Cross-Origin-Opener-Policy"], "same-origin")
        self.assertEqual(headers["Cross-Origin-Embedder-Policy"], "require-corp")
        self.assertEqual(headers["Cross-Origin-Resource-Policy"], "same-origin")
        self.assertEqual(headers["Cache-Control"], "no-cache")
        self.assertEqual(headers["Accept-Ranges"], "bytes")

    def test_head_keeps_file_headers_without_body(self):
        status, headers, body = self.request("/game.ucas", "HEAD")
        self.assertEqual((status, body), (200, b""))
        self.assertEqual(headers["Content-Length"], str(len(self.data)))
        status, headers, body = self.request("/game.ucas", "HEAD", {"Range": "bytes=3-8"})
        self.assertEqual((status, body), (206, b""))
        self.assertEqual(headers["Content-Range"], "bytes 3-8/36")
        self.assertEqual(headers["Content-Length"], "6")

    def test_bounded_open_and_suffix_ranges(self):
        for value, expected, span in [
            ("bytes=3-8", self.data[3:9], "3-8"),
            ("bytes=30-", self.data[30:], "30-35"),
            ("bytes=-4", self.data[-4:], "32-35"),
            ("bytes=30-999", self.data[30:], "30-35"),
            ("bytes=-999", self.data, "0-35"),
        ]:
            with self.subTest(value=value):
                status, headers, body = self.request("/game.ucas", headers={"Range": value})
                self.assertEqual((status, body), (206, expected))
                self.assertEqual(headers["Content-Length"], str(len(expected)))
                self.assertEqual(headers["Content-Range"], f"bytes {span}/36")

    def test_invalid_ranges_are_empty_416_responses(self):
        for value in ["bytes=36-", "bytes=9-2", "bytes=-0", "bytes=-", "bytes=1-2,4-5", "bytes=" + "9" * 5000 + "-", "bad"]:
            with self.subTest(value=value):
                status, headers, body = self.request("/game.ucas", headers={"Range": value})
                self.assertEqual((status, body), (416, b""))
                self.assertEqual(headers["Content-Range"], "bytes */36")
                self.assertEqual(headers["Content-Length"], "0")
                self.assertEqual(headers["Cross-Origin-Embedder-Policy"], "require-corp")

    def test_empty_files_and_mime_types(self):
        status, headers, body = self.request("/empty.bin")
        self.assertEqual((status, headers["Content-Length"], body), (200, "0", b""))
        self.assertEqual(self.request("/empty.bin", headers={"Range": "bytes=0-"})[0], 416)
        self.assertEqual(self.request("/game.wasm")[1]["Content-Type"], "application/wasm")
        self.assertEqual(self.request("/game.js")[1]["Content-Type"], "text/javascript")
        self.assertEqual(self.request("/")[0], 200)

    def test_no_directory_listing_or_path_traversal(self):
        self.assertEqual(self.request("/unlisted/")[0], 404)
        self.assertEqual(self.request("/%2e%2e/outside.txt")[0], 403)
        self.assertEqual(self.request("/..%5coutside.txt")[0], 403)
        self.assertEqual(self.request("/C:/outside.txt")[0], 403)
        status, headers, body = self.request("/missing")
        self.assertEqual(status, 404)
        self.assertEqual(headers["Cross-Origin-Opener-Policy"], "same-origin")
        self.assertNotIn(b"secret", body)

    def test_symlinks_cannot_escape_the_package(self):
        link = self.root / "outside-link.txt"
        try:
            link.symlink_to(self.root.parent / "outside.txt")
        except OSError:
            self.skipTest("当前系统没有创建符号链接的权限。")
        try:
            self.assertEqual(self.request("/outside-link.txt")[0], 403)
        finally:
            link.unlink()

    def test_config_resolution_for_preview(self):
        config_path = self.root.parent / "wasm-config.json"
        config_path.write_text(
            '{"packageDir": "./package", "previewHost": "127.0.0.1", "previewPort": 8099}',
            encoding="utf-8",
        )
        self.addCleanup(config_path.unlink, missing_ok=True)
        args = type("Args", (), {"package_dir": None, "config": config_path, "host": None, "port": None})()
        package_dir, host, port = MODULE.resolve_cli_options(args)
        self.assertEqual(package_dir.resolve(), self.root.resolve())
        self.assertEqual((host, port), ("127.0.0.1", 8099))

        positional_args = type("Args", (), {"package_dir": config_path, "config": None, "host": "0.0.0.0", "port": 9000})()
        package_dir, host, port = MODULE.resolve_cli_options(positional_args)
        self.assertEqual(package_dir.resolve(), self.root.resolve())
        self.assertEqual((host, port), ("0.0.0.0", 9000))


if __name__ == "__main__":
    unittest.main()
