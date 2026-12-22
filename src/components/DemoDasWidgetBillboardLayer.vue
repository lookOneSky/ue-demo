<script setup lang="ts">
import { computed, inject, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import summitHtml from '../../public/api/billboards/summit.html?raw'
import trailHtml from '../../public/api/billboards/trail.html?raw'
import cablewayHtml from '../../public/api/billboards/cableway.html?raw'
import visitorsHtml from '../../public/api/billboards/visitors.html?raw'
import weatherHtml from '../../public/api/billboards/weather.html?raw'
import templeHtml from '../../public/api/billboards/temple.html?raw'
import { usePointPicking } from '../utils/usePointPicking'
import { isUESuccess } from '../utils/demoRpc.js'
import { DasPointsTool } from './lib/Tool/DasPointsTool.js'
import { DasWidgetBillboardLayer } from './lib/Layer/DasWidgetBillboardLayer.js'

const presets = [
  { file: 'summit.html', html: summitHtml, name: '天柱峰 · 定位标签', width: 224, height: 88 },
  { file: 'trail.html', html: trailHtml, name: '南岩宫 · 步道指引', width: 340, height: 96 },
  { file: 'cableway.html', html: cablewayHtml, name: '琼台索道 · 排队提示', width: 320, height: 120 },
  { file: 'visitors.html', html: visitorsHtml, name: '武当山 · 景区客流', width: 380, height: 176 },
  { file: 'weather.html', html: weatherHtml, name: '金顶 · 山顶气象', width: 216, height: 252 },
  { file: 'temple.html', html: templeHtml, name: '太和宫 · 景区介绍', width: 440, height: 260 }
]
const preset = shallowRef(presets[0])
const opacity = ref(85)
const customUrl = ref<string>()
const wasmHost = inject('wasmHost', null)
const { isToolActive, changingTool, startTool, stopTool } = usePointPicking()
const layerVisible = ref(true)
const currentLayer = shallowRef<DasWidgetBillboardLayer | null>(null)
const creating = ref(false)
let mounted = true

const billboardParams = ref({
  width: preset.value.width,
  height: preset.value.height,
  autoScale: true,
  depthOffsetRate: 0,
  blendMode: 'Transparent',
  htmlContent: ''
})
const screenOffsetParams = ref({ offsetX: 0, offsetY: 0 })

// UE 需要完整地址，URL 和 HTML 共用同一份静态模板。
const templateUrl = computed(() => wasmHost
  ? `data:text/html;charset=utf-8,${encodeURIComponent(prepareHtml(preset.value.html))}`
  : new URL(`${import.meta.env.BASE_URL}api/billboards/${preset.value.file}?opacity=${opacity.value}`, document.baseURI).href
)
const url = computed({
  get: () => customUrl.value ?? templateUrl.value,
  set: (value: string) => { customUrl.value = value }
})

function prepareHtml(source: string) {
  const doc = new DOMParser().parseFromString(source, 'text/html')
  const backdrop = doc.getElementById('backdrop')
  if (!backdrop) return ''
  doc.querySelector('script[src="./opacity.js"]')?.remove()
  backdrop.setAttribute('opacity', String(opacity.value / 100))
  return `<!DOCTYPE html>\n${doc.documentElement.outerHTML}`
}

watch(opacity, () => {
  billboardParams.value.htmlContent = prepareHtml(billboardParams.value.htmlContent) || billboardParams.value.htmlContent
})

watch(preset, ({ width, height, html }) => {
  Object.assign(billboardParams.value, { width, height, blendMode: 'Transparent', htmlContent: prepareHtml(html) })
  customUrl.value = undefined
}, { immediate: true })

async function createBillboard(useHtml: boolean) {
  if (creating.value || (useHtml ? !billboardParams.value.htmlContent.trim() : !url.value.trim())) return
  creating.value = true
  try {
    const posLLH = await DasPointsTool.getPointPosition()
    if (!mounted || !Array.isArray(posLLH) || posLLH.length < 3) return
    const options = billboardParams.value
    const layer = await DasWidgetBillboardLayer.createInstance({
      param: {
        ...(useHtml ? { fileData: options.htmlContent } : { url: url.value.trim() }),
        width: options.width,
        height: options.height,
        posLLH,
        offsetX: screenOffsetParams.value.offsetX,
        offsetY: screenOffsetParams.value.offsetY,
        autoScale: options.autoScale,
        rate: options.depthOffsetRate,
        blendMode: options.blendMode,
      } as Parameters<DasWidgetBillboardLayer['updateAll']>[0],
    })
    if (!layer?.id || !mounted) return
    currentLayer.value = layer
    layerVisible.value = true
  } finally {
    creating.value = false
  }
}

async function toggleLayerVisibility() {
  const layer = currentLayer.value
  if (!layer) return
  const visible = !layerVisible.value
  const reply = await layer.setVisible(visible)
  if (currentLayer.value === layer && isUESuccess(reply)) {
    layerVisible.value = visible
  }
}

async function deleteLayer() {
  const layer = currentLayer.value
  if (!layer) return
  const reply = await layer.removeInstance(undefined)
  if (currentLayer.value === layer && isUESuccess(reply)) {
    currentLayer.value = null
  }
}

async function getScreenOffset() {
  const layer = currentLayer.value
  if (!layer) return
  const offset = await layer.getScreenOffset()
  if (currentLayer.value === layer && offset?.length >= 2) {
    screenOffsetParams.value = { offsetX: offset[0], offsetY: offset[1] }
  }
}

onBeforeUnmount(() => {
  mounted = false
})
</script>

<template>
  <div>
    <div class="title">Billboard图层控制</div>
    <div class="split_line"></div>

    <div class="billboard-presets">
      <el-form-item label="标牌样式" class="ruihua">
        <el-select v-model="preset" value-key="file" aria-label="标牌样式" style="width: 300px;">
          <el-option v-for="item in presets" :key="item.file" :value="item" :label="`${item.name}　${item.width} × ${item.height}`"></el-option>
        </el-select>
      </el-form-item>
      <div class="billboard-preview">
        <iframe v-if="billboardParams.htmlContent" :srcdoc="billboardParams.htmlContent" title="HTML 标牌预览" sandbox="" tabindex="-1"></iframe>
        <span v-else>暂无预览</span>
      </div>
      <el-form-item label="背景不透明度" class="ruihua">
        <el-slider v-model="opacity" :show-tooltip="false" aria-label="背景不透明度"></el-slider>
        <span class="billboard-opacity">{{ opacity }}%</span>
      </el-form-item>
    </div>

    <!-- 工具状态控制 -->
    <div class="control-group">
      <el-button 
        :type="isToolActive ? 'danger' : 'primary'" 
        :disabled="changingTool" @click="isToolActive ? stopTool() : startTool()"
        style="margin: 10px;">
        {{ isToolActive ? '停止工具' : '启动工具' }}
      </el-button>
      
      <el-button type="success" :disabled="creating || !url.trim()" @click="createBillboard(false)" style="margin: 10px;">
        创建URL Billboard
      </el-button>
      
      <el-button type="success" :disabled="creating || !billboardParams.htmlContent.trim()" @click="createBillboard(true)" style="margin: 10px;">
        创建HTML Billboard
      </el-button>
    </div>
    
    <!-- 图层操作控制 -->
    <div class="layer-control-group">
      <el-button 
        type="primary" 
        :disabled="!currentLayer" @click="currentLayer?.flyToThis()"
        style="margin: 10px;">
        定位图层
      </el-button>
      
      <el-button 
        :type="layerVisible ? 'warning' : 'success'" 
        :disabled="!currentLayer" @click="toggleLayerVisibility"
        style="margin: 10px;">
        {{ layerVisible ? '隐藏图层' : '显示图层' }}
      </el-button>
      
      <el-button 
        type="danger" 
        :disabled="!currentLayer" @click="deleteLayer"
        style="margin: 10px;">
        删除图层
      </el-button>
    </div>

    <!-- 屏幕偏移控制组 -->
    <div class="screen-offset-control-group">
      <div class="section-title">屏幕偏移设置</div>
      
      <el-form-item label="X轴偏移" class="ruihua">
        <el-input-number 
          v-model="screenOffsetParams.offsetX" 
          :min="-1000" 
          :max="1000" 
          style="width: 120px;">
        </el-input-number>
      </el-form-item>
      
      <el-form-item label="Y轴偏移" class="ruihua">
        <el-input-number 
          v-model="screenOffsetParams.offsetY" 
          :min="-1000" 
          :max="1000" 
          style="width: 120px;">
        </el-input-number>
      </el-form-item>
      
      <el-button type="primary" @click="currentLayer?.setScreenOffset(screenOffsetParams.offsetX, screenOffsetParams.offsetY)" style="margin: 10px;">
        设置屏幕偏移
      </el-button>
      
      <el-button type="info" @click="getScreenOffset" style="margin: 10px;">
        获取屏幕偏移
      </el-button>
    </div>

    <!-- Billboard参数设置 -->
    <div class="params-group">
      <el-form-item label="网页URL" class="ruihua">
        <el-input v-model="url" style="width: 300px;"></el-input>
      </el-form-item>
      
      <el-form-item label="HTML内容" class="ruihua">
        <el-input 
          v-model="billboardParams.htmlContent" 
          type="textarea" 
          :rows="3" 
          style="width: 300px;">
        </el-input>
      </el-form-item>
      
      <el-form-item label="宽度" class="ruihua">
        <el-input-number v-model="billboardParams.width" :min="32" :max="2000" style="width: 120px;" @change="currentLayer?.setBillboardSize(billboardParams.width, billboardParams.height)"></el-input-number>
      </el-form-item>

      <el-form-item label="高度" class="ruihua">
        <el-input-number v-model="billboardParams.height" :min="32" :max="2000" style="width: 120px;" @change="currentLayer?.setBillboardSize(billboardParams.width, billboardParams.height)"></el-input-number>
      </el-form-item>
      
      <el-form-item label="自动缩放" class="ruihua">
        <el-switch 
          v-model="billboardParams.autoScale"
          active-text="开启" 
          inactive-text="关闭"
          style="margin-left: 15px;"
          active-color="#E1BB82"
          @change="currentLayer?.setAutoScale(billboardParams.autoScale)">
        </el-switch>
      </el-form-item>
      
      <el-form-item label="深度偏移系数" class="ruihua">
        <el-input-number 
          v-model="billboardParams.depthOffsetRate" 
          :min="0" 
          :max="10" 
          :step="0.1" 
          style="width: 120px;"
          @change="currentLayer?.setDepthOffsetRate(billboardParams.depthOffsetRate)">
        </el-input-number>
      </el-form-item>
      
      <el-form-item label="混合模式" class="ruihua">
        <el-select 
          v-model="billboardParams.blendMode" 
          style="width: 120px;"
          @change="currentLayer?.setBlendMode(billboardParams.blendMode)">
          <el-option label="不透明" value="Opaque"></el-option>
          <el-option label="遮罩" value="Masked"></el-option>
          <el-option label="透明" value="Transparent"></el-option>
        </el-select>
      </el-form-item>
    </div>

    <!-- 工具状态提示 -->
    <div class="status-panel" :class="{ 'active': isToolActive }">
      <p>当前状态: {{ isToolActive ? '工具已激活' : '工具未激活' }}</p>
      <p v-if="isToolActive">您可以在场景中点击添加Billboard</p>
      <p v-if="currentLayer">当前图层ID: {{ currentLayer.id }}</p>
      <p v-if="currentLayer">屏幕偏移: X={{ screenOffsetParams.offsetX }}, Y={{ screenOffsetParams.offsetY }}</p>
    </div>
  </div>
</template>

<style lang="scss" scoped>
.billboard-presets { margin: 15px 0; }
.billboard-preview {
  height: 174px;
  margin-bottom: 12px;
  padding: 12px;
  border-radius: 6px;
  display: grid;
  place-items: center;
  color: var(--panel-text);
  background: repeating-conic-gradient(#e7edf3 0 25%, #f8fafc 0 50%) 0 0 / 24px 24px;

  iframe { width: 100%; height: 100%; border: none; pointer-events: none; }
}
.billboard-presets .el-slider { flex: 1; min-width: 100px; }
.billboard-opacity { width: 54px; text-align: right; }

.control-group, .params-group, .layer-control-group, .screen-offset-control-group {
  margin: 15px 0;
}

.screen-offset-control-group {
  padding: 15px;
  border: 1px solid rgba(225, 187, 130, 0.3);
  border-radius: 5px;
  background: rgba(225, 187, 130, 0.05);
}

.section-title {
  font-size: 16px;
  color: #e1bb82;
  font-weight: bold;
  margin-bottom: 10px;
  border-bottom: 1px solid rgba(225, 187, 130, 0.3);
  padding-bottom: 5px;
}

.status-panel {
  padding: 10px;
  margin: 10px;
  border-radius: 5px;
  background: rgba(225, 187, 130, 0.1);
  color: #e1bb82;
  
  &.active {
    background: rgba(225, 187, 130, 0.2);
  }
}
</style>
