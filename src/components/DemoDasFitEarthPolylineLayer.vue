<script setup lang="ts">
import { computed, inject, onBeforeUnmount, reactive, ref, shallowRef, watch } from 'vue'
import { DasFitEarthPolylineLayer } from './lib/Layer/DasFitEarthPolylineLayer.js'
import { DasGroupLayer } from './lib/Layer/DasGroupLayer.js'
import { DasPointEditTool } from './lib/Tool/DasPointEditTool.js'
import { isUESuccess, requestUE } from '../utils/demoRpc.js'
import ColorPicker from './ColorPicker.vue'
import type { ColorTuple } from '../utils/color.js'

// 示例点集：金顶铜象保护范围 [经度, 纬度, 高度]
const SAMPLE_POINTS = [
  [103.337151896034, 29.523159878842304, 3035.0542068477885],
  [103.337133519302, 29.523249009267268, 3027.2817611709343],
  [103.336830523414, 29.523207859386098, 3025.2534151063965],
  [103.336062567942, 29.523116162815267, 3025.038838386202],
  [103.33605785852603, 29.52314247293882, 3025.7403850584988],
  [103.335841338057, 29.523113047434673, 3026.0670185093627],
  [103.33585427540999, 29.523038048835204, 3026.042580606735],
  [103.335805009558, 29.52303155847437, 3025.76959132966],
  [103.335886327943, 29.522563322032095, 3026.096820832462],
  [103.33583079463, 29.522555620872005, 3026.0527133953815],
  [103.33585166409699, 29.522437032651364, 3026.0515213029203],
  [103.33572372635199, 29.522419877252283, 3026.0682106042545],
  [103.33573286167498, 29.52236740544707, 3026.066422468236],
  [103.335790923373, 29.5223749866364, 3026.0491371161775],
  [103.335828520853, 29.522150416894984, 3026.0854959500502],
  [103.33631523793902, 29.52221343731778, 3025.0722169888377],
  [103.336296819808, 29.5223125142829, 3025.3392457990335],
  [103.336744223496, 29.522374948911, 3029.6820402183425],
  [103.336675885448, 29.5227681092971, 3033.6523056025603],
  [103.336876587671, 29.5227970313398, 3033.5950851444477],
  [103.336867792442, 29.522851868313893, 3035.0953340557835],
  [103.33691399319699, 29.522855084828105, 3040.3256416363124],
  [103.336926554631, 29.5228189414616, 3040.277361870115],
  [103.33696287519201, 29.522828067572608, 3040.307164192596],
  [103.33696821049402, 29.522810729164235, 3040.4675006869707],
  [103.336984792293, 29.52281435140969, 3040.169477463247],
  [103.33705791143, 29.522600642099675, 3040.1390790984183],
  [103.33707973753302, 29.522590537779745, 3040.3208732600165],
  [103.337268066345, 29.522645031134687, 3040.0538444569947],
  [103.337253505655, 29.522695476728494, 3040.1581525799893],
  [103.337269031373, 29.522701915611012, 3040.2344465247597],
  [103.337254999363, 29.52273235830466, 3040.1760339738894],
  [103.337241723143, 29.522746384474384, 3040.1533842105764],
  [103.337226266792, 29.522803547749685, 3040.2946472184994],
  [103.337234112166, 29.52281962748411, 3040.252923965833],
  [103.337230006182, 29.52283640459296, 3040.0925874717404],
  [103.337216137004, 29.522848031434272, 3040.1903390891234],
  [103.337192361234, 29.52288711749078, 3040.1593446749316],
  [103.33719332161898, 29.5229058037594, 3036.98241710671],
  [103.337200710629, 29.5229384446142, 3036.759495734355],
  [103.337188434838, 29.522980348977793, 3036.6575717930186],
  [103.337192780894, 29.52300877534008, 3036.4882946051453],
  [103.33721719584798, 29.523028608766587, 3036.5353822733514],
  [103.337206814777, 29.523041897229085, 3036.5747213367385],
  [103.33718663961, 29.5230498394646, 3036.6212129594587],
  [103.337182761295, 29.523069708219086, 3036.5312099468365],
  [103.33716894405, 29.523067858511098, 3036.587834356846],
  [103.337151896034, 29.523159878842304, 3035.0542068477885],
]

interface FitEarthPolylineStyle {
  name: string
  color: ColorTuple
  thickness: number
  fixScreen: boolean
  fitEarth: boolean
  fitEarthHeight: number
  breathGlow: boolean
  glowMin: number
  glowMax: number
  breathSpeed: number
}

