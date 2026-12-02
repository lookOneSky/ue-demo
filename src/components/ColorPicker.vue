<script setup lang="ts" generic="T extends ColorValue | null | undefined = ColorValue">
import { computed } from 'vue'
import {
  DEFAULT_PREDEFINE_COLORS,
  formatColorLabel,
  formatColorValue,
  inferColorFormat,
  toCssRgba,
  type ColorFormat,
  type ColorValue,
} from '../utils/color.js'

const props = withDefaults(defineProps<{
  modelValue?: T
  format?: ColorFormat
  showAlpha?: boolean
  disabled?: boolean
  clearable?: boolean
  size?: 'large' | 'default' | 'small'
  predefine?: readonly string[]
  showValue?: boolean
  ariaLabel?: string
}>(), {
  showAlpha: true,
  disabled: false,
  clearable: false,
  size: 'default',
  predefine: () => DEFAULT_PREDEFINE_COLORS,
  showValue: true,
})

const emit = defineEmits<{
  'update:modelValue': [value: T]
  change: [value: T]
}>()

const targetFormat = computed(() => inferColorFormat(props.modelValue, props.format))
const cssValue = computed(() => toCssRgba(props.modelValue, props.showAlpha))
const labelText = computed(() => formatColorLabel(props.modelValue, props.showAlpha))
const predefineColors = computed(() => [...props.predefine])

function convert(raw: string | null): T | undefined {
  if (!raw) return props.clearable ? (null as T) : undefined
  const converted = formatColorValue(raw, targetFormat.value, props.showAlpha)
  return converted === null ? undefined : (converted as T)
}

function handleUpdate(raw: string | null) {
  const next = convert(raw)
  if (next === undefined) return
  emit('update:modelValue', next)
}

function handleChange(raw: string | null) {
  const next = convert(raw)
  if (next === undefined) return
  emit('change', next)
}
</script>

<template>
  <span class="das-color-picker" :class="{ 'is-disabled': disabled }">
    <el-color-picker
      :model-value="cssValue"
      :show-alpha="showAlpha"
      :disabled="disabled"
      :clearable="clearable"
      :size="size"
      :predefine="predefineColors"
      :aria-label="ariaLabel"
      color-format="rgb"
      @update:model-value="handleUpdate"
      @change="handleChange"
    />
    <span v-if="showValue" class="das-color-picker__value">{{ labelText }}</span>
    <slot />
  </span>
</template>

<style scoped>
.das-color-picker {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  max-width: 100%;
  vertical-align: middle;
}

.das-color-picker__value {
  font-family: var(--mono, "Cascadia Code", Consolas, monospace);
  font-size: 12px;
  line-height: 1.4;
  color: var(--panel-muted, #566a84);
  font-variant-numeric: tabular-nums;
  user-select: text;
}

.das-color-picker.is-disabled .das-color-picker__value {
  opacity: 0.65;
}
</style>
