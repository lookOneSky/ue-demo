# Vue 3 + TypeScript + Vite

This template should help get you started developing with Vue 3 and TypeScript in Vite. The template uses Vue 3 `<script setup>` SFCs, check out the [script setup docs](https://v3.vuejs.org/api/sfc-script-setup.html#sfc-script-setup) to learn more.

Learn more about the recommended Project Setup and IDE Support in the [Vue Docs TypeScript Guide](https://vuejs.org/guide/typescript/overview.html#project-setup).

## APIDemo 界面设计

运行 `npm run dev` 后，打开终端显示的本地地址即可进入示例工作台。实时视口默认连接 `ws://127.0.0.1:6543`，可通过 Vite 环境变量 `VITE_SIGNAL_SERVER_URL` 指向其他信令服务。示例目录、代码和接口参考均可在连接前浏览。

有画面但接口持续超时时，可在「相机控制」选择「读取相机信息」检查业务回包。该操作只读取当前视点。若仍然超时，请确认 UE 正在运行的关卡已加载 `ADasWebCommand` 及其 DasPixel 输入组件，负责接收请求和返回结果。

目录按操作分为相机与漫游、场景与环境、空间查询与测量、绘制与编辑、图层与可视化、影像与应用。比如在「绘制与编辑 → 点线绘制」中，可以先绘制多段线，再进入相邻的图层示例修改样式。目录支持按中文名称、示例 ID 或 SDK 类名搜索，也可以用空格组合分类和关键字。新增示例时在 [demoCatalog.ts](src/components/demoCatalog.ts) 登记分组、组件和主要 SDK 类。

[蓝白色工作台设计记录与预览](docs/api-demo-preview/README.md)

## 从本机临时发布 APIDemo

双击根目录的 [发布到公网.bat](发布到公网.bat)。脚本构建当前工作台，在本机回环地址启动预览，并使用 Cloudflare Quick Tunnel。看到“公网地址”后，复制整条 HTTPS 链接给访问者。保持电脑和发布窗口运行。按 Ctrl+C 可撤下网站，下次启动会获得新地址。[Quick Tunnels 说明](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/)

新地址首次打开若遇到连接错误，可保持窗口开启，稍后刷新同一链接。

同一入口支持本机预览、查询当前地址和停止发布。

```powershell
.\发布到公网.bat --local-only
.\发布到公网.bat status
.\发布到公网.bat stop
```

首次使用请先按下节安装前端依赖，并准备 Python 3.10+。脚本优先复用 `I:/CodeAll/QuickTunnel/cloudflared.exe`，也支持 PATH 中的 `cloudflared`。隧道的 HTTP 请求默认使用本机代理 `http://127.0.0.1:10808`，运行日志位于 `.publish`。

浏览示例目录和接口文档只需打开网页。实时视口的信令经同一地址的 `/pixel-streaming` 转发到本机 `127.0.0.1:6543`。已有 `VITE_SIGNAL_SERVER_URL` 配置时优先使用该地址，公网 HTTPS 页面应使用 `wss://`。实时画面还需运行 UE 实例，并为访问者提供可连通的 WebRTC 媒体路径，必要时配置 TURN。

## 本地开发

环境要求：Node.js 22.12+、npm 11.16+。在项目根目录执行一次安装即可准备好 Web 前端，包括项目定制的 UE 5.3 像素流送库：

```powershell
npm install
npm run dev
```

定制库保存在 `vendor/@epicgames-ps`，通过本地 npm 依赖自动安装，不再需要手工恢复 `node_modules`。`package-lock.json` 固定依赖版本；`package.json` 的 `allowScripts` 已登记构建依赖需要的安装脚本。更新这些依赖后应重新审核对应版本的脚本。

仅开发和打包 Web 前端不需要初始化子模块。需要编辑像素流送上游源码、运行信令服务或相关打包流程时，再执行原有脚本，递归拉取主仓库锁定版本的子模块：

```powershell
.\scripts\PullSubmodules.bat
```

`npm run build` 会先执行严格 TypeScript 检查，再将 Web 前端打包到 `dist`。`npm run docs`、`npm run docs:html` 和 `npm run docs:all` 使用 TypeScript 解析项目的 JS/JSDoc，生成 Markdown 或 HTML 文档。

`Pack/SignallingWebServer/app.cjs` 已随仓库提交，克隆后可直接用于运行或重新打包信令服务。

## 按平台选择 Viewer

Demo 的「场景视口」右上角可切换 `Pixel Streaming` 和 `EmbedViewer`；通过 `mountDasDemo` 挂载的 Wasm 工作台还可选择 `WebAssembly`。切换时会释放原 Viewer，再绑定所选 Viewer。选择保存在当前地址的 `viewer` 参数中，UE 内嵌 WebView 可直接打开 `?viewer=embed`，等待 `window.ue.daswebbridge.onmessage` 就绪后操作示例；回包仍交给 `window.viewer.onMessage(raw)`。

用户按运行平台选择对应 Viewer，和之前一样自行设置 `window.viewer`，业务 SDK 的调用方式相同：

| Viewer | 平台 | 入口 |
| --- | --- | --- |
| `Viewer` | 浏览器通过 Pixel Streaming 连接 UE | `src/components/lib/Viewer.js` |
| `EmbedViewer` | UE 内嵌 WebView | `src/components/lib/EmbedViewer.js` |
| `WasmViewer` | 与 UE WebAssembly 游戏处于同一页面 | `src/utils/WasmViewer.js` |

像素流送：

```js
import Viewer from './src/components/lib/Viewer.js'

window.viewer = new Viewer({ useUrlParams: false, signalServer: 'ws://127.0.0.1:6543' })
document.querySelector('#player').appendChild(window.viewer.rootElement)
```

UE 内嵌 WebView：

```js
import EmbedViewer from './src/components/lib/EmbedViewer.js'

window.viewer = new EmbedViewer()
```

内嵌页面继续通过原有 UE 桥接入口将回包交给 `window.viewer.onMessage(raw)`。

UE WebAssembly：

```js
import WasmViewer from './src/utils/WasmViewer.js'

const viewer = new WasmViewer()
window.viewer = viewer
viewer.events.addEventListener('connect', () => { window.viewer = viewer })
```

当前 UE 包安装通道时会占用 `window.viewer`，调用方在每次连接时重新绑定自己选择的 Viewer。

三者均提供 `sendMessage`、`addResponseEventListener`、`removeResponseEventListener`。平台通道就绪后，继续直接调用原有 SDK：

```js
import { Camera } from './src/components/lib/Scene/Camera.js'

const cameraInfo = await Camera.getCameraFlyInfoLLH()
console.log(cameraInfo)
```

`WasmViewer` 通过 `window.ue.dasPixelStreaming` 收发，提供 `ready`、`session` 和 `events` 上的 `connect` / `disconnect` / `dispose` 事件。它不改写插件对象，也不自动设置 `window.viewer`；`dispose()` 只清理自身订阅和定时器。工作台的日志、超时等辅助逻辑放在调用方 `src/utils/viewerWorkbench.js`，用户接入直接使用所选 Viewer。

## 在 UE WebAssembly 页面中接入

`npm run build:wasm` 将同页工作台单独输出到 `dist-wasm/`，保留常规 `dist/`。将 `dist-wasm` 的全部内容放到 UE 游戏网页旁的 `das-demo/` 子目录，保留资源相对路径。此入口复用 UE 加载器已创建的 canvas，由独立 `WasmViewer` 通过 `window.ue.dasPixelStreaming` 通讯；原加载器继续负责 UE 游戏包。

在原 UE 游戏页面的 body 中提供一个独立容器，并在原有游戏加载器之外加载工作台：

```html
<link rel="stylesheet" href="./das-demo/das-api-demo.css">
<div id="das-api-demo"></div>
<script type="module">
  import { mountDasDemo } from './das-demo/das-api-demo.js'

  const unmountDasDemo = mountDasDemo({
    target: '#das-api-demo',
    canvas: document.querySelector('#canvas'),
  })
  // 离开工作台时调用；原 canvas 的位置和内联样式会恢复。
  // unmountDasDemo()
</script>
```

调用前须由原 UE 加载器创建 canvas；工作台会等待 DasPixel Wasm 通道就绪。关卡需加载 `DasWebCommand`；其 Wasm 实现会自动复用或创建 `DasWebAssembly` 接入 Actor。宿主页面仍负责加载 UE 的 JS、Wasm、资源及启动游戏，继续保留原有安全上下文、跨源隔离和缓存配置。

工作台与 Wasm 必须处于同一页面。当前入口不跨 iframe 或 worker 转发消息；`.wasm` 文件选择功能是附加消息模块的演示，不能替代完整 UE 游戏加载器。一个页面同时挂载一个工作台，返回的卸载函数可重复调用，卸载后可重新挂载。

挂载容器会获得 `das-wasm-demo` class，输出 CSS（包括 Element Plus 浮层）限定在该容器内。原有容器 class、UE canvas 的像素尺寸及游戏运行状态由宿主管理；卸载只恢复工作台的挂载和样式调整。

完整装配、跨版本适配、预览与卸载步骤见 [UE Wasm 接入说明](WASM_INTEGRATION.md)。
