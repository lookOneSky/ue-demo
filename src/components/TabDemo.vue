<script setup lang="ts">
import { computed, inject, nextTick, onBeforeUnmount, onErrorCaptured, onMounted, provide, ref, type Component } from 'vue'
import { DemoRequestError } from '../utils/demoRpc.js'
import {
  clampFloatingRect,
  createDefaultFloatingRect,
  moveFloatingRect,
  resizeFloatingRect,
  type FloatingRect,
  type ResizeDirection,
} from '../utils/floatingViewport.js'
import WorkbenchIcon from './WorkbenchIcon.vue'
import dasApiLogo from '../assets/das-api.svg'
import SceneViewport from './sence.vue'
import ApiDemoCatalog from './ApiDemoCatalog.vue'
import ApiExampleOutput from './ApiExampleOutput.vue'
import ApiStyleGuide from './ApiStyleGuide.vue'
import ApiReference from './ApiReference.vue'
import { demoCatalog, type CatalogNode } from './demoCatalog'

const wasmHost = inject('wasmHost', null)
/**
 * 场景 Viewer 模式（传给 sence.vue 的 mode）：
 * - 'pixel' : Pixel Streaming 像素流（默认）
 * - 'embed' : EmbedViewer（UE 内嵌 WebView）
 * - 'wasm'  : WasmViewer（本地 WebAssembly，需存在 wasmHost）
 *
 * 代码中修改 viewerMode 的方式：
 * 1. 修改默认模式（保留 URL ?viewer=pixel|embed 覆盖）：把下方末尾的 'pixel' 改为 'embed'
 * 2. 强制固定模式（忽略 URL 参数）：直接改为 ref<'pixel' | 'embed' | 'wasm'>('embed')
 * 3. 运行时代码切换：给 viewerMode.value 赋值（如 viewerMode.value = 'embed'），需要同步地址栏时再调用 switchViewer()
 */
const requestedViewer = new URLSearchParams(window.location.search).get('viewer')
const viewerMode = ref<'pixel' | 'embed' | 'wasm'>(requestedViewer === 'embed' || requestedViewer === 'pixel'
  ? requestedViewer : wasmHost ? 'wasm' : 'pixel')
const transportLabel = computed(() => ({ pixel: 'Pixel Streaming · UE 5.3', embed: 'EmbedViewer · UE 内嵌', wasm: 'WebAssembly · 本地运行' })[viewerMode.value])
const panels = import.meta.glob<Component>(
  ['./Demo*.vue', './Das*Demo.vue', './ScreenPosInformerDemo.vue', './SceneDemo.vue', './levelSequence.vue', './weatherDemo.vue'],
  { eager: true, import: 'default' },
)

function indexPaths(nodes: CatalogNode[], parents: CatalogNode[] = []): [string, CatalogNode[]][] {
  return nodes.flatMap(node => {
    const path = [...parents, node]
    return node.children ? indexPaths(node.children, path) : [[node.id, path] as [string, CatalogNode[]]]
  })
}
const paths = new Map(indexPaths(demoCatalog))
const selected = ref('camera-universal')
const path = computed(() => paths.get(selected.value)!)
const entry = computed(() => path.value[path.value.length - 1]!)
const component = computed(() => panels['./' + entry.value.file + '.vue'])
const camera = computed(() => ['camera-universal', 'camera-view-setting'].includes(selected.value))
// These panels already gate their UE commands and offer local actions before connection.
const handlesOffline = computed(() => camera.value || [
  'polylineLayer', 'fitEarthPolylineLayer', 'splineLayer',
  'polygonLayer', 'fitEarthPolygonLayer', 'fitLookPolygonLayer',
  'videoCompositeLayer', 'gizmosAxisColors', 'closeElectronApp', 'dasWebAssembly',
].includes(selected.value))
const title = computed(() => entry.value.name)

