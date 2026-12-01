import createGuid from '../components/lib/guid.js'
import { DemoRequestError } from './demoRpc.js'
import { singletonKeys, singletonListeners } from './DasViewerListeners.js'

// 工作台记录与 SDK 兼容处理只装配到调用方选择的 Viewer 实例。
export function observeViewer(viewer, { host = window, requestTimeout = 60000 } = {}) {
  const properties = ['sendMessage', 'addResponseEventListener', 'removeResponseEventListener', 'events', 'dispose']
  const originals = new Map(properties.map(key => [key, Object.getOwnPropertyDescriptor(viewer, key)]))
  const send = viewer.sendMessage.bind(viewer)
  const add = viewer.addResponseEventListener.bind(viewer)
  const remove = viewer.removeResponseEventListener.bind(viewer)
  const dispose = viewer.dispose?.bind(viewer)
  const events = viewer.events || new EventTarget()
  const stream = viewer.stream
  const pending = new Map()
  const listeners = new Map()
  const statusKey = 'ApiDemoCommandStatus-' + createGuid()
  let channelOpen = false
  let released = false
  let disposed = false

  function isReady() {
    return !released && (stream ? channelOpen : viewer.ready !== false)
  }

  function commandError(commandID, message) {
    const command = pending.get(commandID)
    if (!command) return
    host.clearTimeout(command.timer)
    pending.delete(commandID)
    host.gmapClass?.get(command.className)?.delete(commandID)
    events.dispatchEvent(new CustomEvent('ueCommandError', { detail: { commandID, message } }))
  }

  function closeRequests() {
    for (const id of pending.keys()) commandError(id, 'UE 连接已断开')
  }

  function onDispose() {
    disposed = true
    closeRequests()
  }

  function openChannel() {
    channelOpen = true
  }

  function closeChannel() {
    channelOpen = false
    events.dispatchEvent(new Event('disconnect'))
  }

  viewer.events = events
  viewer.sendMessage = message => {
    const commandID = message?.commandID
    let sent = false
    let failure
    if (commandID && isReady()) {
      const timer = host.setTimeout(() => commandError(commandID, '等待 UE 回包超时'), requestTimeout)
      pending.set(commandID, { timer, className: message.class })
    }
    try {
      sent = isReady() && send(message) !== false
    } catch (error) {
      failure = error
    }
    if (!commandID) return sent
    events.dispatchEvent(new CustomEvent('ueCommand', { detail: { ...message, sent } }))
    if (!sent) {
      const command = pending.get(commandID)
      if (command) host.clearTimeout(command.timer)
      pending.delete(commandID)
      throw new DemoRequestError(failure instanceof Error ? failure.message : 'UE 数据通道未就绪，调用未发送')
    }
    return true
  }
  viewer.addResponseEventListener = (key, callback) => {
    if (singletonKeys.has(key)) singletonListeners.set(key, callback)
    const subscription = {}
    listeners.set(key, subscription)
    return add(key, raw => {
      if (listeners.get(key) !== subscription) return
      if (!key.startsWith('ApiDemo')) {
        try { if (!JSON.parse(raw)) return } catch { return }
      }
      callback(raw)
    })
  }
  viewer.removeResponseEventListener = key => {
    singletonListeners.delete(key)
    listeners.delete(key)
    remove(key)
  }
  viewer.dispose = () => {
    if (released) return
    try { dispose?.() } finally { release() }
  }
  add(statusKey, raw => {
    let reply
    try { reply = JSON.parse(raw) } catch { return }
    const command = pending.get(reply?.commandID)
    if (command && command.className === reply.class) {
      host.clearTimeout(command.timer)
      pending.delete(reply.commandID)
    }
  })
  for (const [key, callback] of singletonListeners) viewer.addResponseEventListener(key, callback)
  const disconnectEvents = ['webRtcConnecting', 'dataChannelClose', 'webRtcDisconnected', 'webRtcFailed']
  stream?.addEventListener('dataChannelOpen', openChannel)
  for (const event of disconnectEvents) stream?.addEventListener(event, closeChannel)
  events.addEventListener('disconnect', closeRequests)
  events.addEventListener('dispose', onDispose)

  function release() {
    if (released) return
    closeRequests()
    if (!disposed) events.dispatchEvent(new Event('dispose'))
    released = true
    for (const key of listeners.keys()) remove(key)
    listeners.clear()
    remove(statusKey)
    stream?.removeEventListener('dataChannelOpen', openChannel)
    for (const event of disconnectEvents) stream?.removeEventListener(event, closeChannel)
    events.removeEventListener('disconnect', closeRequests)
    events.removeEventListener('dispose', onDispose)
    for (const key of properties) {
      const descriptor = originals.get(key)
      if (descriptor) Object.defineProperty(viewer, key, descriptor)
      else delete viewer[key]
    }
  }

  return release
}
