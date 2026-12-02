import importlib.util
import io
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest
from contextlib import redirect_stdout


SPEC = importlib.util.spec_from_file_location("install_wasm_demo", Path(__file__).resolve().parents[1] / "PackWasm" / "install-wasm-demo.py")
INSTALLER = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(INSTALLER)


class WasmInstallTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(prefix="das-wasm-install-test-")
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)
        self.package = self.root / "UE"
        self.package.mkdir()
        self.assets = self.root / "assets"
        self.assets.mkdir()
        (self.assets / "das-api-demo.js").write_bytes(b"export function mountDasDemo() {}")
        (self.assets / "das-api-demo.css").write_bytes(b".das-wasm-demo {}")
        self.integration = self.root / "integration"
        self.integration.mkdir()
        for name in ("das-demo-bootstrap.js", "das-demo-host.css", "das-demo-input.js"):
            (self.integration / name).write_bytes(name.encode())
        previous = INSTALLER.INTEGRATION_ROOT
        INSTALLER.INTEGRATION_ROOT = self.integration
        self.addCleanup(setattr, INSTALLER, "INTEGRATION_ROOT", previous)
        self.original = b'\xef\xbb\xbf<!doctype html>\r\n<body><canvas id="canvas"></canvas>\r\n</body>\r\n'
        (self.package / "index.html").write_bytes(self.original)
        self.output = io.StringIO()
        self.redirect = redirect_stdout(self.output)
        self.redirect.__enter__()
        self.addCleanup(self.redirect.__exit__, None, None, None)

    def install(self, **options):
        INSTALLER.install(self.package, self.assets, **options)

    def snapshot(self):
        return {path.relative_to(self.package).as_posix(): path.read_bytes() for path in self.package.rglob("*") if path.is_file()}

    def test_roundtrip_preserves_bom_crlf_and_compressed_originals(self):
        (self.package / "index.html.br").write_bytes(b"original-brotli")
        (self.package / "index.html.gz").write_bytes(b"original-gzip")
        self.install()
        html = (self.package / "index.html").read_bytes()
        self.assertTrue(html.startswith(b"\xef\xbb\xbf"))
        self.assertEqual(html.count(INSTALLER.BEGIN), 1)
        self.assertNotIn(b"\n", html.replace(b"\r\n", b""))
        self.assertFalse((self.package / "index.html.br").exists())
        self.install()
        self.assertEqual((self.package / "index.html").read_bytes(), html)
        INSTALLER.uninstall(self.package)
        self.assertEqual((self.package / "index.html").read_bytes(), self.original)
        self.assertEqual((self.package / "index.html.br").read_bytes(), b"original-brotli")
        self.assertEqual((self.package / "index.html.gz").read_bytes(), b"original-gzip")
        self.assertFalse((self.package / "das-demo").exists())
        self.assertFalse((self.package / ".das-demo-backup").exists())
        INSTALLER.uninstall(self.package)

    def test_uninstall_preserves_other_html_edits_without_old_compression(self):
        (self.package / "index.html.br").write_bytes(b"old")
        self.install()
        page = self.package / "index.html"
        page.write_bytes(page.read_bytes().replace(b"<body>", b'<body data-edited="yes">'))
        INSTALLER.uninstall(self.package)
        self.assertEqual(page.read_bytes(), self.original.replace(b"<body>", b'<body data-edited="yes">'))
        self.assertFalse((self.package / "index.html.br").exists())

    def test_check_is_readonly_and_detects_missing_assets(self):
        self.install()
        before = self.snapshot()
        self.install(check=True)
        self.assertEqual(self.snapshot(), before)
        (self.package / "das-demo" / "das-api-demo.js").unlink()
        before = self.snapshot()
        with self.assertRaisesRegex(INSTALLER.InstallError, "缺失"):
            self.install(check=True)
        self.assertEqual(self.snapshot(), before)

    def test_input_script_precedes_actual_scripts_and_ignores_comments(self):
        original = b'\xef\xbb\xbf<head><!-- <script src="comment.js"></script> --><script src="ue.js"></script></head><body></body>'
        (self.package / "index.html").write_bytes(original)
        self.install()
        installed = (self.package / "index.html").read_bytes()
        self.assertLess(installed.index(b"comment.js"), installed.index(INSTALLER.BEGIN))
        self.assertLess(installed.index(b"das-demo-input.js"), installed.index(b"ue.js"))
        self.assertLess(installed.index(b"das-demo-input.js"), installed.index(b"das-demo-bootstrap.js"))
        self.install(check=True)
        INSTALLER.uninstall(self.package)
        self.assertEqual((self.package / "index.html").read_bytes(), original)

    def test_check_does_not_require_original_build_assets(self):
        self.install()
        before = self.snapshot()
        INSTALLER.install(self.package, self.root / "does-not-exist", check=True)
        self.assertEqual(self.snapshot(), before)

    def test_check_refuses_a_compressed_homepage_reintroduced_by_other_tools(self):
        self.install()
        (self.package / "index.html.br").write_bytes(b"stale-entry")
        before = self.snapshot()
        with self.assertRaisesRegex(INSTALLER.InstallError, "压缩首页"):
            self.install(check=True)
        self.assertEqual(self.snapshot(), before)

    def test_unknown_directory_is_never_overwritten(self):
        (self.package / "das-demo").mkdir()
        (self.package / "das-demo" / "personal.txt").write_bytes(b"keep")
        before = self.snapshot()
        with self.assertRaisesRegex(INSTALLER.InstallError, "拒绝覆盖"):
            self.install()
        self.assertEqual(self.snapshot(), before)

    def test_uninstall_preserves_unknown_files_and_ue_files(self):
        self.install()
        keep = self.package / "das-demo" / "personal.txt"
        keep.write_bytes(b"keep")
        ue = self.package / "game.wasm"
        ue.write_bytes(b"unchanged")
        INSTALLER.uninstall(self.package)
        self.assertEqual(keep.read_bytes(), b"keep")
        self.assertEqual(ue.read_bytes(), b"unchanged")

    def test_refuses_modified_owned_assets_before_changing_anything(self):
        self.install()
        (self.package / "das-demo" / "das-api-demo.js").write_bytes(b"user changes")
        before = self.snapshot()
        with self.assertRaisesRegex(INSTALLER.InstallError, "被修改"):
            self.install()
        with self.assertRaisesRegex(INSTALLER.InstallError, "被修改"):
            INSTALLER.uninstall(self.package)
        self.assertEqual(self.snapshot(), before)

    def test_invalid_assets_and_bad_markers_leave_package_untouched(self):
        (self.assets / "das-api-demo.css").unlink()
        before = self.snapshot()
        with self.assertRaisesRegex(INSTALLER.InstallError, "缺少"):
            self.install()
        self.assertEqual(self.snapshot(), before)
        (self.package / "index.html").write_bytes(self.original + INSTALLER.BEGIN)
        before = self.snapshot()
        with self.assertRaisesRegex(INSTALLER.InstallError, "标记"):
            self.install()
        self.assertEqual(self.snapshot(), before)

    def test_entry_path_escape_and_tampered_manifest_are_rejected(self):
        with self.assertRaises(INSTALLER.InstallError):
            self.install(entry="../outside.html")
        self.install()
        path = self.package / ".das-demo-backup" / "manifest.json"
        manifest = json.loads(path.read_bytes())
        manifest["managed"]["../../game.wasm"] = "a" * 64
        path.write_text(json.dumps(manifest), encoding="utf-8")
        before = self.snapshot()
        with self.assertRaises(INSTALLER.InstallError):
            INSTALLER.uninstall(self.package)
        self.assertEqual(self.snapshot(), before)

    def test_backup_hash_mismatch_is_rejected_before_mutation(self):
        self.install()
        (self.package / ".das-demo-backup" / "original-0.bin").write_bytes(b"wrong")
        before = self.snapshot()
        with self.assertRaisesRegex(INSTALLER.InstallError, "校验失败"):
            INSTALLER.uninstall(self.package)
        self.assertEqual(self.snapshot(), before)

    def test_adapter_and_nested_assets_are_managed_and_removed_when_unused(self):
        (self.assets / "images").mkdir()
        (self.assets / "images" / "icon.svg").write_bytes(b"svg")
        adapter = self.root / "custom.js"
        adapter.write_bytes(b"export function createTransport() {}")
        self.install(adapter=adapter, canvas_selector="#ue-canvas")
        config = json.loads((self.package / "das-demo" / "config.json").read_bytes())
        self.assertEqual(config, {"canvasSelector": "#ue-canvas", "adapter": "./adapter.js"})
        self.assertEqual((self.package / "das-demo" / "adapter.js").read_bytes(), adapter.read_bytes())
        (self.assets / "images" / "icon.svg").unlink()
        self.install()
        self.assertFalse((self.package / "das-demo" / "adapter.js").exists())
        self.assertFalse((self.package / "das-demo" / "images").exists())

    def test_nested_entry_uses_correct_relative_bootstrap_url(self):
        (self.package / "pages").mkdir()
        entry = self.package / "pages" / "start.html"
        original = b"<body></body>\n"
        entry.write_bytes(original)
        self.install(entry="pages/start.html")
        self.assertIn(b'src="../das-demo/das-demo-bootstrap.js"', entry.read_bytes())
        INSTALLER.uninstall(self.package, "pages/start.html")
        self.assertEqual(entry.read_bytes(), original)

    def test_symlink_target_is_rejected(self):
        external = self.root / "outside"
        external.mkdir()
        try:
            (self.package / "das-demo").symlink_to(external, target_is_directory=True)
        except OSError:
            self.skipTest("当前 Windows 用户不能创建符号链接")
        with self.assertRaisesRegex(INSTALLER.InstallError, "链接"):
            self.install()
        self.assertEqual(list(external.iterdir()), [])

    @unittest.skipUnless(os.name == "nt", "Windows 联接目录保护")
    def test_windows_junction_target_is_rejected(self):
        external = self.root / "outside-junction"
        external.mkdir()
        result = subprocess.run(["cmd.exe", "/d", "/c", "mklink", "/J", str(self.package / "das-demo"), str(external)], capture_output=True)
        self.assertEqual(result.returncode, 0, result.stderr)
        with self.assertRaisesRegex(INSTALLER.InstallError, "链接"):
            self.install()
        self.assertEqual(list(external.iterdir()), [])

    def test_cli_reads_json_config_by_flag_positional_and_default(self):
        config_dir = self.root / "cfg"
        config_dir.mkdir()
        adapter = config_dir / "custom-adapter.js"
        adapter.write_bytes(b"export function installDasWasmAdapter() {}")
        config_path = config_dir / "wasm-config.json"
        config_path.write_text(json.dumps({
            "packageDir": "../UE",
            "assets": "../assets",
            "entry": "index.html",
            "canvasSelector": "#ue-canvas",
            "adapter": "./custom-adapter.js",
        }), encoding="utf-8")

        self.assertEqual(INSTALLER.main(["--config", str(config_path)]), 0)
        config = json.loads((self.package / "das-demo" / "config.json").read_bytes())
        self.assertEqual(config, {"canvasSelector": "#ue-canvas", "adapter": "./adapter.js"})

        self.assertEqual(INSTALLER.main([str(config_path), "--check"]), 0)

        previous_default = INSTALLER.DEFAULT_CONFIG_PATH
        INSTALLER.DEFAULT_CONFIG_PATH = config_path
        self.addCleanup(setattr, INSTALLER, "DEFAULT_CONFIG_PATH", previous_default)
        self.assertEqual(INSTALLER.main(["--check"]), 0)
        self.assertEqual(INSTALLER.main(["--canvas-selector", "#override-canvas"]), 0)
        overridden = json.loads((self.package / "das-demo" / "config.json").read_bytes())
        self.assertEqual(overridden["canvasSelector"], "#override-canvas")
        self.assertEqual(INSTALLER.main(["--uninstall"]), 0)
        self.assertFalse((self.package / "das-demo").exists())

    def test_cli_rejects_invalid_json_config(self):
        bad_config = self.root / "bad.json"
        bad_config.write_text("{}", encoding="utf-8")
        with self.assertRaisesRegex(INSTALLER.InstallError, "packageDir"):
            INSTALLER.resolve_cli_options(type("Args", (), {
                "package_dir": None,
                "config": bad_config,
                "assets": None,
                "entry": None,
                "canvas_selector": None,
                "adapter": None,
            })())


if __name__ == "__main__":
    unittest.main()