const guide = ref(false)
const catalog = ref<InstanceType<typeof ApiDemoCatalog>>()
const reference = ref<InstanceType<typeof ApiReference>>()
const cameraPanel = ref<{ reset: () => void }>()
const catalogButton = ref<HTMLButtonElement>()
const parameterBody = ref<HTMLElement>()
const activePanelButton = ref<HTMLButtonElement>()
const activeSceneButton = ref<HTMLButtonElement>()
const sceneViewport = ref<{ syncViewport: () => void }>()
const sceneSurface = ref<HTMLElement>()
const main = ref<HTMLElement>()
const compact = window.matchMedia('(max-width: 900px)')
const catalogOpen = ref(!compact.matches)
const isCompact = ref(compact.matches)
const expanded = ref<'scene' | 'parameters' | null>(null)
const sceneMaximized = ref(false)
const isNativeFullscreen = ref(false)
const floatingRect = ref<FloatingRect | null>(null)
const sceneInteracting = ref<'drag' | 'resize' | null>(null)
const ready = ref(false)
const connection = ref('正在连接 UE')
const sessionNumber = ref(0)
const result = ref('')
const snippet = ref('')
const showResult = ref(false)
let lastCommand = ''

const resizeHandles: Array<{ dir: ResizeDirection; label: string }> = [
  { dir: 'n', label: '向上缩放视口' },
  { dir: 's', label: '向下缩放视口' },
  { dir: 'e', label: '向右缩放视口' },
  { dir: 'w', label: '向左缩放视口' },
  { dir: 'ne', label: '右上角缩放视口' },
  { dir: 'nw', label: '左上角缩放视口' },
  { dir: 'se', label: '右下角缩放视口' },
  { dir: 'sw', label: '左下角缩放视口' },
]

const sceneFloating = computed(() => expanded.value === 'scene' && !sceneMaximized.value)
const modalBackdrop = computed(() => expanded.value === 'parameters' || (expanded.value === 'scene' && sceneMaximized.value))
const sceneCardStyle = computed(() => {
  if (!sceneFloating.value || !floatingRect.value) return undefined
  const rect = floatingRect.value
  return {
    left: rect.left + 'px',
    top: rect.top + 'px',
    width: rect.width + 'px',
    height: rect.height + 'px',
  }
})

type ActivePointerInteraction = {
  kind: 'drag' | 'resize'
  pointerId: number
  startX: number
  startY: number
  startRect: FloatingRect
  dir?: ResizeDirection
  target: HTMLElement | null
}
let activeInteraction: ActivePointerInteraction | null = null

onErrorCaptured((error, component) => {
  if (!(error instanceof DemoRequestError)) return
  if (component?.$el?.isConnected) {
    result.value = error.message
    showResult.value = true
  }
  return false
})

function selectExample(id: string) {
  if (!paths.has(id)) return
  if (selected.value !== id) {
    lastCommand = ''
    result.value = ''
    snippet.value = ''
    showResult.value = false
    selected.value = id
    if (parameterBody.value) parameterBody.value.scrollTop = 0
  }
  showGuide(false)
  if (compact.matches) {
    catalogOpen.value = false
    nextTick(() => main.value?.focus({ preventScroll: true }))
  }
}
provide('selectExample', selectExample)

