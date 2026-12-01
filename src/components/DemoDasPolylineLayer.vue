<script setup lang="ts">
import { computed, inject, onBeforeUnmount, reactive, ref, shallowRef, watch } from 'vue'
import { DasPolylineLayer } from './lib/Layer/DasPolylineLayer.js'
import { DasGroupLayer } from './lib/Layer/DasGroupLayer.js'
import { DasPointEditTool } from './lib/Tool/DasPointEditTool.js'
import { isUESuccess, requestUE } from '../utils/demoRpc.js'

interface PolylineStyle {
  color: [number, number, number, number]
  thickness: number
  enableDepthTest: boolean
  enableSpline: boolean
  interpolateCount: number
  depthOffset: number
  enableHalo: boolean
  haloWidth: number
  haloIntensity: number
  brightness: number
}

function createLayerStyle(source: Partial<PolylineStyle> = {}): PolylineStyle {
  const color = source.color ?? [1, 0, 0, 1]
  return {
    color: [color[0], color[1], color[2], color[3]],
    thickness: source.thickness ?? 3,
    enableDepthTest: source.enableDepthTest ?? true,
    enableSpline: source.enableSpline ?? false,
    interpolateCount: source.interpolateCount ?? 10,
    depthOffset: source.depthOffset ?? 0.1,
    enableHalo: source.enableHalo ?? false,
    haloWidth: source.haloWidth ?? 20,
    haloIntensity: source.haloIntensity ?? 0.2,
    brightness: source.brightness ?? 1,
  }
}

const getShareData = inject<(key: string) => unknown>('getShareData')!
const setShareData = inject<(key: string, value: unknown) => void>('setShareData')!
const ready = computed(() => Boolean(getShareData('viewerReady')))
const lastLayerId = computed({
  get: () => (getShareData('lastPolylineLayerId') as string | undefined) || '',
  set: (id: string) => setShareData('lastPolylineLayerId', id),
})
const savedDrafts = getShareData('polylineLayerDrafts') as Map<string, PolylineStyle> | undefined
const drafts = savedDrafts ?? reactive(new Map<string, PolylineStyle>())
if (!savedDrafts) setShareData('polylineLayerDrafts', drafts)

const style = ref<PolylineStyle>(createLayerStyle())
const layers = shallowRef<DasPolylineLayer[]>([])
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

