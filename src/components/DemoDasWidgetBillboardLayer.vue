<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { DasGroupLayer } from './lib/Layer/DasGroupLayer.js'
import { DasWidgetBillboardLayer } from './lib/Layer/DasWidgetBillboardLayer.js'
import { DasPointsTool } from './lib/Tool/DasPointsTool.js'

const presets = [
  { file: 'summit.html', name: '天柱峰 · 定位标签', width: 224, height: 88 },
  { file: 'trail.html', name: '南岩宫 · 步道指引', width: 340, height: 96 },
  { file: 'cableway.html', name: '琼台索道 · 排队提示', width: 320, height: 120 },
  { file: 'visitors.html', name: '武当山 · 景区客流', width: 380, height: 176 },
  { file: 'weather.html', name: '金顶 · 山顶气象', width: 216, height: 252 },
  { file: 'temple.html', name: '太和宫 · 景区介绍', width: 440, height: 260 }
]
const preset = shallowRef(presets[0])
const opacity = ref(85)
const customUrl = ref<string>()
const htmlContent = ref('')
const templateState = ref<'loading' | 'ready' | 'error'>('loading')
const isToolActive = ref(false)
const layerVisible = ref(true)
const currentLayer = shallowRef<DasWidgetBillboardLayer | null>(null)
const billboardParams = ref({
  width: preset.value.width,
  height: preset.value.height,
  autoScale: true,
  depthOffsetRate: undefined as number | undefined,
  blendMode: 'Transparent'
})
const screenOffsetParams = ref({ offsetX: 0, offsetY: 0 })

// UE 需要完整地址，静态模板随 Vite 的发布目录一起部署。
const templateUrl = computed(() => new URL(
  `${import.meta.env.BASE_URL}api/billboards/${preset.value.file}`, document.baseURI
).href)
const url = computed({
  get: () => customUrl.value ?? `${templateUrl.value}?opacity=${opacity.value}`,
  set: (value: string) => { customUrl.value = value }
})

// HTML 模式直接发送完整文档，不依赖 UE 访问静态服务器。
const prepareHtml = (source: string) => {
  const doc = new DOMParser().parseFromString(source, 'text/html')
  const backdrop = doc.getElementById('backdrop')
  if (!backdrop) return ''
  doc.querySelector('script[src="./opacity.js"]')?.remove()
  backdrop.setAttribute('opacity', String(opacity.value / 100))
  return `<!DOCTYPE html>\n${doc.documentElement.outerHTML}`
}

watch(opacity, () => {
  // 自定义 HTML 没有预设的背景组时保留原文。
  htmlContent.value = prepareHtml(htmlContent.value) || htmlContent.value
})

watch(preset, async ({ width, height }, _, onCleanup) => {
  Object.assign(billboardParams.value, { width, height, blendMode: 'Transparent' })
  customUrl.value = undefined
  htmlContent.value = ''
  templateState.value = 'loading'
  const controller = new AbortController()
  onCleanup(() => controller.abort())
  try {
    const response = await fetch(templateUrl.value, { signal: controller.signal })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const html = prepareHtml(await response.text())
    // 兼容静态服务器将不存在的文件回退到应用首页的情况。
    if (!html) throw new Error('未找到标牌背景')
    htmlContent.value = html
    templateState.value = 'ready'
  } catch (error) {
    if (controller.signal.aborted) return
    templateState.value = 'error'
    console.error('标牌模板加载失败', error)
  }
}, { immediate: true })

const toggleTool = async () => {
  if (isToolActive.value) {
    await DasPointsTool.finishTool(() => { isToolActive.value = false })
  } else {
    await DasPointsTool.setToCurrent()
    isToolActive.value = true
  }
}