function showGuide(open: boolean) {
  guide.value = open
  if (compact.matches) catalogOpen.value = false
  document.title = (open ? '样式规范' : title.value) + ' · DAS API Demo'
  window.scrollTo(0, 0)
}
function toggleCatalog(open: boolean) {
  catalogOpen.value = open
  nextTick(() => open ? catalog.value?.focusSearch() : catalogButton.value?.focus())
}
function onResize() {
  isCompact.value = compact.matches
  catalogOpen.value = !compact.matches
}
function onWindowResize() {
  if (floatingRect.value) {
    floatingRect.value = clampFloatingRect(floatingRect.value, window.innerWidth, window.innerHeight)
  }
}
function getFullscreenElement() {
  return document.fullscreenElement || (document as Document & { webkitFullscreenElement?: Element | null }).webkitFullscreenElement || null
}
function syncFullscreenState() {
  const active = getFullscreenElement()
  isNativeFullscreen.value = Boolean(active && sceneSurface.value && (active === sceneSurface.value || sceneSurface.value.contains(active)))
  nextTick(() => sceneViewport.value?.syncViewport())
}
async function exitNativeFullscreen() {
  const doc = document as Document & { webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => Promise<void> | void }
  try {
    if (document.fullscreenElement && document.exitFullscreen) await document.exitFullscreen()
    else if (doc.webkitFullscreenElement && doc.webkitExitFullscreen) await doc.webkitExitFullscreen()
  } catch { /* ignore */ }
}
async function toggleNativeFullscreen() {
  if (isNativeFullscreen.value) {
    await exitNativeFullscreen()
    return
  }
  const el = sceneSurface.value as (HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void }) | undefined
  if (!el) return
  try {
    if (el.requestFullscreen) await el.requestFullscreen()
    else if (el.webkitRequestFullscreen) await el.webkitRequestFullscreen()
  } catch { /* Browser may block fullscreen outside user gesture or in restricted iframes. */ }
}
function stopSceneInteraction() {
  if (!activeInteraction) return
  const current = activeInteraction
  activeInteraction = null
  sceneInteracting.value = null
  window.removeEventListener('pointermove', onScenePointerMove)
  window.removeEventListener('pointerup', onScenePointerEnd)
  window.removeEventListener('pointercancel', onScenePointerEnd)
  try {
    if (current.target?.hasPointerCapture(current.pointerId)) {
      current.target.releasePointerCapture(current.pointerId)
    }
  } catch { /* ignore */ }
  nextTick(() => sceneViewport.value?.syncViewport())
}
function onScenePointerMove(event: PointerEvent) {
  if (!activeInteraction || event.pointerId !== activeInteraction.pointerId) return
  const dx = event.clientX - activeInteraction.startX
  const dy = event.clientY - activeInteraction.startY
  floatingRect.value = activeInteraction.kind === 'drag'
    ? moveFloatingRect(activeInteraction.startRect, dx, dy, window.innerWidth, window.innerHeight)
    : resizeFloatingRect(activeInteraction.startRect, activeInteraction.dir!, dx, dy, window.innerWidth, window.innerHeight)
}
function onScenePointerEnd(event: PointerEvent) {
  if (!activeInteraction || event.pointerId !== activeInteraction.pointerId) return
  stopSceneInteraction()
}
function startSceneDrag(event: PointerEvent) {
  if (!sceneFloating.value || !floatingRect.value) return
  if (event.pointerType === 'mouse' && event.button !== 0) return
  const target = event.target as HTMLElement | null
  if (target?.closest('button, select, input, textarea, a')) return
  event.preventDefault()
  stopSceneInteraction()
  const handle = event.currentTarget as HTMLElement | null
  activeInteraction = {
    kind: 'drag',
    pointerId: event.pointerId,
    startX: event.clientX,
    startY: event.clientY,
    startRect: { ...floatingRect.value },
    target: handle,
  }
  sceneInteracting.value = 'drag'
  try { handle?.setPointerCapture(event.pointerId) } catch { /* ignore */ }
  window.addEventListener('pointermove', onScenePointerMove)
  window.addEventListener('pointerup', onScenePointerEnd)
  window.addEventListener('pointercancel', onScenePointerEnd)
}
function startSceneResize(dir: ResizeDirection, event: PointerEvent) {
  if (!sceneFloating.value || !floatingRect.value) return
  if (event.pointerType === 'mouse' && event.button !== 0) return
  event.preventDefault()
  event.stopPropagation()
  stopSceneInteraction()
  const handle = event.currentTarget as HTMLElement | null
  activeInteraction = {
    kind: 'resize',
    pointerId: event.pointerId,
    startX: event.clientX,
    startY: event.clientY,
    startRect: { ...floatingRect.value },
    dir,
    target: handle,
  }
  sceneInteracting.value = 'resize'
  try { handle?.setPointerCapture(event.pointerId) } catch { /* ignore */ }
  window.addEventListener('pointermove', onScenePointerMove)
  window.addEventListener('pointerup', onScenePointerEnd)
  window.addEventListener('pointercancel', onScenePointerEnd)
}
function onSceneHeadDblClick(event: MouseEvent) {
  if (expanded.value !== 'scene') return
  const target = event.target as HTMLElement | null
  if (target?.closest('button, select, input, textarea, a')) return
  toggleSceneMaximize()
}
function toggleSceneMaximize() {
  stopSceneInteraction()
  if (expanded.value !== 'scene') {
    expanded.value = 'scene'
    floatingRect.value = floatingRect.value
      ? clampFloatingRect(floatingRect.value, window.innerWidth, window.innerHeight)
      : createDefaultFloatingRect(window.innerWidth, window.innerHeight)
    sceneMaximized.value = true
  } else {
    sceneMaximized.value = !sceneMaximized.value
    if (!sceneMaximized.value) {
      floatingRect.value = floatingRect.value
        ? clampFloatingRect(floatingRect.value, window.innerWidth, window.innerHeight)
        : createDefaultFloatingRect(window.innerWidth, window.innerHeight)
    }
  }
  nextTick(() => sceneViewport.value?.syncViewport())
}
function expand(which: 'scene' | 'parameters') {
  stopSceneInteraction()
  const closing = expanded.value === which
  if (which === 'scene') {
    if (closing) {
      if (isNativeFullscreen.value) void exitNativeFullscreen()
      sceneMaximized.value = false
      expanded.value = null
    } else {
      sceneMaximized.value = false
      floatingRect.value = floatingRect.value
        ? clampFloatingRect(floatingRect.value, window.innerWidth, window.innerHeight)
        : createDefaultFloatingRect(window.innerWidth, window.innerHeight)
      expanded.value = 'scene'
    }
    nextTick(() => {
      activeSceneButton.value?.focus()
      sceneViewport.value?.syncViewport()
    })
    return
  }
  sceneMaximized.value = false
  expanded.value = closing ? null : which
  nextTick(() => activePanelButton.value?.focus())
}
function shortcut(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    if (isNativeFullscreen.value) return
    if (expanded.value === 'scene' && sceneMaximized.value) {
      sceneMaximized.value = false
      nextTick(() => sceneViewport.value?.syncViewport())
      return
    }
    if (expanded.value) expand(expanded.value)
    else if (compact.matches && catalogOpen.value) toggleCatalog(false)
  }
  const target = event.target as HTMLElement | null
  if (event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey && !modalBackdrop.value &&
      !target?.closest('input, select, textarea, [contenteditable=true], #player')) {
    event.preventDefault()
    toggleCatalog(true)
  }
}
function setConnection(connected: boolean, label: string) {
  if (connected && !ready.value) sessionNumber.value++
  ready.value = connected
  connection.value = label
  if (!connected && lastCommand) {
    lastCommand = ''
    result.value = 'UE 连接已断开，本次调用尚未收到返回。'
  }
}
function switchViewer() {
  const url = new URL(window.location.href)
  url.searchParams.set('viewer', viewerMode.value)
  window.history.replaceState(window.history.state, '', url)
}
function onCameraResult(value: string) {
  result.value = value
  showResult.value = Boolean(value)
}
function onCommand(message: { commandID: string; class: string; function: string; sent: boolean }) {
  if (camera.value) return
  lastCommand = message.sent ? message.commandID : ''
  result.value = message.class + '.' + message.function + (message.sent ? '　等待 UE 返回…' : '　当前视口未就绪，调用未发送。')
}
function onCommandError(error: { commandID: string; message: string }) {
  if (lastCommand !== error.commandID) return
  lastCommand = ''
  result.value = error.message
}
function onResponse(raw: string) {
  if (!lastCommand) return
  try {
    const data = JSON.parse(raw)
    if (data?.commandID !== lastCommand) return
    lastCommand = ''
    const display = JSON.stringify(data, null, 2)
    result.value = display.length > 12000 ? display.slice(0, 12000) + '\n…（仅显示前 12000 个字符）' : display
  } catch { /* Other stream events can contain plain text. */ }
}
onMounted(() => {
  compact.addEventListener('change', onResize)
  window.addEventListener('resize', onWindowResize)
  window.addEventListener('keydown', shortcut)
  document.addEventListener('fullscreenchange', syncFullscreenState)
  document.addEventListener('webkitfullscreenchange', syncFullscreenState)
  document.title = title.value + ' · DAS API Demo'
})
onBeforeUnmount(() => {
  stopSceneInteraction()
  compact.removeEventListener('change', onResize)
  window.removeEventListener('resize', onWindowResize)
  window.removeEventListener('keydown', shortcut)
  document.removeEventListener('fullscreenchange', syncFullscreenState)
  document.removeEventListener('webkitfullscreenchange', syncFullscreenState)
})
</script>

