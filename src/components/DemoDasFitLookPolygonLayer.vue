<script setup lang="ts">
import { computed, inject, onBeforeUnmount, reactive, ref, shallowRef, watch } from 'vue'
import { DasFitLookPolygonLayer } from './lib/Layer/DasFitLookPolygonLayer.js'
import { DasGroupLayer } from './lib/Layer/DasGroupLayer.js'
import { DasPointEditTool } from './lib/Tool/DasPointEditTool.js'
import { isUESuccess, requestUE } from '../utils/demoRpc.js'
import ColorPicker from './ColorPicker.vue'
import type { ColorTuple } from '../utils/color.js'

interface FitLookPolygonStyle {
  color: ColorTuple
  fitLook: boolean
  lookHeight: number
  backDistanceOnFitLook: number
  useCameraCalNormal: boolean
  texturePath: string
  unitUV2World: number
}

function createLayerStyle(source: Partial<FitLookPolygonStyle> = {}): FitLookPolygonStyle {
  const color = Array.isArray(source.color) && source.color.length >= 4
    ? source.color
    : [1.0, 1.0, 1.0, 1.0]
  return {
    color: [color[0], color[1], color[2], color[3]],
    fitLook: source.fitLook ?? false,
    lookHeight: source.lookHeight ?? 2.0,
    backDistanceOnFitLook: source.backDistanceOnFitLook ?? 2.0,
    useCameraCalNormal: source.useCameraCalNormal ?? true,
    texturePath: source.texturePath ?? 'D:\\data\\texture\\Volume.png',
    unitUV2World: source.unitUV2World ?? 100.0,
  }
}

const getShareData = inject<(key: string) => unknown>('getShareData')!
const setShareData = inject<(key: string, value: unknown) => void>('setShareData')!
const ready = computed(() => Boolean(getShareData('viewerReady')))
const lastLayerId = computed({
  get: () => (getShareData('lastFitLookPolygonLayerId') as string | undefined) || '',
  set: (id: string) => setShareData('lastFitLookPolygonLayerId', id),
})
const savedDrafts = getShareData('fitLookPolygonLayerDrafts') as Map<string, FitLookPolygonStyle> | undefined
const drafts = savedDrafts ?? reactive(new Map<string, FitLookPolygonStyle>())
if (!savedDrafts) setShareData('fitLookPolygonLayerDrafts', drafts)

const style = ref<FitLookPolygonStyle>(createLayerStyle())
const layers = shallowRef<DasFitLookPolygonLayer[]>([])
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