function createLayerStyle(source: Partial<FitEarthPolylineStyle> = {}): FitEarthPolylineStyle {
  const color = Array.isArray(source.color) && source.color.length >= 4
    ? source.color
    : [0.018, 0.16, 0.095, 1]
  return {
    name: source.name ?? '贴地折线',
    color: [color[0], color[1], color[2], color[3]],
    thickness: source.thickness ?? 40.0,
    fixScreen: source.fixScreen ?? false,
    fitEarth: source.fitEarth ?? true,
    fitEarthHeight: source.fitEarthHeight ?? 20000.0,
    breathGlow: source.breathGlow ?? true,
    glowMin: source.glowMin ?? 1.0,
    glowMax: source.glowMax ?? 50.0,
    breathSpeed: source.breathSpeed ?? 0.5,
  }
}

const getShareData = inject<(key: string) => unknown>('getShareData')!
const setShareData = inject<(key: string, value: unknown) => void>('setShareData')!
const ready = computed(() => Boolean(getShareData('viewerReady')))
const lastLayerId = computed({
  get: () => (getShareData('lastFitEarthPolylineLayerId') as string | undefined) || '',
  set: (id: string) => setShareData('lastFitEarthPolylineLayerId', id),
})
const savedDrafts = getShareData('fitEarthPolylineLayerDrafts') as Map<string, FitEarthPolylineStyle> | undefined
const drafts = savedDrafts ?? reactive(new Map<string, FitEarthPolylineStyle>())
if (!savedDrafts) setShareData('fitEarthPolylineLayerDrafts', drafts)

const style = ref<FitEarthPolylineStyle>(createLayerStyle())
const layers = shallowRef<DasFitEarthPolylineLayer[]>([])
const currentLayer = computed(() => layers.value.find(layer => layer.id === lastLayerId.value))
const editing = ref(false)
const editingLayerId = ref('')
const busy = ref(false)
const status = ref('')
let revision = 0

async function run(operation: () => unknown) {
  if (!ready.value) return
  status.value = ''
  try {
    await operation()
  } catch (error) {
    status.value = error instanceof Error ? error.message : String(error)
  }
}

function buildLayerConfig(source = style.value): FitEarthPolylineStyle {
  return createLayerStyle(source)
}

watch(currentLayer, layer => {
  if (!layer) {
    style.value = createLayerStyle()
    return
  }
  if (!drafts.has(layer.id)) drafts.set(layer.id, createLayerStyle())
  style.value = drafts.get(layer.id)!
}, { flush: 'sync' })

async function finishEditingIfActive(request: number) {
  if (!editing.value) return true
  await requestUE(DasPointEditTool.className, 'finishTool')
  if (request !== revision) return false
  editing.value = false
  editingLayerId.value = ''
  return true
}

async function createLayer() {
  const request = ++revision
  busy.value = true
  try {
    if (!await finishEditingIfActive(request)) return
    const param = buildLayerConfig()
    const layer = await DasFitEarthPolylineLayer.createInstance({ param })
    if (!layer?.id) throw new Error('UE 未返回新建的贴地折线图层 ID。')
    drafts.set(layer.id, createLayerStyle(param))
    if (request !== revision) return
    layers.value = [...layers.value.filter(item => item.id !== layer.id), layer]
    lastLayerId.value = layer.id
    status.value = `已创建贴地折线图层 ${layer.id}，点击“编辑点位”可在视口中添加或修改折点。`
  } finally {
    if (request === revision) busy.value = false
  }
}

async function createSampleLayer() {
  const request = ++revision
  busy.value = true
  try {
    if (!await finishEditingIfActive(request)) return
    const config = buildLayerConfig()
    const layer = await DasFitEarthPolylineLayer.createInstance({
      param: { ...config, points: SAMPLE_POINTS },
    })
    if (!layer?.id) throw new Error('UE 未返回示例贴地折线图层 ID。')
    drafts.set(layer.id, createLayerStyle(config))
    if (request !== revision) return
    layers.value = [...layers.value.filter(item => item.id !== layer.id), layer]
    lastLayerId.value = layer.id
    await layer.flyToThis()
    if (request !== revision) return
    status.value = `已使用示例数据创建贴地折线图层 ${layer.id}，可点击“编辑点位”继续调整折点。`
  } finally {
    if (request === revision) busy.value = false
  }
}

async function startEditPoints() {
  const layer = currentLayer.value
  if (!layer) return
  const request = ++revision
  busy.value = true
  try {
    await requestUE(DasPointEditTool.className, 'editLayer', { layer: layer.writeObjectInfo() })
    await requestUE(DasPointEditTool.className, 'setToCurrent')
    if (request !== revision) return
    editing.value = true
    editingLayerId.value = layer.id
    status.value = `正在编辑图层 ${layer.id} 的点位，请在视口中点击添加或调整折点。`
  } finally {
    if (request === revision) busy.value = false
  }
}