<template>
  <div class="api-workbench" :class="{ 'with-catalog': catalogOpen, 'has-expanded': modalBackdrop }">
    <a class="skip-link" href="#workbench-main">跳到工作区</a>
    <header class="studio-bar" :inert="modalBackdrop">
      <button v-show="!catalogOpen || isCompact" ref="catalogButton" class="studio-tool catalog-trigger" type="button"
        aria-label="切换示例目录" :aria-expanded="catalogOpen" aria-controls="workbench-catalog" @click="toggleCatalog(!catalogOpen)"><WorkbenchIcon name="menu" /></button>
      <div class="studio-brand"><img :src="dasApiLogo" alt=""><strong>DAS</strong><i></i><span>API Demo</span></div>
      <nav class="studio-links" aria-label="工作区视图">
        <button type="button" :aria-current="!guide ? 'page' : undefined" @click="showGuide(false)"><WorkbenchIcon name="grid" />示例工作台</button>
        <button type="button" :aria-current="guide ? 'page' : undefined" @click="showGuide(true)"><WorkbenchIcon name="palette" />样式规范</button>
      </nav>
      <span class="header-status" :class="{ online: ready }" role="status"><i></i>{{ connection }}</span>
      <button v-if="!guide" class="reference-trigger" type="button" aria-label="接口参考" @click="reference?.open()"><WorkbenchIcon name="book" /><span>接口参考</span></button>
    </header>
    <div class="studio-layout">
      <button v-if="isCompact && catalogOpen" class="drawer-backdrop" aria-label="关闭目录" @click="toggleCatalog(false)"></button>
      <aside v-show="catalogOpen" id="workbench-catalog" class="studio-catalog" :inert="modalBackdrop">
        <ApiDemoCatalog ref="catalog" :items="demoCatalog" :active-id="guide ? '' : selected" @select="selectExample" @close="toggleCatalog(false)" />
      </aside>
      <main id="workbench-main" ref="main" class="studio-main" tabindex="-1" :inert="isCompact && catalogOpen">
        <ApiStyleGuide v-if="guide" />
        <div v-show="!guide">
          <div class="workspace-intro" :inert="modalBackdrop">
            <nav class="studio-crumb" aria-label="当前位置"><WorkbenchIcon name="grid" /><span>示例工作台</span><template v-for="item in path" :key="item.id"><WorkbenchIcon name="chevron" /><span>{{ item.name }}</span></template></nav>
            <div class="studio-title"><h1>{{ title }}</h1><code v-if="entry.owner">{{ entry.owner }}</code></div>
            <p v-if="entry.description">{{ entry.description }}</p>
          </div>
          <div class="studio-workarea">
            <div class="scene-slot" :class="{ 'is-detached': expanded === 'scene' }">
              <div v-if="expanded === 'scene'" class="scene-placeholder">
                <WorkbenchIcon name="cube" />
                <p>场景视口已放大显示</p>
                <button type="button" class="studio-tool" @click="expand('scene')">
                  <WorkbenchIcon name="restore" />还原到工作区
                </button>
              </div>
              <section
                class="studio-card scene-card"
                :class="{
                  enlarged: expanded === 'scene',
                  floating: sceneFloating,
                  maximized: expanded === 'scene' && sceneMaximized,
                  interacting: Boolean(sceneInteracting),
                }"
                :style="sceneCardStyle"
                :inert="expanded === 'parameters'"
                aria-label="场景视口"
              >
                <header
                  class="studio-card-head"
                  :class="{ draggable: sceneFloating, dragging: sceneInteracting === 'drag' }"
                  @pointerdown="startSceneDrag"
                  @dblclick="onSceneHeadDblClick"
                >
                  <h2>
                    <WorkbenchIcon name="cube" />
                    场景视口
                    <span v-if="sceneFloating" class="drag-hint">可拖动 / 边缘缩放</span>
                  </h2>
                  <div class="studio-actions">
                    <select v-model="viewerMode" class="viewer-mode" aria-label="Viewer 接入方式" @change="switchViewer">
                      <option value="pixel">Pixel Streaming</option>
                      <option value="embed">EmbedViewer</option>
                      <option v-if="wasmHost" value="wasm">WebAssembly</option>
                    </select>
                    <button
                      v-if="expanded === 'scene'"
                      type="button"
                      class="studio-tool"
                      :aria-pressed="sceneMaximized"
                      :title="sceneMaximized ? '退出整个全屏，恢复可拖动窗口' : '整个全屏（铺满整个浏览器窗口）'"
                      @click="toggleSceneMaximize"
                    >
                      <WorkbenchIcon :name="sceneMaximized ? 'unmaximize' : 'maximize'" />
                      {{ sceneMaximized ? '还原窗口' : '整个全屏' }}
                    </button>
                    <button
                      type="button"
                      class="studio-tool"
                      :class="{ square: expanded !== 'scene' }"
                      :aria-pressed="isNativeFullscreen"
                      :aria-label="isNativeFullscreen ? '退出 FullScreen' : 'FullScreen 浏览器全屏'"
                      :title="isNativeFullscreen ? '退出 FullScreen' : 'FullScreen 浏览器全屏'"
                      @click="toggleNativeFullscreen"
                    >
                      <WorkbenchIcon :name="isNativeFullscreen ? 'restore' : 'fullscreen'" />
                      <span v-if="expanded === 'scene'">{{ isNativeFullscreen ? '退出 FullScreen' : 'FullScreen' }}</span>
                    </button>
                    <button ref="activeSceneButton" type="button" class="studio-tool" :aria-expanded="expanded === 'scene'" @click="expand('scene')">
                      <WorkbenchIcon :name="expanded === 'scene' ? 'restore' : 'expand'" />{{ expanded === 'scene' ? '还原视口' : '放大视口' }}
                    </button>
                  </div>
                </header>
                <div ref="sceneSurface" class="scene-surface" :class="{ 'is-native-fullscreen': isNativeFullscreen }">
                  <SceneViewport
                    ref="sceneViewport"
                    :key="viewerMode"
                    :mode="viewerMode"
                    @status="setConnection"
                    @command="onCommand"
                    @response="onResponse"
                    @command-error="onCommandError"
                  />
                  <button
                    v-if="isNativeFullscreen"
                    type="button"
                    class="fullscreen-exit-btn"
                    aria-label="退出 FullScreen"
                    @click="exitNativeFullscreen"
                  >
                    <WorkbenchIcon name="restore" />退出 FullScreen
                  </button>
                </div>
                <footer class="scene-foot"><span><span class="signal-dot" :class="{ online: ready }"></span>{{ connection }}</span><span>{{ transportLabel }}</span></footer>
                <template v-if="sceneFloating">
                  <div
                    v-for="handle in resizeHandles"
                    :key="handle.dir"
                    class="resize-handle"
                    :class="'resize-' + handle.dir"
                    :aria-label="handle.label"
                    @pointerdown="startSceneResize(handle.dir, $event)"
                  />
                </template>
              </section>
            </div>
            <section class="studio-card parameters-card" :class="{ enlarged: expanded === 'parameters' }" :inert="expanded === 'scene' && sceneMaximized" aria-label="参数配置">
              <header class="studio-card-head">
                <h2><WorkbenchIcon name="sliders" />参数配置</h2>
                <div class="studio-actions">
                  <button v-if="camera" type="button" class="studio-tool" @click="cameraPanel?.reset()"><WorkbenchIcon name="reset" />重置</button>
                  <button ref="activePanelButton" type="button" class="studio-tool square" :aria-expanded="expanded === 'parameters'"
                    :aria-label="expanded === 'parameters' ? '还原参数面板' : '放大参数面板'" :title="expanded === 'parameters' ? '还原参数面板' : '放大参数面板'" @click="expand('parameters')">
                    <WorkbenchIcon :name="expanded === 'parameters' ? 'restore' : 'expand'" />
                  </button>
                </div>
              </header>
              <p v-if="!ready && !handlesOffline" class="panel-connection-note">连接 UE 场景后即可操作参数。</p>
              <div ref="parameterBody" class="demo-panel-content">
                <component v-if="camera" :is="component" ref="cameraPanel" :ready="ready" :mode="selected === 'camera-universal' ? 'info' : 'view'" @snippet="snippet = $event" @result="onCameraResult" />
                <div v-else class="legacy-panel" :inert="!handlesOffline && !ready">
                  <component v-if="selected === 'dasWebAssembly'" :is="component" @result="onCameraResult" />
                  <component v-else :is="component" :key="handlesOffline ? selected : selected + sessionNumber" />
                </div>
              </div>
            </section>
          </div>
          <div :inert="modalBackdrop" class="studio-output">
            <ApiExampleOutput v-model:show-result="showResult" :file="entry.file!" :snippet="snippet" :result="result" />
          </div>
        </div>
      </main>
    </div>
    <ApiReference ref="reference" :owner="entry.owner || ''" :file="entry.file!" />
  </div>
