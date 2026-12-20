/* Smart Mouth — Roxie's TV voice engine.
   Runs in a background thread and turns text into real audio using a free
   neural voice (Piper). Because the audio plays inside the web page, it goes to
   the TV along with the music when you cast the tab.
   The voice model (~60 MB) downloads once, then is kept in the browser's cache. */
'use strict';
var ORT_BASE = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.18.0/dist/';
var PHON_BASE = 'https://cdn.jsdelivr.net/npm/@diffusionstudio/piper-wasm@1.0.0/build/';
var MODEL_HOSTS = [
  'https://huggingface.co/rhasspy/piper-voices/resolve/main/',
  'https://huggingface.co/diffusionstudio/piper-voices/resolve/main/'
];
var CACHE_NAME = 'smartmouth-voice-v1';

importScripts(ORT_BASE + 'ort.wasm.min.js', PHON_BASE + 'piper_phonemize.js');
ort.env.wasm.numThreads = 1;
ort.env.wasm.proxy = false;
ort.env.wasm.wasmPaths = ORT_BASE;

var session = null, config = null, loadedVoice = null, phonData = null, phonWasm = null;

async function cachedFetch(url, onProgress) {
  var cache = null;
  try {
    cache = await caches.open(CACHE_NAME);
    var hit = await cache.match(url);
    if (hit) { var b = await hit.arrayBuffer(); if (onProgress) onProgress(b.byteLength, b.byteLength); return b; }
  } catch (e) { cache = null; }
  var res = await fetch(url);
  if (!res.ok) throw new Error('HTTP ' + res.status + ' for ' + url.split('/').pop());
  var total = +(res.headers.get('Content-Length') || 0), got = 0, chunks = [];
  var reader = res.body.getReader();
  for (;;) {
    var r = await reader.read();
    if (r.done) break;
    chunks.push(r.value); got += r.value.length;
    if (onProgress) onProgress(got, total);
  }
  var blob = new Blob(chunks);
  if (cache) { try { await cache.put(url, new Response(blob)); } catch (e) {} }
  return await blob.arrayBuffer();
}

function voicePath(id) {            // en_US-amy-medium -> en/en_US/amy/medium/en_US-amy-medium
  var p = id.split('-');
  return p[0].split('_')[0] + '/' + p[0] + '/' + p[1] + '/' + p[2] + '/' + id;
}

async function load(voice, progress) {
  if (loadedVoice === voice && session) return;
  if (!phonData) {
    var both = await Promise.all([cachedFetch(PHON_BASE + 'piper_phonemize.data'), cachedFetch(PHON_BASE + 'piper_phonemize.wasm')]);
    phonData = both[0]; phonWasm = both[1];
  }
  var lastErr = null;
  for (var i = 0; i < MODEL_HOSTS.length; i++) {
    try {
      var base = MODEL_HOSTS[i] + voicePath(voice);
      var cfg = JSON.parse(new TextDecoder().decode(await cachedFetch(base + '.onnx.json')));
      var model = await cachedFetch(base + '.onnx', progress);
      session = await ort.InferenceSession.create(model, { executionProviders: ['wasm'] });
      config = cfg; loadedVoice = voice;
      return;
    } catch (e) { lastErr = e; }
  }
  throw lastErr || new Error('could not load voice');
}

function phonemize(text) {
  return new Promise(function (resolve, reject) {
    var done = false;
    createPiperPhonemize({
      print: function (line) {
        if (done) return;
        try { var ids = JSON.parse(line).phoneme_ids; if (ids) { done = true; resolve(ids); } } catch (e) {}
      },
      printErr: function () {},
      wasmBinary: phonWasm,
      getPreloadedPackage: function () { return phonData.slice(0); },
      locateFile: function (u) { return PHON_BASE + u; }
    }).then(function (mod) {
      mod.callMain(['-l', config.espeak.voice, '--input', JSON.stringify([{ text: text }]), '--espeak_data', '/espeak-ng-data']);
      setTimeout(function () { if (!done) reject(new Error('phonemizer gave no output')); }, 4000);
    }, reject);
  });
}

async function speak(text, speed) {
  var ids = await phonemize(text);
  var inf = config.inference || {};
  var feeds = {
    input: new ort.Tensor('int64', BigInt64Array.from(ids, function (x) { return BigInt(x); }), [1, ids.length]),
    input_lengths: new ort.Tensor('int64', BigInt64Array.from([BigInt(ids.length)]), [1]),
    scales: new ort.Tensor('float32', Float32Array.from([inf.noise_scale != null ? inf.noise_scale : 0.667, (inf.length_scale || 1) / (speed || 1), inf.noise_w != null ? inf.noise_w : 0.8]), [3])
  };
  if (config.speaker_id_map && Object.keys(config.speaker_id_map).length) feeds.sid = new ort.Tensor('int64', BigInt64Array.from([0n]), [1]);
  var out = await session.run(feeds);
  return { pcm: new Float32Array(out.output.data), sampleRate: config.audio.sample_rate };
}

// one job at a time, in order
var chain = Promise.resolve();
self.onmessage = function (e) {
  var m = e.data;
  chain = chain.then(async function () {
    try {
      if (m.cmd === 'load') {
        var last = 0;
        await load(m.voice, function (got, total) {
          var now = Date.now();
          if (now - last > 250 || got === total) { last = now; self.postMessage({ id: m.id, progress: total ? got / total : 0, mb: got / 1048576 }); }
        });
        self.postMessage({ id: m.id, ok: true });
      } else if (m.cmd === 'speak') {
        var r = await speak(m.text, m.speed);
        self.postMessage({ id: m.id, ok: true, pcm: r.pcm, sampleRate: r.sampleRate }, [r.pcm.buffer]);
      }
    } catch (err) {
      self.postMessage({ id: m.id, error: String((err && err.message) || err) });
    }
  });
};
