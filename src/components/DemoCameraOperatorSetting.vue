<script setup lang="ts">
import { computed, inject, onBeforeUnmount, ref, watch } from 'vue'
import { Camera } from './lib/Scene/Camera.js'

const getShareData = inject<(key: string) => unknown>('getShareData')
const ready = computed(() => Boolean(getShareData?.('viewerReady')))

// Pawn 启用状态
const pawnEnable = ref(true)

// 鼠标滚轮缩放速度
const mouseWheelSpeed = ref(1.0)
const appliedWheelSpeed = ref<number | null>(null)
const speedPresets = [0.5, 1.0, 2.0, 5.0]

// 强制近距离平移模式
const forceUseNearTranslationMode = ref(false)

const busy = ref(false)
const status = ref('')
const statusKind = ref<'info' | 'success' | 'warning' | 'error'>('info')
let session = 0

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

async function syncPawnEnable(activeSession: number) {
  const enabled = await Camera.getPawnEnable()
  if (activeSession !== session) return
  pawnEnable.value = Boolean(enabled)
}

async function syncMouseWheelSpeed(activeSession: number) {
  const speed = await Camera.getMouseWheelSpeed()
  if (activeSession !== session) return
  if (typeof speed === 'number' && Number.isFinite(speed)) {
    mouseWheelSpeed.value = speed
    appliedWheelSpeed.value = speed
  }
}

async function syncForceUseNearTranslationMode(activeSession: number) {
  const forced = await Camera.isForceUseNearTranslationMode()
  if (activeSession !== session) return
  forceUseNearTranslationMode.value = Boolean(forced)
}

// 统一刷新三项操作器控制状态
const handleRefreshAll = () => runAction(async activeSession => {
  await Promise.all([
    syncPawnEnable(activeSession),
    syncMouseWheelSpeed(activeSession),
    syncForceUseNearTranslationMode(activeSession),
  ])
  if (activeSession === session) setStatus('已同步当前操作器状态', 'info')
})

// 切换 Pawn 启用
const handleChangePawnEnable = (val: string | number | boolean) => runAction(async activeSession => {
  const target = Boolean(val)
  try {
    await Camera.setPawnEnable(target)
  } catch (error) {
    await syncPawnEnable(activeSession).catch(() => {
      if (activeSession === session) pawnEnable.value = !target
    })
    throw error
  }
  await syncPawnEnable(activeSession)
  if (activeSession !== session) return
  setStatus(
    pawnEnable.value ? '已启用操作器 Pawn，恢复键鼠交互' : '已禁用操作器 Pawn，当前不再响应键鼠操作',
    pawnEnable.value ? 'success' : 'warning',
  )
})

// 设置鼠标滚轮缩放速度
const applyMouseWheelSpeed = (speed: number) => runAction(async activeSession => {
  if (!Number.isFinite(speed) || speed < 0.1) {
    setStatus('速度倍率需不小于 0.1', 'warning')
    return
  }
  mouseWheelSpeed.value = speed
  await Camera.setMouseWheelSpeed(speed)
  await syncMouseWheelSpeed(activeSession)
  if (activeSession !== session) return
  setStatus(`鼠标滚轮缩放速度已设为 ${mouseWheelSpeed.value.toFixed(2)}x`, 'success')
})

const handleSetMouseWheelSpeed = () => applyMouseWheelSpeed(mouseWheelSpeed.value)

// 切换强制近距离平移模式
const handleChangeForceUseNearTranslationMode = (val: string | number | boolean) => runAction(async activeSession => {
  const target = Boolean(val)
  try {
    await Camera.setForceUseNearTranslationMode(target)
  } catch (error) {
    await syncForceUseNearTranslationMode(activeSession).catch(() => {
      if (activeSession === session) forceUseNearTranslationMode.value = !target
    })
    throw error
  }
  await syncForceUseNearTranslationMode(activeSession)
  if (activeSession !== session) return
  setStatus(
    forceUseNearTranslationMode.value ? '已开启强制近距离平移模式' : '已恢复默认平移模式',
    'success',
  )
})