const createBillboard = async (mode: 'url' | 'html') => {
  const { width, height, blendMode, autoScale, depthOffsetRate } = billboardParams.value
  const { offsetX, offsetY } = screenOffsetParams.value
  const source = mode === 'url' ? { url: url.value.trim() } : { fileData: htmlContent.value }
  try {
    const { posLLH }: { posLLH?: number[] } = await DasPointsTool.getAll()
    if (!posLLH || posLLH.length < 3) {
      ElMessage.warning('请先在场景中选取标牌位置')
      return
    }
    const result = await DasWidgetBillboardLayer.createInstance({
      param: { ...source, width, height, blendMode, offsetX, offsetY, posLLH }
    })
    if (!result) throw new Error('未返回标牌图层')
    currentLayer.value = result
    await result.setScreenOffset(offsetX, offsetY)
    await result.setBillboardSize(width, height)
    await result.setAutoScale(autoScale)
    if (depthOffsetRate != null) await result.setDepthOffsetRate(depthOffsetRate)
  } catch (error) {
    console.error('创建标牌失败', error)
    ElMessage.error('创建标牌失败，请检查场景连接和选点')
  }
}

const updateBillboardSize = () => {
  const { width, height } = billboardParams.value
  currentLayer.value?.setBillboardSize(width, height)
}

const setScreenOffset = () => {
  const { offsetX, offsetY } = screenOffsetParams.value
  currentLayer.value?.setScreenOffset(offsetX, offsetY)
}

const getScreenOffset = async () => {
  if (!currentLayer.value) return
  const [offsetX, offsetY] = await currentLayer.value.getScreenOffset()
  screenOffsetParams.value = { offsetX, offsetY }
}

const getRootLayer = (): Promise<DasGroupLayer | null> => DasGroupLayer.getRoot()

const toggleLayerVisibility = async () => {
  const root = await getRootLayer()
  if (!root) return
  await root.setVisible(!layerVisible.value)
  layerVisible.value = !layerVisible.value
}

const deleteLayer = async () => {
  const root = await getRootLayer()
  if (!root) return
  await root.removeAllLayer()
  currentLayer.value = null
}
</script>

