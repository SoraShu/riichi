import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {createContext, runInContext} from 'node:vm';

const site = new URL('../dist/', import.meta.url);

test('the packaged worker can run the real model offline without shared Wasm memory', async () => {
  let result;
  const context = createContext({
    console, Blob, URL, Response, DecompressionStream, TextEncoder, TextDecoder, performance,
    location: {href: 'https://offline.test/recognition-worker.js'},
    async fetch(path) {
      if (path.startsWith('blob:')) return fetch(path);
      return new Response(await readFile(new URL(path, site)));
    },
    importScripts(path) {
      runInContext(readFileSync(new URL(path, site), 'utf8'), context);
    },
    postMessage(message) { result = structuredClone(message); },
  });
  runInContext(`
    self = globalThis;
    WebAssembly.Memory = class extends WebAssembly.Memory {
      constructor(options) {
        if (options.shared) throw new RangeError('Shared Wasm memory is unavailable');
        super(options);
      }
    };
  `, context);
  runInContext(readFileSync(new URL('recognition-worker.js', site), 'utf8'), context);
  await context.onmessage({data: {width: 1, height: 1, pixels: new ArrayBuffer(4)}});
  assert.deepEqual(result, {hits: [], suggestions: []});
});
