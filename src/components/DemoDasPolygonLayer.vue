<script setup lang="ts">
import { computed, inject, onBeforeUnmount, reactive, ref, shallowRef, watch } from 'vue'
import { DasPolygonLayer } from './lib/Layer/DasPolygonLayer.js'
import { DasGroupLayer } from './lib/Layer/DasGroupLayer.js'
import { DasPointEditTool } from './lib/Tool/DasPointEditTool.js'
import { isUESuccess, requestUE } from '../utils/demoRpc.js'
import { buildProjectRelativePath, getProjectRootPath } from '../utils/projectPath'
import ColorPicker from './ColorPicker.vue'
import type { ColorTuple } from '../utils/color.js'

interface PolygonStyle {
  color: ColorTuple
  enableDepthTest: boolean
  lightIntensity: number
  enableCustomMaterial: boolean
  texturePath: string
  unitUV2World: number
  bandUVScale: number
  bandRotateAngle: number
  bandTextureStripWidthRatio: number
}

function createLayerStyle(source: Partial<PolygonStyle> = {}): PolygonStyle {
  const color = Array.isArray(source.color) && source.color.length >= 4
    ? source.color
    : [1.0, 1.0, 1.0, 1.0]
  return {
    color: [color[0], color[1], color[2], color[3]],
    enableDepthTest: source.enableDepthTest ?? true,
    lightIntensity: source.lightIntensity ?? 1.5,
    enableCustomMaterial: source.enableCustomMaterial ?? true,
    texturePath: source.texturePath ?? buildProjectRelativePath('Image', 'Volume.png'),
    unitUV2World: source.unitUV2World ?? 100,
    bandUVScale: source.bandUVScale ?? 100,
    bandRotateAngle: source.bandRotateAngle ?? 0,
    bandTextureStripWidthRatio: source.bandTextureStripWidthRatio ?? 0.1,
  }
}

const getShareData = inject<(key: string) => unknown>('getShareData')!
const setShareData = inject<(key: string, value: unknown) => void>('setShareData')!
const ready = computed(() => Boolean(getShareData('viewerReady')))
const lastLayerId = computed({
  get: () => (getShareData('lastPolygonLayerId') as string | undefined) || '',
  set: (id: string) => setShareData('lastPolygonLayerId', id),
})
const savedDrafts = getShareData('polygonLayerDrafts') as Map<string, PolygonStyle> | undefined
const drafts = savedDrafts ?? reactive(new Map<string, PolygonStyle>())
if (!savedDrafts) setShareData('polygonLayerDrafts', drafts)

const style = ref<PolygonStyle>(createLayerStyle())
const layers = shallowRef<DasPolygonLayer[]>([])
const currentLayer = computed(() => layers.value.find(layer => layer.id === lastLayerId.value))
const editing = ref(false)
const editingLayerId = ref('')
const busy = ref(false)
const status = ref('')
let revision = 0

const materialModeLabel = computed(() =>
  style.value.enableCustomMaterial ? 'Band 材质模式' : '图片纹理模式'
)

async function run(operation: () => unknown) {
  if (!ready.value) return
  status.value = ''
  try {
    await operation()
  } catch (error) {
    status.value = error instanceof Error ? error.message : String(error)
  }
}

