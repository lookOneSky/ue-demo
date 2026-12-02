"""将独立 Web 工作台装配进 UE Wasm 包，不修改游戏加载器。"""

import argparse
import hashlib
from html.parser import HTMLParser
import json
import os
from pathlib import Path, PurePosixPath
import re
import stat
import sys
import tempfile


SCRIPT_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = SCRIPT_DIR.parent
DEFAULT_CONFIG_PATH = SCRIPT_DIR / "wasm-config.json"
INTEGRATION_ROOT = PROJECT_ROOT / "integration" / "wasm"
BEGIN = b"<!-- DAS-WASM-DEMO:BEGIN -->"
END = b"<!-- DAS-WASM-DEMO:END -->"
ASSET_DIR = "das-demo"
BACKUP_DIR = ".das-demo-backup"


class InstallError(Exception):
    pass


def digest(data):
    return hashlib.sha256(data).hexdigest()


def is_link(path):
    if path.is_symlink():
        return True
    try:
        return bool(getattr(path.lstat(), "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT)
    except FileNotFoundError:
        return False


def relative_name(name):
    if not isinstance(name, str) or "\\" in name or ":" in name:
        raise InstallError("文件清单包含非法相对路径。")
    path = PurePosixPath(name)
    if not name or path.is_absolute() or any(part in ("", ".", "..") for part in name.split("/")):
        raise InstallError("路径必须位于目标包内，不能包含 .. 或绝对路径。")
    return path


def checked_path(root, name):
    relative = relative_name(name)
    path = root.joinpath(*relative.parts)
    current = root
    for part in relative.parts:
        current = current / part
        if is_link(current):
            raise InstallError(f"拒绝操作链接或联接目录：{current}")
        if current.exists() and current != path and not current.is_dir():
            raise InstallError(f"目标路径的父级不是目录：{current}")
    if not path.resolve().is_relative_to(root):
        raise InstallError(f"目标路径越出 UE 包：{path}")
    return path


def package_root(package):
    package = Path(package).absolute()
    if is_link(package):
        raise InstallError("UE 包根目录不能是链接或联接目录。")
    package = package.resolve()
    if not package.is_dir():
        raise InstallError(f"UE 包目录不存在：{package}")
    return package


def read_file(path):
    if not path.is_file():
        raise InstallError(f"所需文件不存在：{path}")
    return path.read_bytes()


def atomic_write(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = None
    try:
        with tempfile.NamedTemporaryFile(dir=path.parent, prefix=".das-demo-", delete=False) as stream:
            temporary = Path(stream.name)
            stream.write(data)
        os.replace(temporary, path)
    finally:
        if temporary is not None and temporary.exists():
            temporary.unlink()


def json_bytes(value):
    return (json.dumps(value, ensure_ascii=False, indent=2) + "\n").encode("utf-8")


def remove_injection(data, newline):
    begins = data.count(BEGIN)
    ends = data.count(END)
    if begins == ends == 0:
        return data, False
    if begins != 1 or ends != 1:
        raise InstallError("HTML 中的接入标记不完整或重复，请先修复。")
    start = data.index(BEGIN)
    finish = data.index(END)
    if finish < start:
        raise InstallError("HTML 中的接入标记顺序错误。")
    finish += len(END)
    if data[finish:finish + len(newline)] == newline:
        finish += len(newline)
    return data[:start] + data[finish:], True


class FirstScriptParser(HTMLParser):
    def __init__(self, source):
        super().__init__(convert_charrefs=False)
        self.source = source
        self.script_offset = None

    def handle_starttag(self, tag, attrs):
        if tag == "script" and self.script_offset is None:
            line, column = self.getpos()
            lines = self.source.split("\n")
            position = sum(len(part) + 1 for part in lines[:line - 1]) + column
            self.script_offset = len(self.source[:position].encode("utf-8"))


def injection_offset(data, fallback):
    parser = FirstScriptParser(data.decode("utf-8"))
    parser.feed(parser.source)
    return parser.script_offset if parser.script_offset is not None else fallback


def load_manifest(root, entry):
    backup = checked_path(root, BACKUP_DIR)
    manifest_path = checked_path(root, f"{BACKUP_DIR}/manifest.json")
    if not manifest_path.exists():
        if backup.exists() and (not backup.is_dir() or any(backup.iterdir())):
            raise InstallError("备份目录已存在且不属于本工具，拒绝覆盖。")
        if checked_path(root, ASSET_DIR).exists():
            raise InstallError("das-demo 已存在且没有有效管理清单，拒绝覆盖。")
        return None
    try:
        manifest = json.loads(read_file(manifest_path))
        if manifest["version"] != 1 or manifest["entry"] != entry:
            raise ValueError("入口或清单版本不匹配")
        if manifest["newline"] not in ("\n", "\r\n"):
            raise ValueError("换行记录错误")
        originals = manifest["originals"]
        allowed = {entry, entry + ".br", entry + ".gz"}
        if not isinstance(originals, dict) or entry not in originals or not set(originals).issubset(allowed):
            raise ValueError("原始文件清单错误")
        for name, record in originals.items():
            checked_path(root, name)
            backup_name = record["backup"]
            if not re.fullmatch(r"original-[0-2]\.bin", backup_name):
                raise ValueError("备份文件名错误")
            original = read_file(checked_path(root, f"{BACKUP_DIR}/{backup_name}"))
            if digest(original) != record["sha256"]:
                raise ValueError("原始文件备份校验失败")
        if len({record["backup"] for record in originals.values()}) != len(originals):
            raise ValueError("备份文件名重复")
        if not isinstance(manifest["managed"], dict):
            raise ValueError("资产清单错误")
        for name, checksum in manifest["managed"].items():
            relative_name(name)
            checked_path(root, f"{ASSET_DIR}/{name}")
            if not isinstance(checksum, str) or not re.fullmatch(r"[a-f0-9]{64}", checksum):
                raise ValueError("资产校验值错误")
        return manifest
    except (ValueError, KeyError, TypeError, AttributeError) as error:
        raise InstallError(f"接入管理清单或备份无效：{error}") from error


def collect_assets(assets, adapter):
    assets = Path(assets).resolve()
    if not assets.is_dir():
        raise InstallError(f"Web 资产目录不存在，请先生成 dist-wasm：{assets}")
    files = {}
    for directory, directories, names in os.walk(assets, followlinks=False):
        for name in directories + names:
            source = Path(directory) / name
            if is_link(source):
                raise InstallError(f"Web 资产中不能包含链接或联接：{source}")
        for name in names:
            source = Path(directory) / name
            relative = source.relative_to(assets).as_posix()
            relative_name(relative)
            files[relative] = read_file(source)
    for required in ("das-api-demo.js", "das-api-demo.css"):
        if required not in files:
            raise InstallError(f"Web 资产缺少 {required}，请检查 --assets。")
    reserved = {"das-demo-bootstrap.js", "das-demo-host.css", "das-demo-input.js", "config.json", "adapter.js"}
    if reserved.intersection(files):
        raise InstallError("Web 资产包含安装器保留文件名。")
    for name in ("das-demo-bootstrap.js", "das-demo-host.css", "das-demo-input.js"):
        files[name] = read_file(INTEGRATION_ROOT / name)
    if adapter is not None:
        files["adapter.js"] = read_file(Path(adapter).resolve())
    return files


def validate_managed(root, manifest, desired=None, require_all=False):
    previous = manifest["managed"] if manifest else {}
    for name, checksum in previous.items():
        target = checked_path(root, f"{ASSET_DIR}/{name}")
        if not target.exists():
            if require_all:
                raise InstallError(f"已安装的资产缺失：{target}")
            continue
        if not target.is_file() or digest(target.read_bytes()) != checksum:
            raise InstallError(f"已安装资产被修改，拒绝覆盖或删除：{target}")
    for name in desired or {}:
        target = checked_path(root, f"{ASSET_DIR}/{name}")
        if target.exists() and (name not in previous or not target.is_file()):
            raise InstallError(f"目标资产与非受管理文件冲突：{target}")
    # 防止文件/目录互换导致写入到其它受管理资产下面。
    names = set(desired or {})
    for name in names:
        if any(parent.as_posix() in names for parent in PurePosixPath(name).parents if str(parent) != "."):
            raise InstallError("Web 资产文件路径互相冲突。")


def prune_empty_parents(root, paths):
    directories = set()
    for path in paths:
        parent = path.parent
        while parent != root and parent.is_relative_to(root):
            directories.add(parent)
            parent = parent.parent
    for directory in sorted(directories, key=lambda value: len(value.parts), reverse=True):
        if directory.is_dir() and not any(directory.iterdir()):
            directory.rmdir()


def install(package, assets=None, entry="index.html", canvas_selector="#canvas", adapter=None, check=False):
    root = package_root(package)
    relative_name(entry)
    if PurePosixPath(entry).parts[0] in (ASSET_DIR, BACKUP_DIR):
        raise InstallError("HTML 入口不能位于接入资产或备份目录。")
    entry_path = checked_path(root, entry)
    data = read_file(entry_path)
    try:
        data.decode("utf-8-sig")
    except UnicodeDecodeError as error:
        raise InstallError("HTML 入口须为 UTF-8 编码；安装器不会转换原文件编码。") from error
    manifest = load_manifest(root, entry)
    newline = manifest["newline"].encode() if manifest else (b"\r\n" if b"\r\n" in data else b"\n")
    clean, injected = remove_injection(data, newline)
    if injected and manifest is None:
        raise InstallError("检测到接入标记但没有原始备份，拒绝接管。")
    closing = re.search(br"</body\s*>", clean, re.IGNORECASE)
    if closing is None:
        raise InstallError("HTML 入口缺少 </body>，无法安全注入。")
    if not isinstance(canvas_selector, str) or not canvas_selector.strip():
        raise InstallError("canvas 选择器不能为空。")
    compressed = [checked_path(root, entry + suffix) for suffix in (".br", ".gz")]
    for path in compressed:
        if path.exists() and not path.is_file():
            raise InstallError(f"压缩首页不是普通文件：{path}")
    asset_url = os.path.relpath(root / ASSET_DIR, entry_path.parent).replace("\\", "/")
    if not asset_url.startswith("."):
        asset_url = "./" + asset_url
    input_script = f'<script src="{asset_url}/das-demo-input.js"></script>'.encode()
    module_script = f'<script type="module" src="{asset_url}/das-demo-bootstrap.js"></script>'.encode()
    block = BEGIN + newline + input_script + newline + module_script + newline + END + newline
    offset = injection_offset(clean, closing.start())
    output = clean[:offset] + block + clean[offset:]
    if check:
        if manifest is None or not injected:
            raise InstallError("该 UE 包尚未完成接入。")
        validate_managed(root, manifest, require_all=True)
        required = {"das-api-demo.js", "das-api-demo.css", "das-demo-bootstrap.js", "das-demo-host.css", "das-demo-input.js", "config.json"}
        if not required.issubset(manifest["managed"]):
            raise InstallError("已安装的接入文件清单不完整，请重新安装。")
        if data != output:
            raise InstallError("HTML 中的工作台入口与标准接入内容不符。")
        if any(path.exists() for path in compressed):
            raise InstallError("存在压缩首页，静态服务器可能返回旧入口；请重新执行安装。")
        print(f"接入校验通过：{root}")
        return
    files = collect_assets(assets or PROJECT_ROOT / "dist-wasm", adapter)
    files["config.json"] = json_bytes({"canvasSelector": canvas_selector, "adapter": "./adapter.js" if adapter else None})
    validate_managed(root, manifest, files)
    if manifest is None:
        originals = {entry: data}
        originals.update({path.relative_to(root).as_posix(): path.read_bytes() for path in compressed if path.exists()})
        manifest = {"version": 1, "entry": entry, "newline": newline.decode(), "originals": {}, "managed": {}}
        # 以上所有检查完成后才开始创建备份和资产。
        for index, (name, original) in enumerate(originals.items()):
            backup_name = f"original-{index}.bin"
            manifest["originals"][name] = {"backup": backup_name, "sha256": digest(original)}
            atomic_write(checked_path(root, f"{BACKUP_DIR}/{backup_name}"), original)
    removed = []
    for name in set(manifest["managed"]) - set(files):
        target = checked_path(root, f"{ASSET_DIR}/{name}")
        if target.exists():
            target.unlink()
            removed.append(target)
    prune_empty_parents(root / ASSET_DIR, removed)
    for name, content in files.items():
        atomic_write(checked_path(root, f"{ASSET_DIR}/{name}"), content)
    manifest["managed"] = {name: digest(content) for name, content in files.items()}
    atomic_write(checked_path(root, f"{BACKUP_DIR}/manifest.json"), json_bytes(manifest))
    atomic_write(entry_path, output)
    for path in compressed:
        if path.exists():
            path.unlink()
    print(f"已接入 UE Wasm 包：{root}")
    print('启动预览：PackWasm\\预览UE-Wasm.bat  或  python PackWasm/serve-wasm.py "' + str(root) + '"')
    print("浏览器打开预览地址；--check 校验，--uninstall 卸载。")


def uninstall(package, entry="index.html"):
    root = package_root(package)
    relative_name(entry)
    if not checked_path(root, f"{BACKUP_DIR}/manifest.json").exists():
        print("该 UE 包没有本工具管理的接入，无需卸载。")
        return
    manifest = load_manifest(root, entry)
    if manifest is None:
        print("该 UE 包没有本工具管理的接入，无需卸载。")
        return
    entry_path = checked_path(root, entry)
    data = read_file(entry_path)
    clean, _ = remove_injection(data, manifest["newline"].encode())
    validate_managed(root, manifest)
    originals = manifest["originals"]
    original_entry = read_file(checked_path(root, f'{BACKUP_DIR}/{originals[entry]["backup"]}'))
    unchanged = clean == original_entry
    compressed = {name: checked_path(root, name) for name in (entry + ".br", entry + ".gz")}
    for path in compressed.values():
        if path.exists() and not path.is_file():
            raise InstallError(f"压缩首页不是普通文件：{path}")
    restored = {}
    if unchanged:
        for name, record in originals.items():
            if name != entry:
                restored[name] = read_file(checked_path(root, f'{BACKUP_DIR}/{record["backup"]}'))
    # 写入前已验证全部路径、资产与备份；只删除清单中的自有文件。
    atomic_write(entry_path, clean)
    removed = []
    for name in manifest["managed"]:
        target = checked_path(root, f"{ASSET_DIR}/{name}")
        if target.exists():
            target.unlink()
            removed.append(target)
    prune_empty_parents(root, removed)
    for path in compressed.values():
        if path.exists():
            path.unlink()
    for name, content in restored.items():
        atomic_write(checked_path(root, name), content)
    backup_files = [checked_path(root, f'{BACKUP_DIR}/{record["backup"]}') for record in originals.values()]
    backup_files.append(checked_path(root, f"{BACKUP_DIR}/manifest.json"))
    for path in backup_files:
        path.unlink()
    prune_empty_parents(root, backup_files)
    print(f"已卸载 Web 接入：{root}")
    if not unchanged:
        print("已保留首页的其它修改；未恢复旧压缩首页。")


def resolve_config_path(base_dir, raw_value, field_name):
    if not isinstance(raw_value, str) or not raw_value.strip():
        raise InstallError(f"配置文件中的 {field_name} 必须是非空路径字符串。")
    path = Path(raw_value)
    return path if path.is_absolute() else base_dir / path


def load_config(config_path):
    config_file = Path(config_path)
    if not config_file.is_file():
        raise InstallError(f"配置文件不存在：{config_file}")
    try:
        raw = json.loads(config_file.read_text(encoding="utf-8-sig"))
    except (OSError, UnicodeDecodeError, ValueError) as error:
        raise InstallError(f"配置文件解析失败（{config_file}）：{error}") from error
    if not isinstance(raw, dict):
        raise InstallError(f"配置文件根节点必须是 JSON 对象：{config_file}")
    base_dir = config_file.resolve().parent
    result = {}
    package_value = raw.get("packageDir") if "packageDir" in raw else raw.get("package_dir")
    if package_value is not None:
        result["package_dir"] = resolve_config_path(base_dir, package_value, "packageDir")
    if "assets" in raw and raw["assets"] is not None:
        result["assets"] = resolve_config_path(base_dir, raw["assets"], "assets")
    if "entry" in raw and raw["entry"] is not None:
        if not isinstance(raw["entry"], str) or not raw["entry"].strip():
            raise InstallError("配置文件中的 entry 必须是非空字符串。")
        result["entry"] = raw["entry"]
    canvas_value = raw.get("canvasSelector") if "canvasSelector" in raw else raw.get("canvas_selector")
    if canvas_value is not None:
        if not isinstance(canvas_value, str) or not canvas_value.strip():
            raise InstallError("配置文件中的 canvasSelector 必须是非空字符串。")
        result["canvas_selector"] = canvas_value
    if "adapter" in raw and raw["adapter"] is not None:
        result["adapter"] = resolve_config_path(base_dir, raw["adapter"], "adapter")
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
        raise InstallError("未指定 UE Wasm 发布包目录：请在 JSON 中设置 packageDir，或通过命令行传入路径。")
    resolved_assets = args.assets if args.assets is not None else config.get("assets", PROJECT_ROOT / "dist-wasm")
    resolved_entry = args.entry if args.entry is not None else config.get("entry", "index.html")
    resolved_canvas = args.canvas_selector if args.canvas_selector is not None else config.get("canvas_selector", "#canvas")
    resolved_adapter = args.adapter if args.adapter is not None else config.get("adapter")
    return resolved_package, resolved_assets, resolved_entry, resolved_canvas, resolved_adapter


def main(argv=None):
    parser = argparse.ArgumentParser(description="将独立 Web 工作台接入 UE Wasm 发布包。")
    parser.add_argument("package_dir", nargs="?", default=None, help="UE Wasm 发布包根目录，或 JSON 配置文件路径；省略时默认读取 PackWasm/wasm-config.json")
    parser.add_argument("--config", type=Path, default=None, help="JSON 配置文件路径，默认 PackWasm/wasm-config.json")
    parser.add_argument("--assets", type=Path, default=None, help="Web 资产目录，默认 dist-wasm")
    parser.add_argument("--entry", default=None, help="相对于包根目录的 HTML 入口，默认 index.html")
    parser.add_argument("--canvas-selector", default=None, help="原 UE canvas 的 CSS 选择器，默认 #canvas")
    parser.add_argument("--adapter", type=Path, default=None, help="可选的自定义 JS 通讯适配模块")
    action = parser.add_mutually_exclusive_group()
    action.add_argument("--uninstall", action="store_true", help="卸载工具管理的接入并恢复首页")
    action.add_argument("--check", action="store_true", help="只读检查已安装接入、资产、备份")
    args = parser.parse_args(argv)
    try:
        package_dir, assets, entry, canvas_selector, adapter = resolve_cli_options(args)
        if args.uninstall:
            uninstall(package_dir, entry)
        else:
            install(package_dir, assets, entry, canvas_selector, adapter, args.check)
        return 0
    except (InstallError, OSError) as error:
        print(f"接入失败：{error}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
