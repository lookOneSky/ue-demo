(function () {
  if (window.dasDemoInput) return

  const add = window.addEventListener
  const remove = window.removeEventListener
  const registrations = []
  const pressed = new Set()
  let host
  let canvas
  let handlerNames = ['keyEventHandlerFunc']

  function capture(options) {
    return typeof options === 'boolean' ? options : Boolean(options?.capture)
  }

  function find(type, listener, options) {
    return registrations.find(entry => entry.type === type && entry.listener === listener && entry.capture === capture(options))
  }

  function addListener(type, listener, options) {
    if (this !== window || !['keydown', 'keyup', 'keypress'].includes(type) || typeof listener !== 'function') {
      return add.call(this, type, listener, options)
    }
    const source = Function.prototype.toString.call(listener)
    const emscriptenHandler = handlerNames.includes(listener.name) || /\.currentEventHandler\s*=/.test(source) && /\.handlerFunc\s*\(/.test(source)
    if (!emscriptenHandler) {
      return add.call(this, type, listener, options)
    }
    let entry = find(type, listener, options)
    if (!entry) {
      const wrapped = function (event) {
        const key = event.code || event.keyCode || event.key
        const inWorkbench = host && event.target instanceof Node && host.contains(event.target) && !canvas.contains(event.target)
        const release = type === 'keyup' && pressed.has(key)
        if (inWorkbench && !release) return
        if (type === 'keydown') pressed.add(key)
        if (type === 'keyup') pressed.delete(key)
        return listener.call(this, event)
      }
      entry = { type, listener, options, capture: capture(options), wrapped }
      registrations.push(entry)
    }
    return add.call(this, type, entry.wrapped, options)
  }

  function removeListener(type, listener, options) {
    const entry = this === window && find(type, listener, options)
    if (entry) registrations.splice(registrations.indexOf(entry), 1)
    return remove.call(this, type, entry ? entry.wrapped : listener, options)
  }

  window.addEventListener = addListener
  window.removeEventListener = removeListener
  window.dasDemoInput = {
    configure(names) {
      if (Array.isArray(names) && names.every(name => typeof name === 'string')) handlerNames = names
    },
    setHost(nextHost, nextCanvas) {
      host = nextHost
      canvas = nextCanvas
    },
    clearHost() {
      host = undefined
      canvas = undefined
      pressed.clear()
    },
    dispose() {
      this.clearHost()
      for (const entry of registrations) {
        remove.call(window, entry.type, entry.wrapped, entry.options)
        add.call(window, entry.type, entry.listener, entry.options)
      }
      registrations.length = 0
      if (window.addEventListener === addListener) window.addEventListener = add
      if (window.removeEventListener === removeListener) window.removeEventListener = remove
      if (window.dasDemoInput === this) delete window.dasDemoInput
    },
  }
})()