</template>

<style scoped>
.scene-card > .studio-card-head { flex-wrap: wrap; padding-block: 7px; }
.scene-card > .studio-card-head.draggable { cursor: grab; user-select: none; touch-action: none; }
.scene-card > .studio-card-head.dragging { cursor: grabbing; }
.drag-hint { font-size: 11px; font-weight: 500; color: var(--muted); padding: 2px 6px; border-radius: 4px; background: #eef4fe; }
.viewer-mode { min-width: 0; max-width: 150px; border: 1px solid var(--line); border-radius: 5px; padding: 5px 7px; color: var(--ink); background: white; font-size: 12px; }
.scene-placeholder {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  height: 100%;
  min-height: 180px;
  border: 1px dashed #b9c9df;
  border-radius: 10px;
  background: #f8fbff;
  color: var(--muted);
  font-size: 13px;
}
.scene-placeholder :deep(svg) { width: 24px; height: 24px; color: var(--blue); }
.scene-placeholder p { margin: 0; }
.fullscreen-exit-btn {
  position: absolute;
  top: 14px;
  right: 14px;
  z-index: 40;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  border: 1px solid #ffffff3d;
  border-radius: 6px;
  padding: 7px 11px;
  background: #102441b8;
  color: #fff;
  font-size: 12px;
  backdrop-filter: blur(6px);
  opacity: 0.48;
  transition: opacity 0.18s ease, background-color 0.18s ease;
}
.fullscreen-exit-btn:hover,
.fullscreen-exit-btn:focus-visible { opacity: 1; background: #102441e8; }
.fullscreen-exit-btn :deep(svg) { width: 15px; height: 15px; }
.resize-handle { position: absolute; z-index: 15; touch-action: none; }
.resize-n { top: 0; left: 12px; right: 12px; height: 7px; cursor: ns-resize; }
.resize-s { bottom: 0; left: 12px; right: 12px; height: 7px; cursor: ns-resize; }
.resize-e { top: 12px; bottom: 12px; right: 0; width: 7px; cursor: ew-resize; }
.resize-w { top: 12px; bottom: 12px; left: 0; width: 7px; cursor: ew-resize; }
.resize-ne { top: 0; right: 0; width: 14px; height: 14px; cursor: nesw-resize; }
.resize-nw { top: 0; left: 0; width: 14px; height: 14px; cursor: nwse-resize; }
.resize-se { right: 0; bottom: 0; width: 16px; height: 16px; cursor: nwse-resize; }
.resize-se::after {
  content: '';
  position: absolute;
  right: 3px;
  bottom: 3px;
  width: 9px;
  height: 9px;
  background: linear-gradient(135deg, transparent 42%, #8aa0bd 42%, #8aa0bd 54%, transparent 54%, transparent 72%, #8aa0bd 72%, #8aa0bd 84%, transparent 84%);
  pointer-events: none;
}
.resize-sw { left: 0; bottom: 0; width: 14px; height: 14px; cursor: nesw-resize; }
@media (max-width: 700px) {
  .drag-hint { display: none; }
}
</style>
