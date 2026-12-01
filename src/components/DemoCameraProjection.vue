<template>
  <div class="camera-projection-demo">
    <div class="demo-header">
      <h3>投影切换</h3>
      <div class="header-line"></div>
    </div>

    <div class="demo-content">
      <!-- 投影模式切换 -->
      <div class="control-section">
        <h4>📷 投影模式</h4>
        <div class="pawn-type-info">
          <div class="current-pawn">
            <div class="pawn-display">
              <span class="pawn-icon">{{ isPerspective ? '🔭' : '📐' }}</span>
              <div class="pawn-details">
                <div class="pawn-name">{{ isPerspective ? '透视投影' : '正射投影' }}</div>
                <div class="pawn-desc">{{ isPerspective ? '近大远小，模拟人眼视觉' : '无透视变形，平行投影' }}</div>
                <div class="projection-info">当前正交宽度：{{ orthoWidth }}</div>
              </div>
            </div>
            <el-button @click="handleGetProjection" type="info" size="small">🔄 刷新</el-button>
          </div>
        </div>

        <div class="pawn-type-selection">
          <div class="selection-title">选择投影模式：</div>
          <div class="pawn-options">
            <div
              class="pawn-option"
              :class="{ active: isPerspective }"
              @click="handleSwitchProjection(true)"
            >
              <div class="option-icon">🔭</div>
              <div class="option-content">
                <div class="option-name">透视投影</div>
                <div class="option-desc">近大远小，模拟人眼视觉</div>
              </div>
            </div>
            <div
              class="pawn-option"
              :class="{ active: !isPerspective }"
              @click="handleSwitchProjection(false)"
            >
              <div class="option-icon">📐</div>
              <div class="option-content">
                <div class="option-name">正射投影</div>
                <div class="option-desc">无透视变形，平行投影</div>
              </div>
            </div>
          </div>
        </div>

        <div class="pawn-type-selection">
          <div class="selection-title">正交宽度(cm，仅正射投影生效)：</div>
          <div class="ortho-width-row">
            <el-input-number v-model="orthoWidth" :min="1" :step="10000" :precision="0" :disabled="isPerspective" style="width: 200px;" />
            <el-button @click="handleSetOrthoWidth" type="primary" size="small" :disabled="isPerspective">设置</el-button>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { inject, ref, onMounted } from 'vue'
import Scene from './lib/Scene/Scene.js'

// 投影模式
const isPerspective = ref(true)
const orthoWidth = ref(0)

// 切换投影模式
const handleSwitchProjection = async (bPerspective: boolean) => {
  await Scene.setPerspectiveProjection(bPerspective)
  await handleGetProjection()
}

// 获取当前投影模式
const handleGetProjection = async () => {
  isPerspective.value = await Scene.getPerspectiveProjection()
  orthoWidth.value = await Scene.getOrthoWidth()
}

// 设置正交宽度（仅正射投影生效）
const handleSetOrthoWidth = async () => {
  await Scene.setOrthoWidth(orthoWidth.value)
  await handleGetProjection()
}

// 初始化时获取当前投影状态
const getShareData = inject<(key: string) => unknown>('getShareData')!
onMounted(() => {
  if (!getShareData('viewerReady')) return
  return handleGetProjection()
})
</script>

<style lang="scss" scoped>
.camera-projection-demo {
  width: 100%;
  height: 100%;
  padding: 0;
}

.demo-header {
  margin-bottom: 24px;
  text-align: center;

  h3 {
    color: #E1BB82;
    font-family: "Source Han Serif CN";
    font-size: 20px;
    font-weight: bold;
    margin-bottom: 12px;
  }
}

.header-line {
  height: 2px;
  width: 120px;
  margin: 0 auto;
  background: linear-gradient(90deg, transparent, #E1BB82, transparent);
}

.demo-content {
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.control-section {
  background: rgba(225, 187, 130, 0.05);
  border: 1px solid rgba(225, 187, 130, 0.2);
  border-radius: 8px;
  padding: 16px;

  h4 {
    color: #E1BB82;
    font-family: "Source Han Sans CN";
    font-size: 16px;
    font-weight: 600;
    margin-bottom: 16px;
    display: flex;
    align-items: center;

    &::before {
      content: '';
      width: 4px;
      height: 16px;
      background: #E1BB82;
      margin-right: 8px;
      border-radius: 2px;
    }
  }
}

.pawn-type-info {
  margin-bottom: 20px;
}

.current-pawn {
  display: flex;
  align-items: center;
  gap: 10px;
}

.pawn-display {
  display: flex;
  align-items: center;
  gap: 10px;
}

.pawn-icon {
  font-size: 24px;
  color: #e1bb82;
}

.pawn-details {
  display: flex;
  flex-direction: column;
}

.pawn-name {
  font-size: 16px;
  font-weight: bold;
  color: #e1bb82;
}

.pawn-desc {
  font-size: 12px;
  color: rgba(225, 187, 130, 0.7);
}

.projection-info {
  font-size: 12px;
  color: var(--panel-text, #e1bb82);
  margin-top: 4px;
}

.pawn-type-selection {
  margin-top: 20px;
}

.ortho-width-row {
  display: flex;
  align-items: center;
  gap: 10px;
}

.selection-title {
  font-size: 14px;
  font-weight: bold;
  color: #e1bb82;
  margin-bottom: 10px;
}

.pawn-options {
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
}

.pawn-option {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 10px;
  background: rgba(225, 187, 130, 0.1);
  border-radius: 5px;
  cursor: pointer;
  flex: 1;
  min-width: 120px;

  &:hover {
    background: rgba(225, 187, 130, 0.2);
  }

  &.active {
    background: rgba(225, 187, 130, 0.3);
    border: 1px solid #E1BB82;
  }
}

.option-icon {
  font-size: 20px;
  color: #e1bb82;
  margin-bottom: 5px;
}

.option-content {
  text-align: center;
}

.option-name {
  font-size: 12px;
  font-weight: bold;
  color: #e1bb82;
  margin-bottom: 2px;
}

.option-desc {
  font-size: 10px;
  color: rgba(225, 187, 130, 0.7);
}

// Element Plus 样式覆盖
:deep(.el-button) {
  border-radius: 6px;
  font-family: "Source Han Sans CN";
  transition: all 0.3s ease;

  &.el-button--primary {
    background-color: rgba(225, 187, 130, 0.8);
    border-color: #E1BB82;

    &:hover {
      background-color: #E1BB82;
      transform: translateY(-1px);
      box-shadow: 0 4px 12px rgba(225, 187, 130, 0.3);
    }
  }

  &.el-button--info {
    background-color: rgba(144, 147, 153, 0.8);

    &:hover {
      background-color: rgba(144, 147, 153, 1);
      transform: translateY(-1px);
    }
  }
}

:deep(.el-input-number .el-input__wrapper) {
  background-color: rgba(255, 255, 255, 0.08);
  border: 1px solid rgba(225, 187, 130, 0.3);

  &:hover {
    border-color: rgba(225, 187, 130, 0.6);
  }

  &.is-focus {
    border-color: #E1BB82;
    box-shadow: 0 0 0 2px rgba(225, 187, 130, 0.2);
  }
}

:deep(.el-input__inner) {
  color: #ffffff;
  font-family: "Source Han Sans CN";
}
</style>
