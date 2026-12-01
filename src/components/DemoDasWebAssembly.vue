<script setup lang="ts">
import { computed, inject, ref, shallowRef, watch } from 'vue'
import { createViewerJsonChannel, createWasmJsonBridge } from '../utils/DasWebAssembly.js'

const emit = defineEmits<{ result: [message: string] }>()
const getShareData = inject<(key: string) => unknown>('getShareData')
const channel = computed(() => getShareData?.('viewerSession') && window.viewer
  ? createViewerJsonChannel(window.viewer)
  : undefined)

const messageName = ref('demo.ping')
const json = ref('{"text":"你好，UE"}')
const wasmFile = shallowRef<File>()
const fileInput = ref<HTMLInputElement>()
const moduleStatus = ref('')

watch(channel, (active, _, onCleanup) => {
  if (!active) return
  onCleanup(active.subscribe((name: string, body: string) => {
    const preview = body.length > 12000 ? body.slice(0, 12000) + '\n…（仅显示前 12000 个字符）' : body
    emit('result', '收到 UE 消息　' + name + '\n' + preview)
  }))
}, { immediate: true })

function sendMessage() {
  if (!channel.value) return
  if (!messageName.value || messageName.value.includes('\0')) {
    emit('result', '请输入有效的消息名。')
    return
  }
  try {
    JSON.parse(json.value)
  } catch {
    emit('result', '消息内容需要是有效的 JSON。')
    return
  }
  const sent = channel.value.sendJsonMessage(messageName.value, json.value)
  emit('result', sent ? '已发送到 UE 通道　' + messageName.value : '发送失败，请检查 UE 连接和消息长度。')
}

function selectModule(event: Event) {
  wasmFile.value = (event.target as HTMLInputElement).files?.[0]
}

function removeModule() {
  wasmFile.value = undefined
  if (fileInput.value) fileInput.value.value = ''
}

watch([channel, wasmFile], async ([active, file], _, onCleanup) => {
  moduleStatus.value = ''
  if (!file) return
  if (!active) {
    moduleStatus.value = '等待 UE 连接后加载模块。'
    return
  }
  const bridge = createWasmJsonBridge(active)
  let current = true
  onCleanup(() => {
    current = false
    bridge.dispose()
  })
  moduleStatus.value = '正在加载 ' + file.name
  try {
    const bytes = await file.arrayBuffer()
    if (!current) return
    const { instance } = await WebAssembly.instantiate(bytes, bridge.imports)
    if (!current) return
    bridge.attach(instance)
    moduleStatus.value = '已接入 ' + file.name
  } catch (error) {
    if (current) moduleStatus.value = '模块加载失败（' + (error instanceof Error ? error.message : String(error)) + '）'
  }
})
</script>

<template>
  <div>
    <form class="control-section" @submit.prevent="sendMessage">
      <div class="form-group">
        <label for="wasm-message-name">消息名</label>
        <input id="wasm-message-name" v-model="messageName" type="text" />
      </div>
      <div class="form-group">
        <label for="wasm-message-json">JSON 内容</label>
        <textarea id="wasm-message-json" v-model="json" rows="3" spellcheck="false"></textarea>
      </div>
      <button type="submit" class="btn" :disabled="!channel">发送到 UE</button>
      <p v-if="!channel" class="hint">连接 UE 场景后即可收发消息。</p>
    </form>
    <div class="control-section">
      <label for="wasm-module">附加 WebAssembly 模块（可选）</label>
      <p class="hint">可加载遵循下方接口的独立 .wasm 模块，复用当前 UE 消息通道。</p>
      <input id="wasm-module" ref="fileInput" type="file" accept=".wasm" @change="selectModule" />
      <button v-if="wasmFile" type="button" class="btn" @click="removeModule">移除模块</button>
      <p v-if="moduleStatus" class="hint" role="status">{{ moduleStatus }}</p>
      <details>
        <summary>模块接口约定</summary>
        <p>模块可调用导入函数 <code>das_pixel.send_json_message</code> 发送消息。名称和 JSON 分别用 UTF-8 指针和字节数传递，返回 1 表示已发送。</p>
        <p>模块需导出 <code>memory</code> 和以下三个函数。接收缓冲区在回调结束后释放。</p>
        <pre>das_pixel_alloc(size) → ptr
das_pixel_free(ptr, size)
das_pixel_on_json_message(namePtr, nameLen, jsonPtr, jsonLen)</pre>
      </details>
    </div>
  </div>
</template>
