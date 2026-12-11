import test from 'node:test';
import assert from 'node:assert/strict';
import {adjustCrop, sourcePixels, rotatedSize} from '../web/photo-crop.js';

const strip = {left:0.125, top:0.5, right:0.875, bottom:0.625};

test('rotation keeps the whole photo for fractional angles and exact quarter turns', () => {
  assert.deepEqual(rotatedSize(1009,213,90),{width:213,height:1009});
  assert.deepEqual(rotatedSize(1009,213,-180),{width:1009,height:213});
  assert.deepEqual(rotatedSize(100,50,22.5),{width:112,height:85});
  assert.deepEqual(rotatedSize(100,50,-22.5),rotatedSize(100,50,22.5));
});

test('moving a hand strip to an image boundary preserves its size', () => {
  const moved = adjustCrop(strip, 'move', 0.5, -0.75, 0.01, 0.01);
  assert.deepEqual(moved, {left:0.25, top:0, right:1, bottom:0.125});
});

test('opposite corners stay fixed when resizing a thin hand strip', () => {
  const lower = adjustCrop(strip, 'se', 1, 1, 0.01, 0.01);
  assert.deepEqual(lower, {...strip, right:1, bottom:1});
  const upper = adjustCrop(strip, 'nw', 1, 1, 0.0625, 0.03125);
  assert.deepEqual(upper, {...strip, left:0.8125, top:0.59375});
});

test('crop uses original photo pixels and keeps a subpixel edge selection in bounds', () => {
  assert.deepEqual(sourcePixels(strip, 4000, 3000), {x:500, y:1500, width:3000, height:375});
  const corner = {left:0.99999, top:0.99999, right:1, bottom:1};
  assert.deepEqual(sourcePixels(corner, 4000, 3000), {x:3999, y:2999, width:1, height:1});
});