watch(ready, connected => {
  session++
  busy.value = false
  if (!connected) {
    appliedWheelSpeed.value = null
    status.value = ''
    return
  }
  void runAction(async activeSession => {
    await Promise.all([
      syncPawnEnable(activeSession),
      syncMouseWheelSpeed(activeSession),
      syncForceUseNearTranslationMode(activeSession),
    ])
  })
}, { immediate: true })

onBeforeUnmount(() => {
  session++
})
</script>

<template>
  <div class="operator-control-demo">
    <!-- Pawn 启用 -->
    <section class="control-section">
      <div class="section-head">
        <h4>Pawn 启用</h4>
        <el-button size="small" :disabled="!ready || busy" @click="handleRefreshAll">刷新全部</el-button>
      </div>
      <div class="switch-row">
        <div class="switch-meta">
          <label>启用当前操作器</label>
          <p class="hint">关闭后将禁止鼠标和键盘操控当前相机 Pawn，再次开启恢复控制。</p>
        </div>
        <el-switch
          v-model="pawnEnable"
          :disabled="!ready || busy"
          active-text="已启用"
          inactive-text="已禁用"
          @change="handleChangePawnEnable"
        />
      </div>
    </section>

    <!-- 鼠标滚轮缩放速度 -->
    <section class="control-section">
      <div class="section-head">
        <h4>鼠标滚轮缩放速度</h4>
        <span v-if="appliedWheelSpeed !== null" class="current-badge">
          当前 {{ appliedWheelSpeed.toFixed(2) }}x
        </span>
      </div>
      <p class="hint section-desc">设置滚轮缩放速度倍率（默认 1.0，值越大缩放越快）。</p>
      <form class="speed-form" @submit.prevent="handleSetMouseWheelSpeed">
        <div class="speed-row">
          <el-input-number
            v-model="mouseWheelSpeed"
            :min="0.1"
            :step="0.1"
            :precision="2"
            :disabled="!ready || busy"
          />
          <el-button native-type="submit" type="primary" :disabled="!ready || busy">
            应用速度
          </el-button>
        </div>
        <div class="preset-group">
          <el-button
            v-for="preset in speedPresets"
            :key="preset"
            size="small"
            :type="appliedWheelSpeed !== null && Math.abs(appliedWheelSpeed - preset) < 1e-3 ? 'success' : 'default'"
            :disabled="!ready || busy"
            @click="applyMouseWheelSpeed(preset)"
          >
            {{ preset === 1.0 ? '1.0x（默认）' : `${preset}x` }}
          </el-button>
        </div>
      </form>
    </section>

    <!-- 强制近距离平移模式 -->
    <section class="control-section">
      <h4>强制近距离平移模式</h4>
      <div class="switch-row">
        <div class="switch-meta">
          <label>是否强制开启</label>
          <p class="hint">开启后平移始终按屏幕位移计算，垂直方向沿地表上方向。</p>
        </div>
        <el-switch
          v-model="forceUseNearTranslationMode"
          :disabled="!ready || busy"
          active-text="强制开启"
          inactive-text="默认"
          @change="handleChangeForceUseNearTranslationMode"
        />
      </div>
    </section>

    <p v-if="status" class="status-panel feedback-bar" role="status">
      <span :class="statusKind">{{ status }}</span>
    </p>
  </div>
</template>

<style scoped>
.operator-control-demo {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.operator-control-demo .control-section {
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

.current-badge {
  font-size: 12px;
  font-weight: 550;
  color: var(--panel-accent, #245cdb);
  background: var(--panel-blue-light, #eaf3ff);
  padding: 2px 8px;
  border-radius: 4px;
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

.section-desc {
  margin-bottom: 10px;
}

.speed-form {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.speed-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.speed-row :deep(.el-input-number) {
  flex: 1 1 140px;
  min-width: 120px;
}

.preset-group {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.preset-group :deep(.el-button + .el-button) {
  margin-left: 0;
}

.feedback-bar {
  margin: 0;
  font-size: 13px;
}
</style>
