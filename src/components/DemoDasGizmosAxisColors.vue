<script setup lang="ts">
import { computed, inject, reactive, watch } from 'vue'
import { DasGizmosOperateTool } from './lib/Tool/DasGizmosOperateTool.js'
import ColorPicker from './ColorPicker.vue'
import { toColorTuple, type ColorTuple } from '../utils/color.js'

const getShareData = inject<(key: string) => unknown>('getShareData')
const ready = computed(() => Boolean(getShareData?.('viewerReady')))
const axes = reactive<Array<{ id: number; label: string; color: ColorTuple }>>([
  { id: DasGizmosOperateTool.AxisType.X, label: 'X 轴', color: [1, 0, 0, 1] },
  { id: DasGizmosOperateTool.AxisType.Y, label: 'Y 轴', color: [0, 1, 0, 1] },
  { id: DasGizmosOperateTool.AxisType.Z, label: 'Z 轴', color: [0, 0, 1, 1] },
])

async function setAxisColor(axis: number, color: ColorTuple) {
  if (!await DasGizmosOperateTool.setAxisColor(axis, [...color])) {
    await loadAxisColors()
  }
}

async function loadAxisColors() {
  await Promise.all(axes.map(async axis => {
    const previous = axis.color
    const fetched = await DasGizmosOperateTool.getAxisColor(axis.id)
    if (axis.color !== previous) return
    axis.color = toColorTuple(fetched, previous)
  }))
}

watch(ready, connected => {
  if (connected) void loadAxisColors().catch(console.error)
}, { immediate: true })
</script>

<template>
  <section class="control-section">
    <h4>坐标轴颜色</h4>
    <p>配色应用于 Gizmos 工具。可在车辆变换示例中拖动坐标轴查看效果。</p>
    <el-form label-position="left" label-width="4em" :disabled="!ready">
      <el-form-item v-for="axis in axes" :key="axis.id" :label="axis.label">
        <ColorPicker v-model="axis.color" format="tuple" :aria-label="axis.label" @change="setAxisColor(axis.id, $event)" />
      </el-form-item>
    </el-form>
    <el-button :disabled="!ready" @click="loadAxisColors">读取当前颜色</el-button>
  </section>
</template>
