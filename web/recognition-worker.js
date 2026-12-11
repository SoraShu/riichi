// Each job owns its worker. Cancelling or replacing an image releases the session.
import * as ort from './vision/ort.wasm.min.mjs';

async function unpack(name) {
  const response = await fetch(new URL('./vision/' + name, import.meta.url));
  if (!response.ok) throw new Error(`无法读取 ${name}（HTTP ${response.status}）`);
  const stream = response.body.pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function createSession() {
  const [model, runtime] = await Promise.all([
    unpack('hand.onnx.gz'),
    unpack('ort-wasm-simd-threaded.wasm.gz'),
  ]);
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.proxy = false;
  ort.env.wasm.wasmPaths = new URL('./vision/', import.meta.url).href;
  ort.env.wasm.wasmBinary = runtime;
  return ort.InferenceSession.create(model, {executionProviders: ['wasm']});
}

self.onmessage = async ({data: {pixels, width, height}}) => {
  try {
    const [session, labels, module] = await Promise.all([
      createSession(),
      fetch('./vision/labels.json').then(r => r.json()),
      fetch('./pkg/riichi_settlement.wasm').then(r => r.arrayBuffer()).then(bytes => WebAssembly.instantiate(bytes)),
    ]);
    self.postMessage({status: '正在识别牌面…'});
    const wasm = module.instance.exports;
    const rgba = wasm.vision_pixels(width, height);
    if (!rgba || pixels.byteLength !== width * height * 4) throw new Error('图片尺寸无效');
    new Uint8Array(wasm.memory.buffer, rgba, pixels.byteLength).set(new Uint8Array(pixels));
    const ptr = wasm.vision_input();
    const input = new ort.Tensor('float32', new Float32Array(wasm.memory.buffer, ptr, 3*640*640), [1,3,640,640]);
    const result = (await session.run({[session.inputNames[0]]: input}))[session.outputNames[0]];
    if (result.dims.join(',') !== '1,42,8400' || labels.length !== 38) throw new Error('模型输出格式不符');
    const prediction = wasm.vision_predictions();
    new Float32Array(wasm.memory.buffer, prediction, result.data.length).set(result.data);
    const count = wasm.vision_decode();
    const boxes = new Float32Array(wasm.memory.buffer, wasm.vision_boxes(), count*6);
    const hits = [], suggestions = [];
    for (let i = 0; i < count; i++) {
      const [x,y,w,h,category,score] = boxes.subarray(i*6, i*6+6);
      const box = {x,y,w,h};
      if (category === labels.length) suggestions.push(box);
      else hits.push({box, tile:labels[category]==='UNKNOWN' ? null : labels[category], score});
    }
    self.postMessage({hits,suggestions});
  } catch (error) {
    console.error('Hand recognition failed', error);
    self.postMessage({error:'识别失败。请确认离线资源已就绪，或重新联网后再试。'});
  }
};
