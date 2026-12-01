import { createApp } from 'vue'
import ElementPlus, { ElMessage, ID_INJECTION_KEY, messageDefaults } from 'element-plus'
import './style.css'
import 'element-plus/dist/index.css'
import App from './App.vue'

let mounted = false
let mountSequence = 0

export function mountDasDemo({ target, canvas }: { target: string | HTMLElement, canvas: HTMLCanvasElement }): () => void {
  const host = typeof target === 'string' ? document.querySelector(target) : target
  if (!(host instanceof HTMLElement) || host.ownerDocument !== document || !document.body.contains(host)) {
    throw new Error('请提供当前页面 body 内的有效工作台挂载容器。')
  }
  if (!(canvas instanceof HTMLCanvasElement) || canvas.ownerDocument !== document || canvas.contains(host)) {
    throw new Error('请提供当前页面中已由 UE 加载器创建的 canvas。')
  }
  if (mounted) throw new Error('当前页面已经挂载 Das API 工作台，请先卸载。')

  const hadClass = host.classList.contains('das-wasm-demo')
  const root = document.createElement('div')
  const poppers = document.createElement('div')
  const prefix = Date.now() + ++mountSequence
  poppers.id = `el-popper-container-${prefix}`
  const previousMessageTarget = messageDefaults.appendTo
  host.classList.add('das-wasm-demo')
  host.append(root, poppers)
  const app = createApp(App).use(ElementPlus)
  app.provide('wasmHost', { canvas })
  app.provide(ID_INJECTION_KEY, { prefix, current: 0 })
  messageDefaults.appendTo = poppers
  mounted = true

  let disposed = false
  const unmount = () => {
    if (disposed) return
    disposed = true
    ElMessage.closeAll()
    app.unmount()
    root.remove()
    poppers.remove()
    if (messageDefaults.appendTo === poppers) messageDefaults.appendTo = previousMessageTarget
    if (!hadClass) host.classList.remove('das-wasm-demo')
    mounted = false
  }

  try {
    app.mount(root)
  } catch (error) {
    unmount()
    throw error
  }
  return unmount
}
