const directory = new URL('./', import.meta.url)

function loadStyles(file) {
  return new Promise((resolve, reject) => {
    const link = document.createElement('link')
    link.rel = 'stylesheet'
    link.href = new URL(file, directory).href
    link.onload = () => resolve(link)
    link.onerror = () => { link.remove(); reject(new Error(`无法加载工作台样式：${file}`)) }
    document.head.appendChild(link)
  })
}

function waitForCanvas(selector) {
  return new Promise((resolve, reject) => {
    let observer
    const timer = setTimeout(() => {
      observer.disconnect()
      reject(new Error(`30 秒内未找到 UE canvas：${selector}`))
    }, 30000)
    function check() {
      const canvas = document.querySelector(selector)
      if (!(canvas instanceof HTMLCanvasElement)) return
      clearTimeout(timer)
      observer?.disconnect()
      resolve(canvas)
    }
    observer = new MutationObserver(check)
    observer.observe(document.body, { childList: true, subtree: true })
    check()
  })
}

async function start() {
  if (document.readyState === 'loading') await new Promise(resolve => document.addEventListener('DOMContentLoaded', resolve, { once: true }))
  if (window.dasDemo) return
  const response = await fetch(new URL('config.json', directory), { cache: 'no-cache' })
  if (!response.ok) throw new Error(`读取工作台配置失败：HTTP ${response.status}`)
  const config = await response.json()
  if (typeof config.canvasSelector !== 'string' || !config.canvasSelector) throw new Error('config.json 缺少 canvasSelector')
  document.querySelector(config.canvasSelector)
  window.dasDemoInput?.configure(config.keyboardHandlerNames)
  const canvas = await waitForCanvas(config.canvasSelector)
  const styles = []
  let uninstallAdapter
  let unmount
  let host
  const overlays = []
  const hadClass = document.documentElement.classList.contains('das-demo-integrated')
  function cleanup() {
    for (const { element, parent, nextSibling } of overlays) parent.insertBefore(element, nextSibling?.parentNode === parent ? nextSibling : null)
    overlays.length = 0
    unmount?.()
    unmount = undefined
    window.dasDemoInput?.clearHost()
    uninstallAdapter?.()
    uninstallAdapter = undefined
    host?.remove()
    for (const style of styles) style.remove()
    if (!hadClass) document.documentElement.classList.remove('das-demo-integrated')
    delete window.dasDemo
  }
  try {
    for (const file of ['das-api-demo.css', 'das-demo-host.css']) styles.push(await loadStyles(file))
    if (config.adapter) {
      const adapter = await import(new URL(config.adapter, directory).href)
      if (typeof adapter.installDasWasmAdapter !== 'function') throw new Error('适配模块须导出 installDasWasmAdapter(host)')
      const dispose = await adapter.installDasWasmAdapter(window)
      if (dispose !== undefined && typeof dispose !== 'function') throw new Error('适配模块必须返回卸载函数或 undefined')
      uninstallAdapter = dispose
    }
    const { mountDasDemo } = await import(new URL('das-api-demo.js', directory).href)
    host = document.createElement('div')
    host.id = 'das-api-demo'
    document.body.appendChild(host)
    document.documentElement.classList.add('das-demo-integrated')
    window.dasDemoInput?.setHost(host, canvas)
    unmount = mountDasDemo({ target: host, canvas })
    for (const id of ['hint', 'toast']) {
      const element = document.getElementById(id)
      if (element?.parentNode !== document.body) continue
      overlays.push({ element, parent: element.parentNode, nextSibling: element.nextSibling })
      canvas.parentElement.appendChild(element)
    }
    window.dasDemo = { unmount: cleanup, canvas, host }
    window.dispatchEvent(new Event('resize'))
  } catch (error) {
    cleanup()
    throw error
  }
}

start().catch(error => {
  console.error('Das API 工作台接入失败', error)
  const message = document.createElement('div')
  message.setAttribute('role', 'alert')
  message.textContent = `Das API 工作台接入失败：${error.message}`
  Object.assign(message.style, { position: 'fixed', bottom: '16px', left: '16px', zIndex: '1000', padding: '12px', background: '#fff', color: '#a32121', maxWidth: '80vw' })
  document.body.appendChild(message)
})