async function stopEditPoints() {
  const request = ++revision
  busy.value = true
  try {
    await requestUE(DasPointEditTool.className, 'finishTool')
    if (request !== revision) return
    editing.value = false
    editingLayerId.value = ''
    status.value = '已停止点位编辑。'
  } finally {
    if (request === revision) busy.value = false
  }
}

function toggleEditPoints() {
  return editing.value ? stopEditPoints() : startEditPoints()
}

async function refreshLayers() {
  const request = ++revision
  busy.value = true
  try {
    const root = await DasGroupLayer.getRoot() as DasGroupLayer | null
    if (request !== revision || !root?.id) return
    const children = await root.getAllLayer()
    if (request !== revision) return
    const found: Array<DasFitEarthPolylineLayer | null> = await Promise.all(children.map(async (child: any) => {
      if (child.getClassName() !== 'DasFitEarthPolylineLayer' && await child.requestClassName() !== 'DasFitEarthPolylineLayer') return null
      const layer = new DasFitEarthPolylineLayer()
      layer.id = child.id
      return layer
    }))
    if (request !== revision) return
    layers.value = found.filter((item): item is DasFitEarthPolylineLayer => Boolean(item))
    if (editing.value && !layers.value.some(item => item.id === editingLayerId.value)) {
      await requestUE(DasPointEditTool.className, 'finishTool').catch(() => {})
      if (request !== revision) return
      editing.value = false
      editingLayerId.value = ''
    }
    if (!currentLayer.value) lastLayerId.value = layers.value[0]?.id || ''
  } finally {
    if (request === revision) busy.value = false
  }
}

async function handleLayerChange() {
  if (!editing.value) return
  await stopEditPoints()
}

async function copyLayer() {
  const layer = currentLayer.value
  if (!layer) return
  const request = ++revision
  busy.value = true
  try {
    if (!await finishEditingIfActive(request)) return
    const all = await layer.getAll() as Record<string, any>
    if (request !== revision) return
    const copied = await DasFitEarthPolylineLayer.createInstance({ param: all })
    if (!copied?.id) throw new Error('UE 复制贴地折线图层失败。')
    drafts.set(copied.id, createLayerStyle({ ...all, name: style.value.name }))
    if (request !== revision) return
    layers.value = [...layers.value.filter(item => item.id !== copied.id), copied]
    lastLayerId.value = copied.id
    status.value = `已复制生成贴地折线图层 ${copied.id}`
  } finally {
    if (request === revision) busy.value = false
  }
}

async function loadFromLayer() {
  const layer = currentLayer.value
  if (!layer) return
  const request = ++revision
  busy.value = true
  try {
    const all = await layer.getAll() as Partial<FitEarthPolylineStyle>
    if (request !== revision || currentLayer.value !== layer) return
    const next = createLayerStyle({ ...style.value, ...all })
    drafts.set(layer.id, next)
    style.value = drafts.get(layer.id)!
    status.value = `已读取图层 ${layer.id} 的属性。`
  } finally {
    if (request === revision) busy.value = false
  }
}

async function deleteLayer() {
  const layer = currentLayer.value
  if (!layer) return
  const request = ++revision
  busy.value = true
  try {
    if (!await finishEditingIfActive(request)) return
    if (!isUESuccess(await layer.removeInstance(undefined))) throw new Error('UE 删除贴地折线图层失败。')
    drafts.delete(layer.id)
    if (request !== revision) return
    layers.value = layers.value.filter(item => item.id !== layer.id)
    lastLayerId.value = layers.value[0]?.id || ''
    status.value = `已删除贴地折线图层 ${layer.id}`
  } finally {
    if (request === revision) busy.value = false
  }
}

function locateLayer() {
  return currentLayer.value?.flyToThis()
}

function showLayer(visible: boolean) {
  return currentLayer.value?.setVisible(visible)
}

const apply = {
  name: () => currentLayer.value?.setName(style.value.name),
  color: () => currentLayer.value?.setColor([...style.value.color]),
  thickness: () => currentLayer.value?.setThickness(style.value.thickness, style.value.fixScreen),
  fixScreen: () => currentLayer.value?.setFixScreen(style.value.fixScreen),
  fitEarth: () => currentLayer.value?.setFitEarth(style.value.fitEarth),
  fitEarthHeight: () => currentLayer.value?.setFitEarthHeight(style.value.fitEarthHeight),
  breathGlow: () => currentLayer.value?.setBreathGlow(
    style.value.breathGlow,
    style.value.glowMin,
    style.value.glowMax,
    style.value.breathSpeed
  ),
  all: () => currentLayer.value?.updateAll(buildLayerConfig()),
}

