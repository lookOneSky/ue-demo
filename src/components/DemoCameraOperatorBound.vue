<script setup lang="ts">
import { computed, inject, onBeforeUnmount, ref, watch } from 'vue'
import { Camera } from './lib/Scene/Camera.js'
import { isLLH } from '../utils/cameraDemoView'

const getShareData = inject<(key: string) => unknown>('getShareData')
const ready = computed(() => Boolean(getShareData?.('viewerReady')))

// 边界检查与水平圆形限制状态
const disableBoundCheck = ref(false)
const boundCenterLLH = ref<[number, number, number]>([0, 0, 0]) // 圆心 [经度, 纬度, 高度]
const boundRadius = ref(0) // 半径（米），<=0 关闭限制
const boundCanIntersect = ref(true) // 越界时是否滑到圆边界（false 直接拒绝移动）

// UE 侧已生效的圆形限制状态（用于状态摘要展示）
const appliedBound = ref<{
  centerLLH: [number, number, number]
  radius: number
  canIntersect: boolean
} | null>(null)

const busy = ref(false)
const status = ref('')
const statusKind = ref<'info' | 'success' | 'warning' | 'error'>('info')
let session = 0

const radiusPresets = [100, 500, 1000, 5000]

const hasActiveSphere = computed(() => (appliedBound.value?.radius ?? 0) > 0)

const summaryText = computed(() => {
  if (disableBoundCheck.value) {
    return hasActiveSphere.value
      ? `边界检查已禁用（已配置半径 ${appliedBound.value!.radius} m，但当前不生效）`
      : '边界检查已禁用，水平圆形限制暂不生效'
  }
  if (hasActiveSphere.value) {
    const mode = appliedBound.value!.canIntersect ? '越界滑到边界' : '越界拒绝移动'
    return `边界检查已启用 · 水平圆形限制生效中（半径 ${appliedBound.value!.radius} m，${mode}）`
  }
  return '边界检查已启用 · 未开启水平圆形限制（半径 ≤ 0）'
})

function setStatus(message: string, kind: 'info' | 'success' | 'warning' | 'error' = 'info') {
  status.value = message
  statusKind.value = kind
}

async function runAction(action: (activeSession: number) => Promise<void>) {
  if (!ready.value || busy.value) return
  const activeSession = session
  busy.value = true
  try {
    await action(activeSession)
  } catch (error) {
    if (activeSession === session) {
      setStatus(error instanceof Error ? error.message : String(error), 'error')
    }
  } finally {
    if (activeSession === session) busy.value = false
  }
}

async function syncDisableBoundCheck(activeSession: number) {
  const disabled = await Camera.isDisableBoundCheck()
  if (activeSession !== session) return
  disableBoundCheck.value = Boolean(disabled)
}

async function syncBoundingSphere(activeSession: number) {
  const bound = await Camera.getBoundingSphere()
  if (activeSession !== session) return
  if (
    !('centerLLH' in bound) || !isLLH(bound.centerLLH) ||
    !('radius' in bound) || typeof bound.radius !== 'number' ||
    !('canIntersect' in bound) || typeof bound.canIntersect !== 'boolean'
  ) {
    return
  }
  const center: [number, number, number] = [bound.centerLLH[0], bound.centerLLH[1], bound.centerLLH[2]]
  boundCenterLLH.value = [...center]
  boundRadius.value = bound.radius
  boundCanIntersect.value = bound.canIntersect
  appliedBound.value = { centerLLH: center, radius: bound.radius, canIntersect: bound.canIntersect }
}

// 一次性刷新边界检查和水平圆形限制状态
const handleRefreshAll = () => runAction(async activeSession => {
  await Promise.all([
    syncDisableBoundCheck(activeSession),
    syncBoundingSphere(activeSession),
  ])
  if (activeSession === session) setStatus('已同步当前边界限制状态', 'info')
})

