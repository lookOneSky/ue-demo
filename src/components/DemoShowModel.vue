<script setup lang="ts">
import { inject, ref, onMounted } from 'vue'
import { ShowModel } from '../utils/showModelSettings'
import ColorPicker from './ColorPicker.vue'
import type { ColorObject } from '../utils/color.js'

// 模式状态
const isWhiteModelEnabled = ref(false)
const isWireframeEnabled = ref(false)
const isTwoSideEnabled = ref(false)
const isUnlightEnabled = ref(false)
const isGenerateNormalEnabled = ref(false)
const isPostProcessEnabled = ref(false)

// 法线反转值（0-1）
const normalInverse = ref(0)

// 颜色状态（UE 0-1 RGBA）
const pureColor = ref<ColorObject>({ r: 1, g: 1, b: 1, a: 1 })

// 加载状态
const isLoadingWhiteModel = ref(false)
const isLoadingWireframe = ref(false)
const isLoadingTwoSide = ref(false)
const isLoadingUnlight = ref(false)
const isLoadingGenerateNormal = ref(false)
const isLoadingPostProcess = ref(false)
const isLoadingNormalInverse = ref(false)
const isLoadingColor = ref(false)

// 切换白膜模式
const toggleWhiteModel = async (newState: boolean) => {
  if (isLoadingWhiteModel.value) return

  isLoadingWhiteModel.value = true
  try {
    await ShowModel.SetWhiteModelEnable(newState)
    isWhiteModelEnabled.value = newState
    console.log('白膜模式已', newState ? '启用' : '禁用')
  } catch (error) {
    console.error('切换白膜模式失败:', error)
  } finally {
    isLoadingWhiteModel.value = false
  }
}

// 切换线框模式
const toggleWireframe = async (newState: boolean) => {
  if (isLoadingWireframe.value) return

  isLoadingWireframe.value = true
  try {
    await ShowModel.SetWireframeEnable(newState)
    isWireframeEnabled.value = newState
    console.log('线框模式已', newState ? '启用' : '禁用')
  } catch (error) {
    console.error('切换线框模式失败:', error)
  } finally {
    isLoadingWireframe.value = false
  }
}

// 切换双面材质模式
const toggleTwoSide = async (newState: boolean) => {
  if (isLoadingTwoSide.value) return

  isLoadingTwoSide.value = true
  try {
    await ShowModel.SetTwoSideEnable(newState)
    isTwoSideEnabled.value = newState
    console.log('双面材质已', newState ? '启用' : '禁用')
  } catch (error) {
    console.error('切换双面材质失败:', error)
  } finally {
    isLoadingTwoSide.value = false
  }
}

// 切换Unlight材质模式
const toggleUnlight = async (newState: boolean) => {
  if (isLoadingUnlight.value) return

  isLoadingUnlight.value = true
  try {
    await ShowModel.SetUnlightEnable(newState)
    isUnlightEnabled.value = newState
    console.log('Unlight材质已', newState ? '启用' : '禁用')
  } catch (error) {
    console.error('切换Unlight材质失败:', error)
  } finally {
    isLoadingUnlight.value = false
  }
}

// 切换平滑法线
const toggleGenerateNormal = async (newState: boolean) => {
  if (isLoadingGenerateNormal.value) return

  isLoadingGenerateNormal.value = true
  try {
    await ShowModel.SetGenerateNormal(newState)
    isGenerateNormalEnabled.value = newState
    console.log('平滑法线已', newState ? '启用' : '禁用')
  } catch (error) {
    console.error('切换平滑法线失败:', error)
  } finally {
    isLoadingGenerateNormal.value = false
  }
}

// 切换后处理
const togglePostProcess = async (newState: boolean) => {
  if (isLoadingPostProcess.value) return

  isLoadingPostProcess.value = true
  try {
    await ShowModel.SetPostProcessEnable(newState)
    isPostProcessEnabled.value = newState
    console.log('后处理已', newState ? '启用' : '禁用')
  } catch (error) {
    console.error('切换后处理失败:', error)
  } finally {
    isLoadingPostProcess.value = false
  }
}

