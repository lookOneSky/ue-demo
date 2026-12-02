<script setup lang="ts">
import { computed, inject, onBeforeUnmount, reactive, ref, shallowRef, watch } from 'vue'
import { DasSpline } from './lib/Layer/DasSplineLayer.js'
import { DasGroupLayer } from './lib/Layer/DasGroupLayer.js'
import { DasPointEditTool } from './lib/Tool/DasPointEditTool.js'
import { isUESuccess, requestUE } from '../utils/demoRpc.js'

const SPLINE_CONFIGS = [
  {
    name: '神道',
    meshName: 'Shendao',
    defaultWidth: 500,
  },
]

interface SplineStyle {
  meshName: string
  lineWidth: number
}

function createLayerStyle(source: Partial<SplineStyle> = {}): SplineStyle {
  return {
    meshName: source.meshName ?? SPLINE_CONFIGS[0].meshName,
    lineWidth: source.lineWidth ?? SPLINE_CONFIGS[0].defaultWidth,
  }
}

const getShareData = inject<(key: string) => unknown>('getShareData')!
const setShareData = inject<(key: string, value: unknown) => void>('setShareData')!
const ready = computed(() => Boolean(getShareData('viewerReady')))
const lastLayerId = computed({
  get: () => (getShareData('lastSplineLayerId') as string | undefined) || '',
  set: (id: string) => setShareData('lastSplineLayerId', id),
})
const savedDrafts = getShareData('splineLayerDrafts') as Map<string, SplineStyle> | undefined
const drafts = savedDrafts ?? reactive(new Map<string, SplineStyle>())
if (!savedDrafts) setShareData('splineLayerDrafts', drafts)

const style = ref<SplineStyle>(createLayerStyle())
const layers = shallowRef<DasSpline[]>([])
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

function buildLayerConfig(source = style.value): SplineStyle {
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
    const layer = await DasSpline.createInstance({ param: { ...param, points: [] } })
    if (!layer?.id) throw new Error('UE 未返回新建的样条线图层 ID。')
    drafts.set(layer.id, createLayerStyle(param))
    if (request !== revision) return
    layers.value = [...layers.value.filter(item => item.id !== layer.id), layer]
    lastLayerId.value = layer.id
    status.value = `已创建样条线图层 ${layer.id}，点击“编辑点位”可在视口中添加或修改样条点。`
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
    status.value = `正在编辑图层 ${layer.id} 的点位，请在视口中点击添加或调整样条点。`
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
    const found: Array<DasSpline | null> = await Promise.all(children.map(async (child: any) => {
      if (child.getClassName() !== 'DasSplineLayer' && await child.requestClassName() !== 'DasSplineLayer') return null
      const layer = new DasSpline()
      layer.id = child.id
      return layer
    }))
    if (request !== revision) return
    layers.value = found.filter((item): item is DasSpline => Boolean(item))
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

async function loadFromLayer() {
  const layer = currentLayer.value
  if (!layer) return
  const request = ++revision
  busy.value = true
  try {
    const all = await layer.getAll() as Partial<SplineStyle>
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
    if (!isUESuccess(await layer.removeInstance(undefined))) throw new Error('UE 删除样条线图层失败。')
    drafts.delete(layer.id)
    if (request !== revision) return
    layers.value = layers.value.filter(item => item.id !== layer.id)
    lastLayerId.value = layers.value[0]?.id || ''
    status.value = `已删除样条线图层 ${layer.id}`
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
  async meshName() {
    const preset = SPLINE_CONFIGS.find(item => item.meshName === style.value.meshName)
    if (preset) style.value.lineWidth = preset.defaultWidth
    if (!currentLayer.value) return
    await currentLayer.value.setMeshName(style.value.meshName)
    if (preset) await currentLayer.value.setLineWidth(style.value.lineWidth)
  },
  lineWidth: () => currentLayer.value?.setLineWidth(style.value.lineWidth),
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
      <el-select v-if="layers.length" v-model="lastLayerId" :disabled="busy" aria-label="选择样条线图层"
        @change="run(handleLayerChange)">
        <el-option v-for="layer in layers" :key="layer.id" :label="String(layer.id)" :value="layer.id" />
      </el-select>
      <p v-else class="hint">{{ !ready ? '连接 UE 后可创建或查看场景中的样条线图层。' :
        busy ? '正在读取样条线图层…' : '当前没有样条线图层。先点击“创建图层”，再点击“编辑点位”在视口中绘制或调整样条点。' }}</p>
      <el-button type="primary" :disabled="!ready || busy" @click="run(createLayer)">创建图层</el-button>
      <el-button :disabled="!ready || busy" @click="run(refreshLayers)">刷新图层</el-button>
    </section>

    <section class="control-section">
      <h4>点位编辑与图层操作</h4>
      <p class="hint">使用 DasPointEditTool 在视口中点击添加、拖动或删除当前图层的样条点。</p>
      <el-button :type="editing ? 'warning' : 'primary'" :disabled="!ready || busy || (!currentLayer && !editing)"
        @click="run(toggleEditPoints)">{{ editing ? '停止编辑' : '编辑点位' }}</el-button>
      <el-button :disabled="!currentLayer || busy" @click="run(locateLayer)">定位</el-button>
      <el-button :disabled="!currentLayer || busy" @click="run(loadFromLayer)">读取属性</el-button>
      <el-button :disabled="!currentLayer || busy" @click="run(() => showLayer(true))">显示</el-button>
      <el-button :disabled="!currentLayer || busy" @click="run(() => showLayer(false))">隐藏</el-button>
      <el-button :disabled="!currentLayer || busy" type="danger" @click="run(deleteLayer)">删除图层</el-button>
    </section>

    <p v-if="status" class="status-panel" role="status">{{ status }}</p>

    <el-form class="control-section" :disabled="!currentLayer || busy">
      <h4>图层属性</h4>
      <el-form-item label="样条线类型">
        <el-select v-model="style.meshName" aria-label="选择样条线类型" @change="run(apply.meshName)">
          <el-option v-for="config in SPLINE_CONFIGS" :key="config.meshName" :label="config.name"
            :value="config.meshName" />
        </el-select>
      </el-form-item>
      <el-form-item label="线宽度(cm)">
        <el-input-number v-model="style.lineWidth" :step="10" @change="run(apply.lineWidth)" />
      </el-form-item>
      <el-form-item label="网格名称">
        <el-input :model-value="style.meshName" readonly class="mesh-input" />
      </el-form-item>
      <el-button @click="run(apply.all)">批量应用图层样式</el-button>
    </el-form>
  </div>
</template>

<style scoped>
.mesh-input { width: 200px; }
</style>