// 切换边界检查开关
const handleChangeDisableBoundCheck = (val: string | number | boolean) => runAction(async activeSession => {
  const target = Boolean(val)
  try {
    await Camera.setDisableBoundCheck(target)
  } catch (error) {
    await syncDisableBoundCheck(activeSession).catch(() => {
      if (activeSession === session) disableBoundCheck.value = !target
    })
    throw error
  }
  await syncDisableBoundCheck(activeSession)
  if (activeSession !== session) return
  setStatus(
    disableBoundCheck.value ? '已禁用边界检查，水平圆形限制暂不生效' : '已启用边界检查',
    disableBoundCheck.value ? 'warning' : 'success',
  )
})

// 快速恢复边界检查
const handleEnableBoundCheck = () => handleChangeDisableBoundCheck(false)

// 取当前相机位置作为圆心
const handleUseCameraAsBoundCenter = () => runAction(async activeSession => {
  const info = await Camera.getCameraFlyInfoLLH()
  if (activeSession !== session) return
  if (!('locationLLH' in info) || !isLLH(info.locationLLH)) {
    setStatus('未获取到有效的当前相机坐标', 'warning')
    return
  }
  boundCenterLLH.value = [info.locationLLH[0], info.locationLLH[1], info.locationLLH[2]]
  setStatus(
    boundRadius.value <= 0
      ? '已填入当前相机位置为圆心，请设置大于 0 的半径后点击「应用限制范围」'
      : '已填入当前相机位置为圆心，点击「应用限制范围」生效',
    'info',
  )
})

// 选择常用半径预设
function applyRadiusPreset(radius: number) {
  boundRadius.value = radius
}

// 应用水平圆形限制范围
const handleSetBoundingSphere = () => runAction(async activeSession => {
  if (!isLLH(boundCenterLLH.value) || !Number.isFinite(boundRadius.value)) {
    setStatus('请输入有效的圆心坐标和半径数值', 'warning')
    return
  }
  await Camera.setBoundingSphere([...boundCenterLLH.value], boundRadius.value, boundCanIntersect.value)
  await syncBoundingSphere(activeSession)
  if (activeSession !== session) return
  if (boundRadius.value <= 0) {
    setStatus('半径 ≤ 0，已关闭水平圆形限制', 'info')
  } else if (disableBoundCheck.value) {
    setStatus('圆形范围参数已写入，但当前已禁用边界检查，关闭禁用开关后生效', 'warning')
  } else {
    setStatus(`已应用水平圆形限制（半径 ${boundRadius.value} m）`, 'success')
  }
})

// 清除水平圆形限制
const handleClearBoundingSphere = () => runAction(async activeSession => {
  await Camera.clearBoundingSphere()
  await syncBoundingSphere(activeSession)
  if (activeSession === session) setStatus('已清除水平圆形限制', 'success')
})

watch(ready, connected => {
  session++
  busy.value = false
  if (!connected) {
    appliedBound.value = null
    status.value = ''
    return
  }
  void runAction(async activeSession => {
    await Promise.all([
      syncDisableBoundCheck(activeSession),
      syncBoundingSphere(activeSession),
    ])
  })
}, { immediate: true })

onBeforeUnmount(() => {
  session++
})
</script>