function buildLayerConfig(source = style.value): FitLookPolygonStyle {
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
    const layer = await DasFitLookPolygonLayer.createInstance({ param })
    if (!layer?.id) throw new Error('UE 未返回新建的立面多边形图层 ID。')
    drafts.set(layer.id, createLayerStyle(param))
    if (request !== revision) return
    layers.value = [...layers.value.filter(item => item.id !== layer.id), layer]
    lastLayerId.value = layer.id
    status.value = `已创建立面多边形图层 ${layer.id}，点击“编辑点位”可在视口中添加或修改顶点。`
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
    await layer.setUseCameraCalNormal(style.value.useCameraCalNormal)
    await requestUE(DasPointEditTool.className, 'editLayer', { layer: layer.writeObjectInfo() })
    await requestUE(DasPointEditTool.className, 'setToCurrent')
    if (request !== revision) return
    editing.value = true
    editingLayerId.value = layer.id
    status.value = `正在编辑图层 ${layer.id} 的点位，请在视口中点击添加或调整顶点。`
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
    const found: Array<DasFitLookPolygonLayer | null> = await Promise.all(children.map(async (child: any) => {
      if (child.getClassName() !== 'DasFitLookPolygonLayer' && await child.requestClassName() !== 'DasFitLookPolygonLayer') return null
      const layer = new DasFitLookPolygonLayer()
      layer.id = child.id
      return layer
    }))
    if (request !== revision) return
    layers.value = found.filter((item): item is DasFitLookPolygonLayer => Boolean(item))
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
    const copied = await DasFitLookPolygonLayer.createInstance({ param: all })
    if (!copied?.id) throw new Error('UE 复制立面多边形图层失败。')
    drafts.set(copied.id, createLayerStyle({ ...style.value, ...all }))
    if (request !== revision) return
    layers.value = [...layers.value.filter(item => item.id !== copied.id), copied]
    lastLayerId.value = copied.id
    status.value = `已复制生成立面多边形图层 ${copied.id}`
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
    const all = await layer.getAll() as Partial<FitLookPolygonStyle>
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
    if (!isUESuccess(await layer.removeInstance(undefined))) throw new Error('UE 删除立面多边形图层失败。')
    drafts.delete(layer.id)
    if (request !== revision) return
    layers.value = layers.value.filter(item => item.id !== layer.id)
    lastLayerId.value = layers.value[0]?.id || ''
    status.value = `已删除立面多边形图层 ${layer.id}`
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

const applyColor = () => currentLayer.value?.setColor([...style.value.color])
const applyFitLook = () => currentLayer.value?.setFitLook(style.value.fitLook)
const applyLookHeight = () => currentLayer.value?.setLookHeight(style.value.lookHeight)
const applyBackDistance = () => currentLayer.value?.setBackDistanceOnFitLook(style.value.backDistanceOnFitLook)
const applyUseCameraCalNormal = () => currentLayer.value?.setUseCameraCalNormal(style.value.useCameraCalNormal)
const applyTexture = () => currentLayer.value?.setTexture(style.value.texturePath)
const applyUnitUV2World = () => currentLayer.value?.setUnitUV2World(style.value.unitUV2World)
const applyAll = () => currentLayer.value?.updateAll(buildLayerConfig())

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
      <el-select v-if="layers.length" v-model="lastLayerId" :disabled="busy" aria-label="选择立面多边形图层"
        @change="run(handleLayerChange)">
        <el-option v-for="layer in layers" :key="layer.id" :label="String(layer.id)" :value="layer.id" />
      </el-select>
      <p v-else class="hint">{{ !ready ? '连接 UE 后可创建或查看场景中的立面多边形图层。' :
        busy ? '正在读取立面多边形图层…' : '当前没有立面多边形图层。先点击“创建图层”，再点击“编辑点位”在视口中绘制或调整顶点。' }}</p>
      <el-button type="primary" :disabled="!ready || busy" @click="run(createLayer)">创建图层</el-button>
      <el-button :disabled="!ready || busy" @click="run(refreshLayers)">刷新图层</el-button>
    </section>

    <section class="control-section">
      <h4>点位编辑与图层操作</h4>
      <p class="hint">使用 DasPointEditTool 在视口中点击添加、拖动或删除当前图层的顶点。</p>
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
      <el-form-item label="颜色 RGBA">
        <ColorPicker v-model="style.color" format="tuple" aria-label="立面多边形颜色" @change="run(applyColor)" />
      </el-form-item>
      <el-form-item label="立面贴附">
        <el-switch v-model="style.fitLook" @change="run(applyFitLook)" />
      </el-form-item>
      <el-form-item label="立面厚度(m)">
        <el-input-number v-model="style.lookHeight" :step="0.5" @change="run(applyLookHeight)" />
      </el-form-item>
      <el-form-item label="后撤距离(m)">
        <el-input-number v-model="style.backDistanceOnFitLook" :step="0.5" @change="run(applyBackDistance)" />
      </el-form-item>
      <el-form-item label="相机校准法线">
        <el-switch v-model="style.useCameraCalNormal" @change="run(applyUseCameraCalNormal)" />
      </el-form-item>
      <el-form-item label="纹理路径">
        <el-input v-model="style.texturePath" class="path-input" placeholder="本地路径或 http(s)://URL" />
        <el-button @click="run(applyTexture)">应用</el-button>
      </el-form-item>
      <el-form-item label="UV世界长度(cm)">
        <el-input-number v-model="style.unitUV2World" :step="10" @change="run(applyUnitUV2World)" />
      </el-form-item>
      <el-button @click="run(applyAll)">批量应用图层样式</el-button>
    </el-form>
  </div>
</template>

<style scoped>
.path-input { width: 240px; }
</style>
