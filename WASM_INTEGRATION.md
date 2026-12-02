# Web 工作台接入 UE Wasm

## 接入方式

采用同页装配：每个 UE 发布包保留自己的 `index.html`、加载器、游戏 JS、Wasm 和资源；Web 工作台独立放在包根目录的 `das-demo/`，复用原 canvas，由独立 `WasmViewer` 通过 `window.ue.dasPixelStreaming` 通讯。前端无需知道 UE 项目名、Wasm 文件名、引擎版本号或 Emscripten 启动方式。

本次目标包：

```text
I:\CodeAll\DasNanNing\Saved\PackagedBuilds\WasmDebug\20261126184717
```

这份包的游戏 JS 已包含 `DasWebAssembly_InstallTransport`、`DasWebAssembly_OnMessage` 和回包入口，满足现有工作台的通讯要求。本次复用工程内已生成的 `dist-wasm/` 资产，不重新构建 UE。原有 `Viewer.js` 和 `src/components/lib/` 无需修改。

## 用户直接接入

三种平台继续使用各自的 Viewer：像素流送用 `src/components/lib/Viewer.js`，UE 内嵌 WebView 用 `src/components/lib/EmbedViewer.js`，UE WebAssembly 用 `src/utils/WasmViewer.js`。各平台装配示例见 [按平台选择 Viewer](README.md#按平台选择-viewer)。原有两个 Viewer 和业务 SDK 保持原样。

Wasm 页面可直接初始化 Viewer 并调用原有 SDK，无需挂载示例工作台：

```js
import WasmViewer from './src/utils/WasmViewer.js'
import { Camera } from './src/components/lib/Scene/Camera.js'

const viewer = new WasmViewer()
window.viewer = viewer

async function onConnect() {
  window.viewer = viewer
  console.log(await Camera.getCameraFlyInfoLLH())
}

viewer.events.addEventListener('connect', onConnect)
if (viewer.ready) await onConnect()

// 离开当前页面或切换 Viewer 时调用。
// viewer.dispose()
```

当前 UE 包安装通道时会占用 `window.viewer`，调用方在每次连接时重新绑定自己选择的 Viewer。

`WasmViewer` 默认使用当前 `window`，也可用 `new WasmViewer({ host, interval: 100 })` 指定宿主和轮询间隔（毫秒）。它提供共同的 `sendMessage`、`addResponseEventListener`、`removeResponseEventListener` 接口，`ready` / `session` 反映当前通道，`events` 发布 `connect`、`disconnect`、`dispose`。用户负责赋值 `window.viewer`；Viewer 不改写插件对象，卸载仅清理自身订阅和定时器，UE 游戏及其他订阅继续运行。

工作台也显式创建对应 Viewer；日志、超时等辅助逻辑由调用方 `src/utils/viewerWorkbench.js` 处理。下文的安装器和 `mountDasDemo` 用于把示例工作台放入 UE 页面，用户自己的业务页面只需按上述方式装配 Viewer。

## 当前包安装与预览

在 `PackWasm/wasm-config.json` 中配置目标 UE Wasm 发布包路径（默认已填入示例路径）：

```json
{
  "packageDir": "I:/CodeAll/DasNanNing/Saved/PackagedBuilds/WasmDebug/20261126184717",
  "assets": "../dist-wasm",
  "entry": "index.html",
  "canvasSelector": "#canvas",
  "adapter": null,
  "previewHost": "127.0.0.1",
  "previewPort": 8088
}
```

在本 Web 工程根目录打开 PowerShell，准备 Python 3.12+，直接执行（默认读取 `PackWasm/wasm-config.json`）：

```powershell
.\PackWasm\接入UE-Wasm.bat
.\PackWasm\预览UE-Wasm.bat
```

也可以通过 `--config` 或直接传入自定义 `.json` 配置文件（仍兼容直接传目录路径）：

```powershell
.\PackWasm\接入UE-Wasm.bat --config "PackWasm\wasm-config.json"
.\PackWasm\接入UE-Wasm.bat "D:\Configs\my-wasm.json"
.\PackWasm\预览UE-Wasm.bat --config "D:\Configs\my-wasm.json"
```

打开 <http://127.0.0.1:8088/>。等待原游戏加载封面消失、工作台显示「UE Wasm 通讯已连接」。在「相机控制」把接口方法选为「读取相机信息」，点击「运行示例」，确认输出有 UE 业务回包。输入框可编辑，点击游戏视口后操作游戏。预览窗口按 Ctrl+C 停止。

`接入UE-Wasm.bat` 默认会先执行 `npm run build:wasm` 生成最新 `dist-wasm/` 资产，再安装到目标 UE 包（传 `--check`、`--uninstall` 或 `--help` 时自动跳过构建）。也可以直接调用 Python 安装器复用已有资产：

```powershell
.\PackWasm\接入UE-Wasm.bat
```

Web 更新与 UE 打包可以分别进行。`npm run build:wasm` 只输出 Web 工作台到 `dist-wasm/`；常规像素流送页面仍用原来的 `npm run dev` / `npm run build`。

## 安装器修改什么

```text
UE发布包/
  index.html                  原首页，仅增加带标记的脚本块
  .das-demo-backup/            原首页、原压缩首页及管理校验清单
  das-demo/
    das-api-demo.js            Web 工作台
    das-api-demo.css
    das-demo-input.js          在原游戏脚本前安装输入适配
    das-demo-bootstrap.js      等待 canvas，加载配置并挂载
    das-demo-host.css          工作台容器与宿主页面适配
    config.json               canvas 选择器、可选通讯适配模块
    adapter.js                指定 --adapter 时才存在
  wasm-loader.js              使用包内原文件
  wasm-manifest.json
  wasm-cache.json
  游戏JS、Wasm及资源
```

工具保留首页原编码标记和换行；首次备份原首页及已有 `.br` / `.gz`。由于首页已增加脚本，安装时会移除原压缩首页，避免服务器继续返回未接入版本。无需改游戏资源、缓存清单或加载器。

相同命令可重复执行，不会重复插入。已由工具管理的文件若被手工修改，工具会拒绝覆盖；更新配置应使用安装参数。已有且不属于工具管理的 `das-demo/` 不会被接管。

只读检查与卸载：

```powershell
.\PackWasm\接入UE-Wasm.bat --check
.\PackWasm\接入UE-Wasm.bat --uninstall
.\PackWasm\接入UE-Wasm.bat --config "D:\Configs\my-wasm.json" --check
```

卸载会移除自有脚本块及管理的 Web 文件，保留首页的其他编辑。首页其余内容与备份一致时，恢复原压缩首页；否则不恢复旧压缩版本。页面内临时卸载可执行 `window.dasDemo.unmount()`，恢复 canvas 的原位置及内联样式；刷新可重新挂载。

## 不同包的装配参数

| 差异 | 接入方式 |
| --- | --- |
| 项目名、目录名、Debug / Shipping、游戏 JS / Wasm 名称不同 | 指向新包目录，继续使用该包原加载器 |
| canvas ID 不同 | `--canvas-selector "#UE4html5canvas"` |
| HTML 入口不是根目录 index.html | `--entry "web/game.html"`，相对路径基于包根目录 |
| 工作台资产存放位置不同 | `--assets "D:\WebRelease\dist-wasm"` |
| 包已实现下述标准通讯协议 | 直接接入，不按 UE 版本号分支 |
| 包使用旧的自定义 JS 通讯协议 | 用 `--adapter "D:\Adapters\legacy.js"` 提供协议转换 |
| 包没有 Web → UE 命令入口或 UE → Web 回包能力 | UE 侧补齐桥接插件后重新发布；仅复制 Web 文件无法增加原生导出 |

例如：

```powershell
.\PackWasm\接入UE-Wasm.bat --config "D:\Configs\other-game.json" --canvas-selector "#UE4html5canvas" --adapter "D:\Adapters\legacy.js"
```

可选 adapter 是独立 ES module，导出 `installDasWasmAdapter(host)`；在挂载前调用，可返回清理函数。它应把该版本包的真实收发入口转换为 `host.ue.dasPixelStreaming`。安装器仅复制这一个适配模块；额外依赖需自行提供。

适配协议：

```js
host.ue.dasPixelStreaming = {
  ready: true,               // 仅在 UE 业务收发实际可用时为 true
  session: 'unique-session', // 每次运行/重新连接使用新的非空字符串
  sendMessage(message) {},   // 接收对象；发送失败返回 false 或抛错
  addResponseEventListener(id, callback) {},
  removeResponseEventListener(id) {},
}
```

发送对象沿用现有 SDK 的 `{ class, function, commandID, param }`。回包回调收到 JSON 字符串；命令回包保留请求的 `class` 与 `commandID`，业务字段沿用对应接口。不要用空函数或始终成功的假实现替代实际通道。断开时设 `ready = false`；下一会话更换 `session`，让工作台清理旧请求和界面状态。

不同 UE 版本还可能存在具体业务接口的差异。通讯桥兼容只能保证消息能收发；某个相机、图层或工具命令仍要求对应版本的 UE 插件实际实现。当前仅核实了用户提供的这份包，其他版本需要逐包验证。

## 输入与页面生命周期

原游戏加载器继续管理 `Module`、渲染、资源、音频和加载封面。工作台等待原 canvas 创建，再把同一个 canvas 移入视口；不会创建第二个游戏实例。工作台不覆盖 `Module.onRuntimeInitialized`。

当前包通过 Emscripten 的 JSEvents 外包装在 window 捕获阶段读取键盘。早期输入脚本识别该包装的 `currentEventHandler` / `handlerFunc` 特征或具名 `keyEventHandlerFunc`：表单内的按键继续进入 Web 控件，视口内按键交给游戏；从游戏切换到表单后仍交付已经按下的键的 keyup，避免卡键。普通 Web 监听器不被阻断。若其他包改了键盘目标或连属性名也进行了压缩，需要针对其实际输入代码验证与适配。

本方案要求 Web 与游戏在同一页面。当前入口不跨 iframe/worker 转发，工作台中的附加 `.wasm` 消息模块示例也不能代替 UE 游戏加载器。

## 部署与排查

预览脚本默认仅监听本机，提供 Wasm MIME、HEAD、大文件单段 Range 与以下响应头：

```text
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: require-corp
Cross-Origin-Resource-Policy: same-origin
Cache-Control: no-cache
```

正式部署保留原包 `_headers` 对应配置，并按原加载器的要求部署安全上下文和资源。部署在远程服务器时使用 HTTPS；不要直接双击 `index.html`。服务器需正确返回 `.wasm` 的 `application/wasm`、JS/CSS 类型和资源 Range。若使用预压缩静态资源，必须从修改后的首页重新生成 `.br` / `.gz`，不要恢复旧压缩首页。

| 现象 | 检查 |
| --- | --- |
| 仍然只有原游戏页面 | `--check`；确认首页已引用 `das-demo-input.js` / `das-demo-bootstrap.js`，服务器未缓存旧首页 |
| 工作台接入失败提示 | 查看浏览器控制台和 config/JS/CSS 请求；检查 canvas 选择器 |
| 一直「等待 UE Wasm 通讯」 | 查看 `window.ue?.dasPixelStreaming` 的 `ready` / `session`；确认当前关卡已加载 `DasWebCommand` 及桥接 Actor |
| 通讯已连接但命令失败或超时 | 核对对应 UE 版本是否实现该业务接口；查看请求 `commandID` 与 UE 日志 |
| SharedArrayBuffer / 隔离错误 | 使用本项目预览脚本或检查 HTTPS、COOP、COEP、资源跨源响应头 |
| 输入框按键被游戏吞掉 | 确认经典输入脚本位于原游戏脚本之前；核对该包的 Emscripten 键盘回调 |

新增装配及预览工具的自动检查：

```powershell
npm test
python -B -m unittest discover -s tests -p "test_*wasm*.py"
```

现有 SDK 的部分旧接口 Promise 在断线/超时后可能继续等待，工作台会记录命令错误；需要明确失败返回的调用可使用调用方的 `requestUE`。本次保留受保护 SDK 原实现。

## 本次验收记录（2026-11-27）

- 指定包安装、重复安装及 `--check` 通过；原加载器、播放脚本、游戏 JS、manifest/cache 文件 SHA256 与安装前一致。
- Chrome 后台浏览器实测页面跨源隔离生效，工作台挂载、UE 场景渲染、加载封面退出及通讯连接正常。
- 直接调用 `Camera.getCameraFlyInfoLLH` 获得 UE 的 `result: "Success"`，通过工作台「读取相机信息 → 运行示例」也显示真实位置和旋转回包。
- 浏览器键盘事件能向搜索框输入字符，`defaultPrevented` 为 false；普通 Web 输入不再被 UE 吞掉。
- 页面内卸载后 canvas 和原提示元素回到 body，UE 通道仍为 ready，未停止游戏。
- 前端 Node 测试 33 项通过；Python 测试 21 项通过、2 项因系统缺少符号链接权限跳过；TypeScript 静态检查通过。本次未重新构建 UE 或 Web 资产。