// 设置法线反转
const applyNormalInverse = async (value: number) => {
  if (isLoadingNormalInverse.value) return

  isLoadingNormalInverse.value = true
  try {
    await ShowModel.SetNormalInverse(value)
    console.log('法线反转已设置:', value)
  } catch (error) {
    console.error('设置法线反转失败:', error)
  } finally {
    isLoadingNormalInverse.value = false
  }
}

// 应用纯色
const applyPureColor = async () => {
  if (isLoadingColor.value) return

  isLoadingColor.value = true
  try {
    const ueColor = { ...pureColor.value }
    await ShowModel.SetPureColor(ueColor)
    console.log('纯色已应用:', ueColor)
  } catch (error) {
    console.error('应用纯色失败:', error)
  } finally {
    isLoadingColor.value = false
  }
}

// 颜色预设
const colorPresets: Array<{ name: string; color: ColorObject }> = [
  { name: '白色', color: { r: 1, g: 1, b: 1, a: 1 } },
  { name: '灰色', color: { r: 0.5, g: 0.5, b: 0.5, a: 1 } },
  { name: '黑色', color: { r: 0, g: 0, b: 0, a: 1 } },
  { name: '红色', color: { r: 1, g: 0, b: 0, a: 1 } },
  { name: '绿色', color: { r: 0, g: 1, b: 0, a: 1 } },
  { name: '蓝色', color: { r: 0, g: 0, b: 1, a: 1 } }
]

// 应用预设颜色
const applyPreset = async (preset: typeof colorPresets[0]) => {
  pureColor.value = { ...preset.color }
  await applyPureColor()
}

// 初始化时从 UE 同步当前显示模式状态
const getShareData = inject<(key: string) => unknown>('getShareData')!
onMounted(async () => {
  if (!getShareData('viewerReady')) return
  const [white, wireframe, twoSide, unlight, normals, postProcess, inverse] = await Promise.all([
    ShowModel.IsWhiteModelEnable(), ShowModel.IsWireframeEnable(), ShowModel.IsTwoSideEnable(),
    ShowModel.IsUnlightEnable(), ShowModel.IsGenerateNormal(), ShowModel.IsPostProcessEnable(),
    ShowModel.GetNormalInverse(),
  ])
  isWhiteModelEnabled.value = !!white.bEnable
  isWireframeEnabled.value = !!wireframe.bEnable
  isTwoSideEnabled.value = !!twoSide.bEnable
  isUnlightEnabled.value = !!unlight.bEnable
  isGenerateNormalEnabled.value = !!normals.bEnable
  isPostProcessEnabled.value = !!postProcess.bEnable
  normalInverse.value = inverse.normalInverse ?? 0
})
</script>

