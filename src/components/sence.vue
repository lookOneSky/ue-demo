<script setup lang="ts">
import { inject, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import WasmViewer from '../utils/WasmViewer.js'
import EmbedViewer from './lib/EmbedViewer.js'
import { observeViewer } from '../utils/viewerWorkbench.js'
import { mountWasmCanvas } from '../utils/DasWasmCanvas.js'
import DasElectron from './lib/Scene/DasElectron.js'

declare global {
  interface Window { viewer: any }
}

type ViewerMode = 'pixel' | 'embed' | 'wasm'

const props = defineProps<{ mode: ViewerMode }>()
const emit = defineEmits<{
  status: [ready: boolean, label: string]
  command: [message: { commandID: string; class: string; function: string; sent: boolean }]
  response: [message: string]
  commandError: [error: { commandID: string; message: string }]
}>()
const wasmHost = inject<{ canvas: HTMLCanvasElement }>('wasmHost')
const setShareData = inject<(key: string, value: unknown) => void>('setShareData')
const addHandler = inject<(handler: (message: { action: string; data: unknown }) => void) => () => void>('addHandler')
const player = ref<HTMLElement>()
const hasVideo = ref(false)
let viewer: any
let observer: ResizeObserver | undefined
let unsubscribe: (() => void) | undefined
let setKeyboardInput: (enabled: boolean) => void
let restoreCanvas: (() => void) | undefined
let viewerEvents: AbortController | undefined
let frame = 0
const listeners = new AbortController()
let connected = false

function setStatus(ready: boolean, label: string) {
  if (listeners.signal.aborted) return
  if (connected !== ready) {
    connected = ready
    setShareData?.('viewerSession', ready ? {} : null)
  }
  setShareData?.('viewerReady', ready)
  emit('status', ready, label)
}

function updateKeyboard(event: Event) {
  setKeyboardInput(event.target instanceof Node && Boolean(player.value?.contains(event.target)))
}

// The bundled SDK recalculates its pointer coordinates on a window resize.
function resizePlayer() {
  if (!player.value || player.value.clientWidth <= 0 || player.value.clientHeight <= 0) return
  if (frame) return
  frame = requestAnimationFrame(() => {
    frame = 0
    if (!player.value || player.value.clientWidth <= 0 || player.value.clientHeight <= 0) return
    window.dispatchEvent(new Event('resize'))
  })
}

function bindViewer(active: any) {
  viewerEvents?.abort()
  viewer?.removeResponseEventListener('ApiDemoWorkbench')
  unsubscribe?.()
  viewer = active
  viewerEvents = new AbortController()
  DasElectron.initListener()
  viewer.events.addEventListener('ueCommand', (event: Event) => emit('command', (event as CustomEvent).detail), { signal: viewerEvents.signal })
  viewer.events.addEventListener('ueCommandError', (event: Event) => emit('commandError', (event as CustomEvent).detail), { signal: viewerEvents.signal })
  viewer.addResponseEventListener('ApiDemoWorkbench', (raw: string) => emit('response', raw))
  unsubscribe = addHandler?.(({ action, data }) => viewer.sendMessage({
    EventName: action, Params: typeof data === 'object' ? JSON.stringify(data) : data
  }))
}

// 按 mode 统一实例化对应的 Viewer（mode 由 TabDemo.vue 中的 viewerMode 传入）
async function createViewer(mode: ViewerMode) {
  if (mode === 'embed') {
    return { kind: 'embed' as const, instance: new EmbedViewer() }
  }
  if (mode === 'wasm' && wasmHost) {
    return { kind: 'wasm' as const, instance: new WasmViewer() }
  }
  const [{ default: Viewer }, { configurePixelStreaming, syncPixelViewport }] = await Promise.all([
    import('./lib/Viewer.js'),
    import('../utils/pixelStreamingWorkbench.js'),
  ])
  if (listeners.signal.aborted) return null
  const signalServer = import.meta.env.VITE_SIGNAL_SERVER_URL?.trim() || 'ws://127.0.0.1:6543'
  const instance = new Viewer({
    InputControllers: [],
    useUrlParams: false,
    hideDefaultUI: true,
    signalServer,
    matchViewResolution: true,
  })
  return { kind: 'pixel' as const, instance, configurePixelStreaming, syncPixelViewport }
}

function mountPixelViewer(
  active: any,
  configurePixelStreaming: (target: any) => (enabled: boolean) => void,
  syncPixelViewport: (target: any) => void,
) {
  player.value!.appendChild(active.rootElement)
  bindViewer(active)
  setKeyboardInput = configurePixelStreaming(active)
  setKeyboardInput(false)
  const stream = active.stream
  let channelOpen = false
  function reportReady() {
    if (channelOpen) {
      const video = player.value?.querySelector('video')
      const canSend = Boolean(video && video.readyState > 0)
      setStatus(canSend, canSend ? 'UE 视口已连接' : '正在准备视频')
    }
  }
  stream.addEventListener('webRtcConnecting', () => { channelOpen = false; setStatus(false, '正在连接 UE') })
  stream.addEventListener('dataChannelOpen', () => { channelOpen = true; reportReady(); resizePlayer() })
  stream.addEventListener('dataChannelClose', () => { channelOpen = false; setStatus(false, '数据通道已关闭') })
  stream.addEventListener('webRtcFailed', () => { channelOpen = false; hasVideo.value = false; setStatus(false, '连接失败') })
  stream.addEventListener('webRtcDisconnected', () => { channelOpen = false; hasVideo.value = false; setStatus(false, 'UE 已断开') })
  stream.addEventListener('videoInitialized', () => { syncPixelViewport(active); reportReady(); resizePlayer() })
  stream.addEventListener('playStream', () => { hasVideo.value = true; syncPixelViewport(active); reportReady(); resizePlayer() })
  player.value!.addEventListener('loadedmetadata', () => { syncPixelViewport(active); reportReady() }, { capture: true, signal: listeners.signal })
  player.value!.addEventListener('resize', event => {
    if (event.target instanceof HTMLVideoElement) syncPixelViewport(active)
  }, { capture: true, signal: listeners.signal })
  player.value!.addEventListener('playing', event => {
    if (event.target instanceof HTMLVideoElement) { hasVideo.value = true; syncPixelViewport(active); reportReady() }
  }, { capture: true, signal: listeners.signal })
  observer = new ResizeObserver(resizePlayer)
  observer.observe(player.value!)
  window.addEventListener('scroll', event => {
    if (event.target === document || (event.target instanceof Element && event.target.contains(player.value!))) resizePlayer()
  }, { capture: true, passive: true, signal: listeners.signal })
  for (const name of ['pointerdown', 'focusin']) {
    document.addEventListener(name, updateKeyboard, { capture: true, signal: listeners.signal })
  }
}

onMounted(async () => {
  setStatus(false, props.mode === 'embed' ? '等待 UE 内嵌桥接' : props.mode === 'wasm' ? '等待 UE Wasm 通讯' : '正在连接 UE')
  await nextTick()
  if (listeners.signal.aborted) return

  if (props.mode === 'wasm' && wasmHost) {
    restoreCanvas = mountWasmCanvas(player.value!, wasmHost.canvas)
    observer = new ResizeObserver(resizePlayer)
    observer.observe(player.value!)
  }

  const created = await createViewer(props.mode)
  if (!created) return

  viewer = created.instance
  window.viewer = viewer
  observeViewer(viewer)

  if (created.kind === 'pixel') {
    mountPixelViewer(viewer, created.configurePixelStreaming, created.syncPixelViewport)
    return
  }

  bindViewer(viewer)
  const reportReady = created.kind === 'embed'
    ? () => setStatus(viewer.ready, viewer.ready ? 'UE 内嵌桥接已连接' : '等待 UE 内嵌桥接')
    : () => {
        if (viewer.ready) window.viewer = viewer
        setStatus(viewer.ready, viewer.ready ? 'UE Wasm 通讯已连接' : '等待 UE Wasm 通讯')
      }
  viewer.events.addEventListener('connect', reportReady, { signal: listeners.signal })
  viewer.events.addEventListener('disconnect', reportReady, { signal: listeners.signal })
  reportReady()
})

onBeforeUnmount(() => {
  setStatus(false, 'UE 已断开')
  listeners.abort()
  observer?.disconnect()
  unsubscribe?.()
  cancelAnimationFrame(frame)
  viewer?.removeResponseEventListener('ApiDemoWorkbench')
  viewerEvents?.abort()
  viewer?.dispose()
  restoreCanvas?.()
  if (window.viewer === viewer) {
    window.viewer = undefined
  }
})

defineExpose({ syncViewport: resizePlayer })
</script>

<template>
  <div id="player" ref="player" class="stream-host" :class="{ 'has-video': hasVideo, 'wasm-host': mode === 'wasm', 'embed-host': mode === 'embed' }" aria-label="UE 实时场景">
    <div v-if="mode === 'embed'" class="embed-note">
      <strong>UE 内嵌 WebView</strong>
      <p>在 UE 内嵌页面中打开 Demo，即可通过 EmbedViewer 操作接口。</p>
      <p>场景显示在 UE 宿主窗口，调用结果显示在下方。</p>
    </div>
    <div v-if="!hasVideo && mode === 'pixel'" class="cover-credit">连接封面 · 武当山</div>
  </div>
</template>

<style scoped>
.stream-host { position: relative; isolation: isolate; background: #213956 url('../assets/images/dongji.png') center 53% / cover no-repeat; width: 100%; height: 100%; overflow: hidden; }
.wasm-host { background: #142c50; }
.embed-host { display: grid; place-items: center; background: #f3f6fb; color: var(--muted); }
.embed-note { padding: 24px; text-align: center; font-size: 13px; line-height: 1.7; }
.embed-note strong { color: var(--ink); font-size: 18px; }
.embed-note p { margin: 8px 0 0; }
.cover-credit { position: absolute; z-index: 2; left: 14px; bottom: 12px; pointer-events: none; border-radius: 4px; background: #102641bd; padding: 4px 8px; color: white; font-size: 11px; }
.stream-host :deep(#playerUI) { position: absolute; inset: 0; width: 100%; height: 100%; }
.stream-host :deep(#videoElementParent) { position: absolute; inset: 0; width: 100% !important; height: 100% !important; overflow: hidden; }
.stream-host :deep(video) { position: absolute; inset: 0; display: block; width: 100% !important; height: 100% !important; object-fit: cover; }
.stream-host:not(.has-video) :deep(#videoElementParent) { background: transparent; }
.stream-host:not(.has-video) :deep(video) { opacity: 0; }
.stream-host :deep(:is(#playOverlay, #infoOverlay, #disconnectOverlay, #connectOverlay, #errorOverlay, #afkOverlay)) {
  background: linear-gradient(180deg, #10264a1c, #0c1c3b66); padding: 16px; color: white;
  font: 600 14px/1.6 Inter, "Microsoft YaHei UI", sans-serif; text-transform: none; text-shadow: 0 1px 5px #132e52;
}
.stream-host :deep(#playOverlay.clickableState)::after { content: '▷　播放实时场景'; background: #174bb6; color: white; padding: 8px 16px; border-radius: 5px; }
.stream-host :deep(#playButton) { display: none; }
</style>