<template>
  <div class="operator-bound-demo">
    <!-- 状态总览与边界检查开关 -->
    <section class="control-section">
      <div class="section-head">
        <h4>边界检查</h4>
        <el-button size="small" :disabled="!ready || busy" @click="handleRefreshAll">刷新状态</el-button>
      </div>
      <p class="status-panel summary-box" :class="{ active: !disableBoundCheck && hasActiveSphere }" role="status">
        <span :class="{ warning: disableBoundCheck }">{{ summaryText }}</span>
      </p>
      <div class="switch-row">
        <div class="switch-meta">
          <label>禁用边界检查</label>
          <p class="hint">开启后将跳过相机边界约束，下方水平圆形限制不会生效。</p>
        </div>
        <el-switch
          v-model="disableBoundCheck"
          :disabled="!ready || busy"
          active-text="已禁用"
          inactive-text="已启用"
          @change="handleChangeDisableBoundCheck"
        />
      </div>
    </section>

    <!-- 水平圆形限制范围 -->
    <section class="control-section">
      <div class="section-head">
        <h4>水平圆形限制范围</h4>
        <el-button size="small" :disabled="!ready || busy" @click="handleUseCameraAsBoundCenter">
          取当前相机位置
        </el-button>
      </div>

      <div v-if="disableBoundCheck" class="status-panel disabled-tip">
        <span class="warning">当前已禁用边界检查，设置后的圆形范围暂不会生效。</span>
        <el-button size="small" type="primary" :disabled="!ready || busy" @click="handleEnableBoundCheck">
          恢复边界检查
        </el-button>
      </div>

      <div class="coord-grid">
        <div class="form-group">
          <label>圆心经度 (°)</label>
          <el-input-number v-model="boundCenterLLH[0]" :precision="8" :step="0.0001" :disabled="!ready || busy" />
        </div>
        <div class="form-group">
          <label>圆心纬度 (°)</label>
          <el-input-number v-model="boundCenterLLH[1]" :precision="8" :step="0.0001" :disabled="!ready || busy" />
        </div>
        <div class="form-group">
          <label>圆心高度 (m)</label>
          <el-input-number v-model="boundCenterLLH[2]" :precision="2" :step="1" :disabled="!ready || busy" />
        </div>
      </div>

      <div class="radius-block">
        <div class="form-group">
          <label>限制半径 (m，≤0 关闭限制)</label>
          <div class="radius-controls">
            <el-input-number v-model="boundRadius" :step="100" :precision="2" :disabled="!ready || busy" />
            <div class="preset-group">
              <el-button
                v-for="preset in radiusPresets"
                :key="preset"
                size="small"
                :type="boundRadius === preset ? 'success' : 'default'"
                :disabled="!ready || busy"
                @click="applyRadiusPreset(preset)"
              >
                {{ preset }}m
              </el-button>
            </div>
          </div>
        </div>
      </div>

      <div class="switch-row intersect-row">
        <div class="switch-meta">
          <label>越界行为</label>
          <p class="hint">开启时越界会沿圆边界滑动；关闭时直接拒绝越界移动。</p>
        </div>
        <el-switch
          v-model="boundCanIntersect"
          :disabled="!ready || busy"
          active-text="滑到边界"
          inactive-text="拒绝移动"
        />
      </div>

      <div class="form-row action-row">
        <el-button type="primary" :disabled="!ready || busy" @click="handleSetBoundingSphere">
          应用限制范围
        </el-button>
        <el-button :disabled="!ready || busy" @click="handleClearBoundingSphere">
          清除限制
        </el-button>
      </div>
    </section>

    <p v-if="status" class="status-panel feedback-bar" role="status">
      <span :class="statusKind">{{ status }}</span>
    </p>
  </div>
</template>

<style scoped>
.operator-bound-demo {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.operator-bound-demo .control-section {
  margin: 0;
}

.section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 10px;
}

.section-head h4 {
  margin: 0;
}

.summary-box {
  margin: 0 0 12px;
  font-size: 13px;
}

.disabled-tip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
  margin: 0 0 12px;
  font-size: 13px;
}

.switch-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px;
}

.switch-meta {
  flex: 1 1 160px;
  min-width: 0;
}

.switch-meta label {
  display: block;
  margin-bottom: 2px;
}

.hint {
  margin: 0;
  font-size: 12px;
  line-height: 1.5;
}

.coord-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 150px), 1fr));
  gap: 10px;
  margin-bottom: 12px;
}

.form-group {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.form-group :deep(.el-input-number) {
  width: 100%;
}

.radius-block {
  margin-bottom: 12px;
}

.radius-controls {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.preset-group {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.preset-group :deep(.el-button + .el-button) {
  margin-left: 0;
}

.intersect-row {
  margin-bottom: 14px;
}

.action-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.action-row :deep(.el-button + .el-button) {
  margin-left: 0;
}

.feedback-bar {
  margin: 0;
  font-size: 13px;
}
</style>