<template>
  <div>
    <div class="title">模型显示模式</div>
    <div class="split_line"></div>

    <!-- 模式控制区域 -->
    <div class="control-panel">
      <div class="panel-header">
        <h3>🎨 显示模式控制</h3>
      </div>

      <div class="mode-controls">
        <div class="mode-item">
          <div class="mode-label">
            <span>白膜模式</span>
            <span class="status-badge" :class="{ 'enabled': isWhiteModelEnabled }">
              {{ isWhiteModelEnabled ? '✓ 已启用' : '✗ 已禁用' }}
            </span>
          </div>
          <el-switch
            :model-value="isWhiteModelEnabled"
            :loading="isLoadingWhiteModel"
            @change="toggleWhiteModel"
          />
        </div>

        <div class="mode-item">
          <div class="mode-label">
            <span>线框模式</span>
            <span class="status-badge" :class="{ 'enabled': isWireframeEnabled }">
              {{ isWireframeEnabled ? '✓ 已启用' : '✗ 已禁用' }}
            </span>
          </div>
          <el-switch
            :model-value="isWireframeEnabled"
            :loading="isLoadingWireframe"
            @change="toggleWireframe"
          />
        </div>

        <div class="mode-item">
          <div class="mode-label">
            <span>双面材质</span>
            <span class="status-badge" :class="{ 'enabled': isTwoSideEnabled }">
              {{ isTwoSideEnabled ? '✓ 已启用' : '✗ 已禁用' }}
            </span>
          </div>
          <el-switch
            :model-value="isTwoSideEnabled"
            :loading="isLoadingTwoSide"
            @change="toggleTwoSide"
          />
        </div>

        <div class="mode-item">
          <div class="mode-label">
            <span>Unlight材质</span>
            <span class="status-badge" :class="{ 'enabled': isUnlightEnabled }">
              {{ isUnlightEnabled ? '✓ 已启用' : '✗ 已禁用' }}
            </span>
          </div>
          <el-switch
            :model-value="isUnlightEnabled"
            :loading="isLoadingUnlight"
            @change="toggleUnlight"
          />
        </div>

        <div class="mode-item">
          <div class="mode-label">
            <span>平滑法线</span>
            <span class="status-badge" :class="{ 'enabled': isGenerateNormalEnabled }">
              {{ isGenerateNormalEnabled ? '✓ 已启用' : '✗ 已禁用' }}
            </span>
          </div>
          <el-switch
            :model-value="isGenerateNormalEnabled"
            :loading="isLoadingGenerateNormal"
            @change="toggleGenerateNormal"
          />
        </div>

        <div class="mode-item">
          <div class="mode-label">
            <span>后处理</span>
            <span class="status-badge" :class="{ 'enabled': isPostProcessEnabled }">
              {{ isPostProcessEnabled ? '✓ 已启用' : '✗ 已禁用' }}
            </span>
          </div>
          <el-switch
            :model-value="isPostProcessEnabled"
            :loading="isLoadingPostProcess"
            @change="togglePostProcess"
          />
        </div>

        <div class="mode-item">
          <div class="mode-label">
            <span>法线反转</span>
            <span class="status-badge" :class="{ 'enabled': normalInverse > 0 }">
              {{ normalInverse.toFixed(2) }}
            </span>
          </div>
          <el-slider
            v-model="normalInverse"
            :min="0"
            :max="1"
            :step="0.01"
            class="inverse-slider"
            @change="applyNormalInverse"
          />
        </div>
      </div>
    </div>

    <!-- 颜色选择器区域 -->
    <div class="control-panel">
      <div class="panel-header">
        <h3>🎨 纯色设置</h3>
      </div>

      <div class="color-controls">
        <div class="color-picker-row">
          <ColorPicker
            v-model="pureColor"
            format="object"
            :disabled="isLoadingColor"
            aria-label="模型纯色"
            @change="applyPureColor"
          />
          <el-button
            type="primary"
            :loading="isLoadingColor"
            @click="applyPureColor"
          >
            应用颜色
          </el-button>
        </div>

        <div class="preset-buttons">
          <el-button
            v-for="preset in colorPresets"
            :key="preset.name"
            size="small"
            :loading="isLoadingColor"
            @click="applyPreset(preset)"
          >
            {{ preset.name }}
          </el-button>
        </div>
      </div>
    </div>

    <!-- 功能说明区域 -->
    <div class="info-panel">
      <div class="panel-header">
        <h3>📖 功能说明</h3>
      </div>
      <div class="info-content">
        <ul>
          <li><strong>白膜模式：</strong>将场景模型显示为纯白色，用于查看模型结构</li>
          <li><strong>线框模式：</strong>以线框方式显示模型，用于查看模型拓扑</li>
          <li><strong>双面材质：</strong>模型背面同样渲染，用于查看单面片模型的内部</li>
          <li><strong>Unlight材质：</strong>模型不受光照影响，直接显示自身颜色</li>
          <li><strong>平滑法线：</strong>为 3DTiles 模型生成平滑法线，改善光照渐变效果</li>
          <li><strong>后处理：</strong>关闭后等同控制台 showflag.PostProcessing 0</li>
          <li><strong>法线反转：</strong>0-1 调节模型法线反转程度，用于修正法线朝向错误的模型</li>
          <li><strong>纯色设置：</strong>自定义模型显示颜色（RGBA）</li>
        </ul>

        <div class="usage-tips">
          <p><strong>使用提示：</strong></p>
          <p>• 白膜和线框模式可以同时启用</p>
          <p>• 通过取色板选择颜色与透明度后会自动转换为 UE 的 0-1 范围并应用</p>
          <p>• 使用预设按钮快速应用常用颜色</p>
        </div>
      </div>
    </div>
  </div>
