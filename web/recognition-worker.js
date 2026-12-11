// Each job owns its worker. Cancelling or replacing an image releases the session.
async function readAsset(path) {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`${path}（HTTP ${response.status}）`);
  return response;
}

async function unpack(name, type) {
  const blob = await (await readAsset('./vision/' + name)).blob();
  const magic = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
  // Some static hosts serve .gz with Content-Encoding and the browser decodes it.
  if (magic[0] !== 0x1f || magic[1] !== 0x8b) return blob.slice(0, blob.size, type);
  if (typeof DecompressionStream === 'undefined') throw new Error('浏览器缺少 gzip 解压支持');
  const stream = blob.stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream, {headers: {'Content-Type': type}}).blob();
}

async function createSession(model, runtime) {
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.proxy = false;
  const url = URL.createObjectURL(runtime);
  try {
    ort.env.wasm.wasmPaths = {'ort-wasm-simd.wasm': url};
    return await ort.InferenceSession.create(model, {executionProviders: ['wasm']});
  } finally {
    URL.revokeObjectURL(url);
  }
}

self.onmessage = async ({data: {pixels, width, height}}) => {
  let stage = '加载识别引擎';
  try {
    importScripts('./vision/ort.wasm.min.js');
    stage = '读取或解压推理引擎';
    const runtime = await unpack('ort-wasm-simd.wasm.gz', 'application/wasm');
    stage = '读取或解压手牌模型';
    const model = await (await unpack('hand.onnx.gz', 'application/octet-stream')).arrayBuffer();
    stage = '初始化识别引擎';
    const session = await createSession(new Uint8Array(model), runtime);
    stage = '读取牌面标签';
    const labels = await (await readAsset('./vision/labels.json')).json();
    stage = '加载图像处理模块';
    const module = await WebAssembly.instantiate(await (await readAsset('./pkg/riichi_settlement.wasm')).arrayBuffer());
    self.postMessage({status: '正在识别牌面…'});
    stage = '处理图片';
    const wasm = module.instance.exports;
    const rgba = wasm.vision_pixels(width, height);
    if (!rgba || pixels.byteLength !== width * height * 4) throw new Error('图片尺寸无效');
    new Uint8Array(wasm.memory.buffer, rgba, pixels.byteLength).set(new Uint8Array(pixels));
    const ptr = wasm.vision_input();
    const input = new ort.Tensor('float32', new Float32Array(wasm.memory.buffer, ptr, 3*640*640), [1,3,640,640]);
    stage = '运行手牌模型';
    const result = (await session.run({[session.inputNames[0]]: input}))[session.outputNames[0]];
    stage = '解析识别结果';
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
    const detail = String(error?.message || error).replace(/\s+/g, ' ').slice(0, 240);
    self.postMessage({error:`${stage}失败。${detail}`});
  }
};
