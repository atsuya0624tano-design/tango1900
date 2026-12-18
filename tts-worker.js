// 高品質の声（Kokoro）をブラウザの中で動かすための作業用スクリプト（Web Worker）
// 最初の1回だけ音声モデル（約90MB）をダウンロードし、あとはブラウザに保存されたものを使います。
const MODEL = 'onnx-community/Kokoro-82M-v1.0-ONNX';
const LIB = 'https://cdn.jsdelivr.net/npm/kokoro-js@1.2.1/dist/kokoro.web.js';
let tts = null, loading = null, chain = Promise.resolve();

function load() {
  if (tts) return Promise.resolve(tts);
  if (!loading) {
    loading = (async () => {
      const { KokoroTTS } = await import(LIB);
      tts = await KokoroTTS.from_pretrained(MODEL, {
        dtype: 'q8',
        device: 'wasm',
        progress_callback: p => {
          if (p && p.status === 'progress') postMessage({ type: 'progress', file: p.file, loaded: p.loaded || 0, total: p.total || 0 });
        },
      });
      postMessage({ type: 'ready' });
      return tts;
    })().catch(err => { loading = null; postMessage({ type: 'error', message: String((err && err.message) || err) }); throw err; });
  }
  return loading;
}

self.onmessage = e => {
  const m = e.data || {};
  if (m.type === 'load') { load().catch(() => {}); return; }
  if (m.type === 'gen') {
    // 1つずつ順番に作る（同時に作ると重くなるため）
    chain = chain.then(async () => {
      try {
        const t = await load();
        const audio = await t.generate(m.text, { voice: m.voice || 'am_michael', speed: m.speed || 0.9 });
        postMessage({ type: 'audio', id: m.id, text: m.text, blob: audio.toBlob() });
      } catch (err) {
        postMessage({ type: 'genError', id: m.id, text: m.text, message: String((err && err.message) || err) });
      }
    });
  }
};