</template>

<style lang="scss" scoped>
.control-panel {
  margin: 20px 0;
  padding: 20px;
  background: rgba(225, 187, 130, 0.05);
  border: 1px solid rgba(225, 187, 130, 0.2);
  border-radius: 8px;
}

.panel-header {
  margin-bottom: 16px;
  padding-bottom: 8px;
  border-bottom: 1px solid rgba(225, 187, 130, 0.2);

  h3 {
    margin: 0;
    color: #e1bb82;
    font-size: 16px;
    font-weight: 600;
  }
}

.mode-controls {
  display: flex;
  flex-direction: column;
  gap: 16px;

  .mode-item {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 12px;
    background: rgba(225, 187, 130, 0.1);
    border-radius: 6px;

    .mode-label {
      display: flex;
      flex-direction: column;
      gap: 4px;

      > span:first-child {
        color: #e1bb82;
        font-weight: 600;
        font-size: 14px;
      }

      .status-badge {
        font-size: 12px;
        padding: 2px 6px;
        border-radius: 4px;
        color: #f56c6c;
        background: rgba(245, 108, 108, 0.1);

        &.enabled {
          color: #67c23a;
          background: rgba(103, 194, 58, 0.1);
        }
      }
    }

    .inverse-slider {
      width: 180px;
    }
  }
}

.color-controls {
  display: flex;
  flex-direction: column;
  gap: 12px;

  .color-picker-row {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 10px;
  }

  .preset-buttons {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
  }
}

.info-panel {
  margin: 20px 0;
  padding: 16px;
  background: rgba(225, 187, 130, 0.05);
  border: 1px solid rgba(225, 187, 130, 0.2);
  border-radius: 8px;
}

.info-content {
  ul {
    margin: 0 0 16px 0;
    padding-left: 20px;

    li {
      margin: 8px 0;
      color: rgba(255, 255, 255, 0.9);
      line-height: 1.5;

      strong {
        color: #e1bb82;
      }
    }
  }

  .usage-tips {
    padding: 12px;
    background: rgba(225, 187, 130, 0.1);
    border-radius: 6px;
    border-left: 3px solid #e1bb82;

    p {
      margin: 6px 0;
      color: rgba(255, 255, 255, 0.8);
      font-size: 14px;
      line-height: 1.4;

      strong {
        color: #e1bb82;
      }
    }
  }
}

:deep(.el-switch) {
  --el-switch-on-color: #67c23a;
  --el-switch-off-color: #dcdfe6;
}

:deep(.el-slider__bar) {
  .red & { background-color: #f56c6c; }
  .green & { background-color: #67c23a; }
  .blue & { background-color: #409eff; }
  .alpha & { background-color: #909399; }
}

:deep(.el-slider__button) {
  .red & { border-color: #f56c6c; }
  .green & { border-color: #67c23a; }
  .blue & { border-color: #409eff; }
  .alpha & { border-color: #909399; }
}

:deep(.el-button--primary) {
  background: linear-gradient(135deg, #409eff, #67c23a);
  border: none;

  &:hover:not(.is-disabled) {
    background: linear-gradient(135deg, #66b1ff, #85ce61);
  }
}
</style>