watch(ready, connected => {
  if (connected) {
    void run(refreshLayers)
  } else {
    revision++
    layers.value = []
    editing.value = false
    editingLayerId.value = ''
    busy.value = false
  }
}, { immediate: true })

onBeforeUnmount(() => {
  revision++
  if (editing.value && ready.value) {
    void requestUE(DasPointEditTool.className, 'finishTool').catch(console.error)
  }
})
</script>

<template>
  <div>
    <section class="control-section">
      <h4>创建与选择图层</h4>
      <el-select v-if="layers.length" v-model="lastLayerId" :disabled="busy" aria-label="选择贴地折线图层"
        @change="run(handleLayerChange)">
        <el-option v-for="layer in layers" :key="layer.id" :label="String(layer.id)" :value="layer.id" />
      </el-select>
      <p v-else class="hint">{{ !ready ? '连接 UE 后可创建或查看场景中的贴地折线图层。' :
        busy ? '正在读取贴地折线图层…' : '当前没有贴地折线图层。先点击“创建图层”，再点击“编辑点位”在视口中绘制或调整折点。' }}</p>
      <el-button type="primary" :disabled="!ready || busy" @click="run(createLayer)">创建图层</el-button>
      <el-button :disabled="!ready || busy" @click="run(createSampleLayer)">示例数据创建</el-button>
      <el-button :disabled="!ready || busy" @click="run(refreshLayers)">刷新图层</el-button>
    </section>

    <section class="control-section">
      <h4>点位编辑与图层操作</h4>
      <p class="hint">使用 DasPointEditTool 在视口中点击添加、拖动或删除当前图层的折点。</p>
      <el-button :type="editing ? 'warning' : 'primary'" :disabled="!ready || busy || (!currentLayer && !editing)"
        @click="run(toggleEditPoints)">{{ editing ? '停止编辑' : '编辑点位' }}</el-button>
      <el-button :disabled="!currentLayer || busy" @click="run(locateLayer)">定位</el-button>
      <el-button :disabled="!currentLayer || busy" @click="run(copyLayer)">复制图层</el-button>
      <el-button :disabled="!currentLayer || busy" @click="run(loadFromLayer)">读取属性</el-button>
      <el-button :disabled="!currentLayer || busy" @click="run(() => showLayer(true))">显示</el-button>
      <el-button :disabled="!currentLayer || busy" @click="run(() => showLayer(false))">隐藏</el-button>
      <el-button :disabled="!currentLayer || busy" type="danger" @click="run(deleteLayer)">删除图层</el-button>
    </section>

    <p v-if="status" class="status-panel" role="status">{{ status }}</p>

    <el-form class="control-section" :disabled="!currentLayer || busy">
      <h4>图层属性</h4>
      <el-form-item label="图层名称">
        <el-input v-model="style.name" class="name-input" placeholder="输入图层名称" />
        <el-button @click="run(apply.name)">应用名称</el-button>
      </el-form-item>
      <el-form-item label="颜色 RGBA">
        <ColorPicker v-model="style.color" format="tuple" aria-label="贴地折线颜色" @change="run(apply.color)" />
      </el-form-item>
      <el-form-item label="线宽">
        <el-input-number v-model="style.thickness" :step="1" @change="run(apply.thickness)" />
        <span class="unit-label">{{ style.fixScreen ? '像素' : '米' }}</span>
      </el-form-item>
      <el-form-item label="屏幕固定">
        <el-switch v-model="style.fixScreen" @change="run(apply.fixScreen)" />
      </el-form-item>
      <el-form-item label="是否贴地">
        <el-switch v-model="style.fitEarth" @change="run(apply.fitEarth)" />
      </el-form-item>
      <el-form-item label="贴地高度(m)">
        <el-input-number v-model="style.fitEarthHeight" :step="100" @change="run(apply.fitEarthHeight)" />
      </el-form-item>
      <el-form-item label="呼吸发光">
        <el-switch v-model="style.breathGlow" @change="run(apply.breathGlow)" />
      </el-form-item>
      <template v-if="style.breathGlow">
        <el-form-item label="最暗强度">
          <el-input-number v-model="style.glowMin" :step="0.5" @change="run(apply.breathGlow)" />
        </el-form-item>
        <el-form-item label="最亮强度">
          <el-input-number v-model="style.glowMax" :step="1" @change="run(apply.breathGlow)" />
        </el-form-item>
        <el-form-item label="呼吸频率(Hz)">
          <el-input-number v-model="style.breathSpeed" :step="0.1" @change="run(apply.breathGlow)" />
        </el-form-item>
      </template>
      <el-button @click="run(apply.all)">批量应用图层样式</el-button>
    </el-form>
  </div>
</template>

<style scoped>
.name-input { width: 180px; }
.unit-label { margin-left: 8px; }
</style>
