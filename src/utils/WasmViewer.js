import createGuid from '../components/lib/guid.js'

class WasmViewer {
  constructor({ host = window, interval = 100 } = {}) {
    this.host = host
    this.events = new EventTarget()
    this.responseCallbackMap = new Map()
    this.listenerKey = 'WasmViewer-' + createGuid()
    this.transport = undefined
    this.currentSession = undefined
    this.disposed = false
    this.sending = false
    this.checkWasmViewerState()
    this.timer = host.setInterval(() => this.checkWasmViewerState(), interval)
  }

  get ready() {
    const transport = this.host.ue?.dasPixelStreaming
    return !this.disposed && Boolean(this.currentSession) && transport === this.transport &&
      transport.ready === true && transport.session === this.currentSession
  }

  get session() {
    return this.ready ? this.currentSession : undefined
  }

  checkWasmViewerState() {
    if (this.disposed) return
    const transport = this.host.ue?.dasPixelStreaming
    const ready = transport?.ready === true && typeof transport.session === 'string' && Boolean(transport.session) &&
      ['sendMessage', 'addResponseEventListener', 'removeResponseEventListener'].every(key => typeof transport[key] === 'function')
    if (this.currentSession && (!ready || transport !== this.transport || transport.session !== this.currentSession)) {
      this.disconnect()
      // 让调用方先清理旧会话，再通知新连接。
      if (ready) queueMicrotask(() => this.checkWasmViewerState())
      return
    }
    if (!ready || this.currentSession) return
    this.transport = transport
    this.currentSession = transport.session
    const connection = this.connection = {}
    const session = this.currentSession
    transport.addResponseEventListener(this.listenerKey, raw => {
      if (!this.ready || this.connection !== connection || this.currentSession !== session) return
      const subscriptions = Array.from(this.responseCallbackMap.entries())
      const dispatch = () => {
        if (!this.ready || this.connection !== connection || this.currentSession !== session) return
        for (const [key, subscription] of subscriptions) {
          if (this.responseCallbackMap.get(key) !== subscription) continue
          try { subscription.callback(raw) } catch (error) { console.error(error) }
        }
      }
      // 原 SDK 在发送后登记 commandID，同步原生回包需延后派发。
      if (this.sending) queueMicrotask(dispatch)
      else dispatch()
    })
    this.events.dispatchEvent(new Event('connect'))
  }

  disconnect() {
    if (!this.currentSession) return
    const transport = this.transport
    this.currentSession = undefined
    this.connection = undefined
    this.transport = undefined
    transport.removeResponseEventListener(this.listenerKey)
    this.events.dispatchEvent(new Event('disconnect'))
  }

  sendMessage(message) {
    if (!this.ready) return false
    try {
      this.sending = true
      return this.transport.sendMessage(message) !== false
    } finally {
      this.sending = false
    }
  }

  addResponseEventListener(key, callback) {
    this.responseCallbackMap.set(key, { callback })
  }

  removeResponseEventListener(key) {
    this.responseCallbackMap.delete(key)
  }

  dispose() {
    if (this.disposed) return
    this.disposed = true
    this.host.clearInterval(this.timer)
    this.disconnect()
    this.events.dispatchEvent(new Event('dispose'))
    this.responseCallbackMap.clear()
  }
}

export default WasmViewer