<template>
  <div class="billboard">
    <div class="toolbar">
      <el-button :type="isToolActive ? 'danger' : 'primary'" @click="toggleTool">
        {{ isToolActive ? '停止点工具' : '启动点工具' }}
      </el-button>
      <span>{{ isToolActive ? '点击场景选取标牌位置' : '启动后在场景中选点，再创建标牌' }}</span>
    </div>

    <el-form label-width="96px" label-position="left">
      <el-form-item label="标牌样式">
        <el-select v-model="preset" value-key="file" aria-label="标牌样式">
          <el-option
            v-for="item in presets" :key="item.file" :value="item"
            :label="`${item.name}　${item.width} × ${item.height}`"
          />
        </el-select>
      </el-form-item>

      <div class="preview">
        <iframe v-if="htmlContent" :srcdoc="htmlContent" title="HTML 标牌预览" sandbox="" tabindex="-1" />
        <span v-else-if="templateState === 'error'">模板加载失败，请检查发布目录或切换样式</span>
        <span v-else>{{ templateState === 'loading' ? '正在加载模板…' : '暂无预览' }}</span>
      </div>

      <el-form-item label="背景不透明度">
        <el-slider v-model="opacity" :show-tooltip="false" aria-label="背景不透明度" />
        <span class="percent">{{ opacity }}%</span>
      </el-form-item>
      <el-form-item label="宽 × 高">
        <el-input-number v-model="billboardParams.width" :min="32" :max="2000" aria-label="宽度" @change="updateBillboardSize" />
        <span class="times">×</span>
        <el-input-number v-model="billboardParams.height" :min="32" :max="2000" aria-label="高度" @change="updateBillboardSize" />
      </el-form-item>
      <div class="actions">
        <el-button type="primary" :disabled="!url.trim() || (!customUrl && templateState !== 'ready')" @click="createBillboard('url')">
          创建 URL 标牌
        </el-button>
        <el-button type="success" :disabled="!htmlContent.trim()" @click="createBillboard('html')">创建 HTML 标牌</el-button>
      </div>

      <details>
        <summary>编辑 URL 和 HTML 源码</summary>
        <el-form-item label="网页 URL">
          <el-input v-model="url" aria-label="网页 URL" />
        </el-form-item>
        <el-form-item label="HTML 内容">
          <el-input v-model="htmlContent" type="textarea" :rows="5" :disabled="templateState === 'loading'" aria-label="HTML 内容" />
        </el-form-item>
      </details>

      <h4>图层控制</h4>
      <div class="actions">
        <el-button type="primary" :disabled="!currentLayer" @click="currentLayer?.flyToThis()">定位标牌</el-button>
        <el-button :type="layerVisible ? 'warning' : 'success'" @click="toggleLayerVisibility">
          {{ layerVisible ? '隐藏全部图层' : '显示全部图层' }}
        </el-button>
        <el-button type="danger" @click="deleteLayer">删除全部图层</el-button>
      </div>
      <p v-if="currentLayer">当前标牌 ID　{{ currentLayer.id }}</p>
      <el-form-item label="混合模式">
        <el-select v-model="billboardParams.blendMode" @change="currentLayer?.setBlendMode($event)">
          <el-option label="不透明" value="Opaque" />
          <el-option label="遮罩" value="Masked" />
          <el-option label="透明" value="Transparent" />
        </el-select>
      </el-form-item>
      <el-form-item label="自动缩放">
        <el-switch v-model="billboardParams.autoScale" active-text="开启" inactive-text="关闭" @change="currentLayer?.setAutoScale($event)" />
      </el-form-item>
      <el-form-item label="深度偏移系数">
        <el-input-number v-model="billboardParams.depthOffsetRate" :min="0" :max="10" :step="0.1" @change="currentLayer?.setDepthOffsetRate($event)" />
      </el-form-item>

      <h4>屏幕偏移</h4>
      <el-form-item label="X 轴 / Y 轴">
        <el-input-number v-model="screenOffsetParams.offsetX" :min="-1000" :max="1000" aria-label="X 轴偏移" />
        <span class="times">/</span>
        <el-input-number v-model="screenOffsetParams.offsetY" :min="-1000" :max="1000" aria-label="Y 轴偏移" />
      </el-form-item>
      <div class="actions">
        <el-button type="primary" :disabled="!currentLayer" @click="setScreenOffset">设置屏幕偏移</el-button>
        <el-button type="info" :disabled="!currentLayer" @click="getScreenOffset">获取屏幕偏移</el-button>
      </div>
    </el-form>
  </div>
</template>

<style lang="scss" scoped>
.billboard {
  color: #f3e7d6;
  text-align: left;
  font-family: "Microsoft YaHei", sans-serif;
  font-size: 14px;

  :deep(.el-form-item__label) { color: inherit; }
  .el-form-item { margin-bottom: 12px; }
  .el-input-number { flex: 1; min-width: 112px; }
  .el-slider { flex: 1; }
  .percent { width: 54px; text-align: right; }
  .times { margin: 0 10px; }
}

.toolbar, .actions {
  display: flex;
  align-items: center;
  margin-bottom: 14px;
  gap: 12px;

  .el-button { flex: 1; margin: 0; }
}

.toolbar {
  font-size: 13px;
  color: #d4c9b8;
  .el-button { flex: none; }
}

.preview {
  height: 174px;
  margin-bottom: 12px;
  padding: 12px;
  border-radius: 6px;
  display: grid;
  place-items: center;
  background: repeating-conic-gradient(#464744 0 25%, #3d3e3b 0 50%) 0 0 / 24px 24px;

  iframe {
    width: 100%;
    height: 100%;
    border: none;
    pointer-events: none;
  }
}

summary, h4 {
  color: #e1bb82;
  font-size: 15px;
  margin: 0 0 14px;
}

summary { cursor: pointer; }
h4 { padding-top: 14px; border-top: 1px solid rgba(225, 187, 130, .3); }
p { overflow-wrap: anywhere; }
</style>
