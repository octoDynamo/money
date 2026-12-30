// Runs the embedding model in a background thread so typing never stutters.
import { env, pipeline } from '@huggingface/transformers'
import { ANDROID, IPHONE } from './platform'
import { ensureModel, modelBase, modelCache } from '../local/modelStore.js'
// The runtime's wasm, emitted by Vite as one of the app's own files (ORT's JS loader is bundled in).
import ortWasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url'

if (ANDROID) {
  // Android app: the model and the runtime ship inside the APK. Nothing is fetched from the network
  // (the app has no internet permission anyway), and nothing is copied into a browser cache.
  const here = (path) => new URL(path, self.location.origin).href
  env.allowRemoteModels = false
  env.allowLocalModels = true
  env.localModelPath = here('/models/')
  env.useBrowserCache = false
  env.useWasmCache = false // load the runtime from its file, not from a blob: URL (blocked by the app's CSP)
  env.backends.onnx.wasm.wasmPaths = { wasm: here(ortWasmUrl) } // no mjs: use the loader bundled into this worker
  env.backends.onnx.wasm.numThreads = 1
} else if (IPHONE) {
  // iPhone Home Screen app: the model is downloaded once, in pieces, into the app's own storage
  // (src/local/modelStore.js) and read from there, offline. Nothing comes from Hugging Face.
  env.allowRemoteModels = false
  env.allowLocalModels = true
  env.localModelPath = modelBase
  env.useBrowserCache = false
  env.useCustomCache = true
  env.customCache = modelCache
  env.useWasmCache = false // the runtime is precached by the service worker
  env.backends.onnx.wasm.wasmPaths = { wasm: new URL(ortWasmUrl, self.location.origin).href }
  env.backends.onnx.wasm.numThreads = 1
} else {
  env.allowLocalModels = false // always fetch from the Hugging Face hub, then use the browser cache
}

let extractor = null
let prefix = ''

self.onmessage = async ({ data }) => {
  const { id, type } = data
  try {
    if (type === 'load') {
      if (IPHONE) await ensureModel((loaded, total) => self.postMessage({ type: 'progress', loaded, total, file: 'model' }))
      extractor = await pipeline('feature-extraction', data.model, {
        dtype: 'q8',
        device: 'wasm',
        progress_callback: (p) => {
          if (p.status === 'progress' && p.total) self.postMessage({ type: 'progress', loaded: p.loaded, total: p.total, file: p.file })
        },
      })
      prefix = data.prefix ?? ''
      self.postMessage({ id, type: 'done' })
    } else if (type === 'embed') {
      const out = await extractor(data.texts.map((t) => prefix + t), { pooling: 'mean', normalize: true })
      self.postMessage({ id, type: 'done', vectors: out.tolist() })
    }
  } catch (err) {
    self.postMessage({ id, type: 'error', message: String(err?.message ?? err) })
  }
}