function buildLayerConfig(source = style.value) {
  const config: Record<string, any> = {
    color: [...source.color],
    enableDepthTest: source.enableDepthTest,
    lightIntensity: source.lightIntensity,
    enableCustomMaterial: source.enableCustomMaterial,
  }
  if (source.enableCustomMaterial) {
    config.bandUVScale = source.bandUVScale
    config.bandRotateAngle = source.bandRotateAngle
    config.bandTextureStripWidthRatio = source.bandTextureStripWidthRatio
  } else {
    if (source.texturePath) config.texturePath = source.texturePath
    config.unitUV2World = source.unitUV2World
  }
  return config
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
    const snapshot = createLayerStyle(style.value)
    const layer = await DasPolygonLayer.createInstance({ param: buildLayerConfig(snapshot) })
    if (!layer?.id) throw new Error('UE 未返回新建的多边形图层 ID。')
    drafts.set(layer.id, snapshot)
    if (request !== revision) return
    layers.value = [...layers.value.filter(item => item.id !== layer.id), layer]
    lastLayerId.value = layer.id
    status.value = `已创建多边形图层 ${layer.id}，点击“编辑点位”可在视口中添加或修改顶点。`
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
    const found: Array<DasPolygonLayer | null> = await Promise.all(children.map(async (child: any) => {
      if (child.getClassName() !== 'DasPolygonLayer' && await child.requestClassName() !== 'DasPolygonLayer') return null
      const layer = new DasPolygonLayer()
      layer.id = child.id
      return layer
    }))
    if (request !== revision) return
    layers.value = found.filter((item): item is DasPolygonLayer => Boolean(item))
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
    const copied = await DasPolygonLayer.createInstance({ param: all })
    if (!copied?.id) throw new Error('UE 复制多边形图层失败。')
    drafts.set(copied.id, createLayerStyle({ ...style.value, ...all }))
    if (request !== revision) return
    layers.value = [...layers.value.filter(item => item.id !== copied.id), copied]
    lastLayerId.value = copied.id
    status.value = `已复制生成多边形图层 ${copied.id}`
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
    const all = await layer.getAll() as Partial<PolygonStyle>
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
    if (!isUESuccess(await layer.removeInstance(undefined))) throw new Error('UE 删除多边形图层失败。')
    drafts.delete(layer.id)
    if (request !== revision) return
    layers.value = layers.value.filter(item => item.id !== layer.id)
    lastLayerId.value = layers.value[0]?.id || ''
    status.value = `已删除多边形图层 ${layer.id}`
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
const applyDepthTest = () => currentLayer.value?.setDepthTest(style.value.enableDepthTest)
const applyLightIntensity = () => currentLayer.value?.setLightIntensity(style.value.lightIntensity)

async function applyEnableCustomMaterial() {
  if (!currentLayer.value) return
  await currentLayer.value.setEnableCustomMaterial(style.value.enableCustomMaterial)
  status.value = style.value.enableCustomMaterial ? '已切换到 Band 材质模式。' : '已切换到图片纹理模式。'
}

async function applyTexture() {
  if (!currentLayer.value) return
  if (style.value.enableCustomMaterial) {
    status.value = '请先关闭自定义材质，再应用图片。'
    return
  }
  if (!style.value.texturePath.trim()) {
    status.value = '图片路径为空，请先输入纹理路径。'
    return
  }
  await currentLayer.value.setTexture(style.value.texturePath)
  status.value = `已应用图片: ${style.value.texturePath}`
}

async function applyUnitUV2World() {
  if (!currentLayer.value) return
  if (style.value.enableCustomMaterial) {
    status.value = '请先关闭自定义材质，再设置 UV 世界长度。'
    return
  }
  await currentLayer.value.setUnitUV2World(style.value.unitUV2World)
}

function applyBandMaterial() {
  if (!currentLayer.value || !style.value.enableCustomMaterial) return
  return currentLayer.value.UpdateBandMaterial({
    bandUVScale: style.value.bandUVScale,
    bandRotateAngle: style.value.bandRotateAngle,
    bandTextureStripWidthRatio: style.value.bandTextureStripWidthRatio,
  })
}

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
      <el-select v-if="layers.length" v-model="lastLayerId" :disabled="busy" aria-label="选择多边形图层"
        @change="run(handleLayerChange)">
        <el-option v-for="layer in layers" :key="layer.id" :label="String(layer.id)" :value="layer.id" />
      </el-select>
      <p v-else class="hint">{{ !ready ? '连接 UE 后可创建或查看场景中的多边形图层。' :
        busy ? '正在读取多边形图层…' : '当前没有多边形图层。先点击“创建图层”，再点击“编辑点位”在视口中绘制或调整顶点。' }}</p>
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
        <ColorPicker v-model="style.color" format="tuple" aria-label="多边形颜色" @change="run(applyColor)" />
      </el-form-item>
      <el-form-item label="深度测试">
        <el-switch v-model="style.enableDepthTest" @change="run(applyDepthTest)" />
      </el-form-item>
      <el-form-item label="光照强度">
        <el-input-number v-model="style.lightIntensity" :step="0.1" @change="run(applyLightIntensity)" />
      </el-form-item>
      <el-form-item label="自定义材质">
        <el-switch v-model="style.enableCustomMaterial" @change="run(applyEnableCustomMaterial)" />
        <span class="mode-label">{{ materialModeLabel }}</span>
      </el-form-item>

      <template v-if="style.enableCustomMaterial">
        <el-form-item label="Band UV Scale">
          <el-input-number v-model="style.bandUVScale" :step="1" @change="run(applyBandMaterial)" />
        </el-form-item>
        <el-form-item label="Band Rotate">
          <el-input-number v-model="style.bandRotateAngle" :step="0.1" @change="run(applyBandMaterial)" />
        </el-form-item>
        <el-form-item label="Band Strip Ratio">
          <el-input-number v-model="style.bandTextureStripWidthRatio" :step="0.01" @change="run(applyBandMaterial)" />
        </el-form-item>
      </template>

      <template v-else>
        <p class="hint">项目根目录：{{ getProjectRootPath() }}（100cm 对应 UV 0~1）</p>
        <el-form-item label="图片纹理路径">
          <el-input v-model="style.texturePath" class="path-input" placeholder="本地路径或 http(s)://URL" />
          <el-button @click="run(applyTexture)">应用图片</el-button>
        </el-form-item>
        <el-form-item label="UV世界长度(cm)">
          <el-input-number v-model="style.unitUV2World" :step="10" @change="run(applyUnitUV2World)" />
        </el-form-item>
      </template>

      <el-button @click="run(applyAll)">批量应用图层样式</el-button>
    </el-form>
  </div>
</template>

<style scoped>
.path-input { width: 240px; }
.mode-label { margin-left: 8px; }
</style>
