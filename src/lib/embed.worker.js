// Runs the embedding model in a background thread so typing never stutters.
import { env, pipeline } from '@huggingface/transformers'

env.allowLocalModels = false // always fetch from the Hugging Face hub, then use the browser cache

let extractor = null
let prefix = ''

self.onmessage = async ({ data }) => {
  const { id, type } = data
  try {
    if (type === 'load') {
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