function buildLayerConfig(source = style.value): PolylineStyle {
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

async function createLayer() {
  const request = ++revision
  busy.value = true
  try {
    if (editing.value) {
      await requestUE(DasPointEditTool.className, 'finishTool')
      if (request !== revision) return
      editing.value = false
      editingLayerId.value = ''
    }
    const param = buildLayerConfig()
    const layer = await DasPolylineLayer.createInstance({ param })
    if (!layer?.id) throw new Error('UE 未返回新建的多段线图层 ID。')
    drafts.set(layer.id, createLayerStyle(param))
    if (request !== revision) return
    layers.value = [...layers.value.filter(item => item.id !== layer.id), layer]
    lastLayerId.value = layer.id
    status.value = `已创建多段线图层 ${layer.id}，点击“编辑点位”可在视口中添加或修改折点。`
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
    const found: Array<DasPolylineLayer | null> = await Promise.all(children.map(async (child: any) => {
      if (child.getClassName() !== 'DasPolylineLayer' && await child.requestClassName() !== 'DasPolylineLayer') return null
      const layer = new DasPolylineLayer()
      layer.id = child.id
      return layer
    }))
    if (request !== revision) return
    layers.value = found.filter((item): item is DasPolylineLayer => Boolean(item))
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

async function deleteLayer() {
  const layer = currentLayer.value
  if (!layer) return
  const request = ++revision
  busy.value = true
  try {
    if (editing.value) {
      await requestUE(DasPointEditTool.className, 'finishTool')
      if (request !== revision) return
      editing.value = false
      editingLayerId.value = ''
    }
    if (!isUESuccess(await layer.removeInstance(undefined))) throw new Error('UE 删除多段线图层失败。')
    drafts.delete(layer.id)
    if (request !== revision) return
    layers.value = layers.value.filter(item => item.id !== layer.id)
    lastLayerId.value = layers.value[0]?.id || ''
    status.value = `已删除多段线图层 ${layer.id}`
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
  color: () => currentLayer.value?.setColor([...style.value.color]),
  thickness: () => currentLayer.value?.setThickness(style.value.thickness),
  depth: () => currentLayer.value?.setDepthTest(style.value.enableDepthTest),
  offset: () => currentLayer.value?.setDepthOffset(style.value.depthOffset),
  brightness: () => currentLayer.value?.setBrightness(style.value.brightness),
  spline() {
    if (!currentLayer.value) return
    const { enableSpline, interpolateCount } = style.value
    return currentLayer.value.setSplinePoint({ enableSpline, interpolateCount })
  },
  async halo() {
    const layer = currentLayer.value
    if (!layer) return
    const { enableHalo, haloWidth, haloIntensity } = style.value
    const request = revision
    await layer.setHalo({ enableHalo, haloWidth, haloIntensity })
    if (enableHalo && request === revision && currentLayer.value === layer) {
      style.value.brightness = 50
      await layer.setBrightness(50)
    }
  },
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
      <el-select v-if="layers.length" v-model="lastLayerId" :disabled="busy" aria-label="选择多段线图层"
        @change="run(handleLayerChange)">
        <el-option v-for="layer in layers" :key="layer.id" :label="String(layer.id)" :value="layer.id" />
      </el-select>
      <p v-else class="hint">{{ !ready ? '连接 UE 后可创建或查看场景中的多段线图层。' :
        busy ? '正在读取多段线图层…' : '当前没有多段线图层。先点击“创建图层”，再点击“编辑点位”在视口中绘制或调整折点。' }}</p>
      <el-button type="primary" :disabled="!ready || busy" @click="run(createLayer)">创建图层</el-button>
      <el-button :disabled="!ready || busy" @click="run(refreshLayers)">刷新图层</el-button>
    </section>

    <section class="control-section">
      <h4>点位编辑与图层操作</h4>
      <p class="hint">使用 DasPointEditTool 在视口中点击添加、拖动或删除当前图层的折点。</p>
      <el-button :type="editing ? 'warning' : 'primary'" :disabled="!ready || busy || (!currentLayer && !editing)"
        @click="run(toggleEditPoints)">{{ editing ? '停止编辑' : '编辑点位' }}</el-button>
      <el-button :disabled="!currentLayer || busy" @click="run(locateLayer)">定位</el-button>
      <el-button :disabled="!currentLayer || busy" @click="run(() => showLayer(true))">显示</el-button>
      <el-button :disabled="!currentLayer || busy" @click="run(() => showLayer(false))">隐藏</el-button>
      <el-button :disabled="!currentLayer || busy" type="danger" @click="run(deleteLayer)">删除图层</el-button>
    </section>

    <p v-if="status" class="status-panel" role="status">{{ status }}</p>

    <el-form class="control-section" :disabled="!currentLayer || busy">
      <h4>图层属性</h4>
      <el-form-item label="线条颜色">
        <el-input-number v-for="(channel, index) in ['R', 'G', 'B', 'A']" :key="channel"
          v-model="style.color[index]" :aria-label="channel" :min="0" :max="1" :step="0.1" :controls="false" />
        <el-button @click="run(apply.color)">应用颜色</el-button>
      </el-form-item>
      <el-form-item label="线条粗细">
        <el-input-number v-model="style.thickness" :min="0.1" :max="20" :step="0.1" @change="run(apply.thickness)" />
      </el-form-item>
      <el-form-item label="深度测试">
        <el-switch v-model="style.enableDepthTest" @change="run(apply.depth)" />
      </el-form-item>
      <el-form-item label="样条插值">
        <el-switch v-model="style.enableSpline" @change="run(apply.spline)" />
      </el-form-item>
      <el-form-item v-if="style.enableSpline" label="插值数量">
        <el-input-number v-model="style.interpolateCount" :min="5" :max="50" @change="run(apply.spline)" />
      </el-form-item>
      <el-form-item label="深度偏移">
        <el-input-number v-model="style.depthOffset" :min="0" :max="1" :step="0.01" @change="run(apply.offset)" />
      </el-form-item>
      <el-form-item label="光晕">
        <el-switch v-model="style.enableHalo" @change="run(apply.halo)" />
      </el-form-item>
      <template v-if="style.enableHalo">
        <el-form-item label="光晕宽度">
          <el-input-number v-model="style.haloWidth" :min="1" :max="20" :step="0.5" @change="run(apply.halo)" />
        </el-form-item>
        <el-form-item label="光晕强度">
          <el-input-number v-model="style.haloIntensity" :min="0" :max="2" :step="0.1" @change="run(apply.halo)" />
        </el-form-item>
      </template>
      <el-form-item label="亮度">
        <el-input-number v-model="style.brightness" :min="0.1" :max="100" :step="0.5" @change="run(apply.brightness)" />
      </el-form-item>
      <el-button @click="run(apply.all)">批量应用图层样式</el-button>
    </el-form>
  </div>
</template>

<style scoped>
.el-input-number.is-without-controls { width: 60px; }
</style>
