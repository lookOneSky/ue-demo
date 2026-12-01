class EmbedViewer {
	constructor({ host = window, interval = 100 } = {}) {
		this.host = host
		this.events = new EventTarget()
		this.responseCallbackMap = new Map()
		this.bridge = undefined
		this.bridgeSend = undefined
		this.connection = undefined
		this.disposed = false
		this.sending = 0
		this.timer = host.setInterval(() => this.checkEmbedViewerState(), interval)
		this.checkEmbedViewerState()
	}

	get rootElement() {
		return this.application.rootElement
	}

	get ready() {
		return !this.disposed && Boolean(this.connection) &&
			this.host.ue?.daswebbridge === this.bridge &&
			this.bridge.onmessage === this.bridgeSend
	}

	disconnect() {
		if (!this.connection) return
		this.connection = undefined
		this.bridge = undefined
		this.bridgeSend = undefined
		this.events.dispatchEvent(new Event('disconnect'))
	}

	checkEmbedViewerState() {
		if (this.disposed) return
		const nextBridge = this.host.ue?.daswebbridge
		const nextSend = nextBridge?.onmessage
		if (this.connection && (nextBridge !== this.bridge || nextSend !== this.bridgeSend)) {
			this.disconnect()
			// 让调用方先清理旧会话，再通知新连接。
			if (typeof nextSend === 'function') queueMicrotask(() => this.checkEmbedViewerState())
			return
		}
		if (this.connection || typeof nextSend !== 'function') return
		this.bridge = nextBridge
		this.bridgeSend = nextSend
		this.connection = {}
		this.events.dispatchEvent(new Event('connect'))
	}

	sendMessage(message, chunkSize = 100000) {
		if (!this.ready) return false
		const jsonStr = JSON.stringify(message)
		const send = (str) => {
			const ue = this.host.ue
			if (ue?.daswebbridge) {
				ue.daswebbridge.onmessage(str)
			}
		}

		this.sending++
		try {
			if (jsonStr.length <= chunkSize) {
				send(jsonStr)
				return
			}

			const chunks = []
			for (let i = 0; i < jsonStr.length; i += chunkSize) {
				chunks.push(jsonStr.slice(i, i + chunkSize))
			}

			send('BEGIN' + chunks[0])
			for (let i = 1; i < chunks.length - 1; i++) {
				send(chunks[i])
			}
			send(chunks[chunks.length - 1] + 'END')
		} finally {
			this.sending--
		}
	}

	onMessage(message) {
		if (!this.ready) return
		if (!this.sending) {
			for (let [key, value] of this.responseCallbackMap) {
				if (typeof value === 'function') {
					value(message)
				}
			}
			return
		}
		const session = this.connection
		const subscriptions = Array.from(this.responseCallbackMap.entries())
		// 原 SDK 在发送后登记 commandID，同步原生回包需延后派发。
		queueMicrotask(() => {
			if (!this.ready || this.connection !== session) return
			for (const [key, callback] of subscriptions) {
				if (this.responseCallbackMap.get(key) === callback && typeof callback === 'function') {
					callback(message)
				}
			}
		})
	}

	addResponseEventListener(strKye, callback)
	{
		this.responseCallbackMap.set(strKye, callback)
	}

	removeResponseEventListener(strKye)
	{
		this.responseCallbackMap.delete(strKye)
	}

	
	setResolution(width, height) {
		sendCommand({
			Resolution: { Width: width, Height: height },
		})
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

export default EmbedViewer
