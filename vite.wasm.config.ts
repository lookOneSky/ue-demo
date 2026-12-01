import { defineConfig, type Plugin } from 'vite'
import vue from '@vitejs/plugin-vue'
import postcss from 'postcss'

declare const process: {
  cwd: () => string
}

function scopeWasmStyles(): Plugin {
  return {
    name: 'scope-das-wasm-styles',
    enforce: 'post',
    async generateBundle(_, bundle) {
      for (const asset of Object.values(bundle)) {
        if (asset.type !== 'asset' || !asset.fileName.endsWith('.css') || typeof asset.source !== 'string') continue
        const root = postcss.parse(asset.source)
        const animations = new Map<string, string>()
        root.walkAtRules(/^(?:-\w+-)?keyframes$/, rule => {
          const name = rule.params.trim()
          const scopedName = `das-wasm-demo-${name}`
          animations.set(name, scopedName)
          rule.params = scopedName
        })
        root.walkRules(rule => {
          let parent = rule.parent
          while (parent) {
            if (parent.type === 'atrule' && /keyframes$/.test(parent.name)) return
            parent = parent.parent
          }
          rule.selectors = rule.selectors.map(selector => {
            const trimmed = selector.trim()
            if (/^\.das-wasm-demo(?=[\s.#:[>+~]|$)/.test(trimmed)) return trimmed
            const rootSelector = /^(?::root|html|body|#app)(?=[\s.#:[>+~]|$)/
            if (!rootSelector.test(trimmed)) return `.das-wasm-demo ${trimmed}`
            return trimmed.replace(rootSelector, '.das-wasm-demo')
              .replace(/^(\.das-wasm-demo)(?:\s+(?::root|html|body|#app))+(?=[\s.#:[>+~]|$)/, '$1')
          })
        })
        root.walkDecls(/^(?:-\w+-)?animation(?:-name)?$/, declaration => {
          declaration.value = declaration.value.split(/(\s+|,)/).map(token => animations.get(token) || token).join('')
        })
        asset.source = root.toString()
      }
    },
  }
}

export default defineConfig({
  base: './',
  publicDir: false,
  define: {
    'process.env.NODE_ENV': JSON.stringify('production'),
    __UE_DEMO_PROJECT_ROOT__: JSON.stringify(process.cwd())
  },
  plugins: [vue(), scopeWasmStyles()],
  build: {
    outDir: 'dist-wasm',
    cssCodeSplit: false,
    lib: {
      entry: 'src/DasWasm.ts',
      formats: ['es'],
      fileName: () => 'das-api-demo.js',
      cssFileName: 'das-api-demo',
    },
    rollupOptions: {
      output: {
        inlineDynamicImports: true,
      },
    },
  },
})
