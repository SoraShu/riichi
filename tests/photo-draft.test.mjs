import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PhotoDraft} from '../dist/photo-draft.js';

const photo = tiles => new PhotoDraft(tiles.map(tile=>({tile,box:null,score:0.8})));

test('prepends and before/after inserts preserve physical tile identities', () => {
  const draft = photo(['4m','5m']);
  draft.setWinner(1,'ron');
  const start = draft.add('1m',null,'before');
  draft.add('2m',start,'after');
  draft.add('3m',0,'before');
  assert.deepEqual(draft.tiles.map(t=>t.tile),['1m','2m','3m','4m','5m']);
  assert.equal(draft.toHand(4).win,'5m');
});

test('confirmed gap becomes an editable box between its neighbors', () => {
  const box = x=>({x,y:0,w:0.1,h:1});
  const draft = new PhotoDraft([{tile:'2m',box:box(0.1)}, {tile:'8m',box:box(0.3)}]);
  const gap = box(0.2);
  draft.acceptBox('7m',gap);
  assert.deepEqual(draft.tiles.map(t=>t.tile),['2m','7m','8m']);
  assert.equal(draft.tiles[1].box, gap);
});

test('red winning tile and a called sequence retain their distinct physical copies', () => {
  const draft=photo(['4p','5p','6p','0p','4s']);
  draft.setGroup(new Set([0,1,2]),false,4);
  draft.setWinner(3,'ron');
  assert.deepEqual(draft.toHand(4), {hand:'4s (456p)', win:'0p', method:'ron', open:true});
  assert.throws(()=>draft.setWinner(1,'tsumo'),/散牌/);
  assert.throws(()=>draft.setGroup(new Set([1,2,3]),false,4),/还原/);
  draft.setWinner(4,'tsumo');
  assert.deepEqual(draft.toHand(4), {hand:'0p (456p)',win:'4s',method:'tsumo',open:true});
});

test('corrections and insertions preserve identities; deleting a member dissolves its group', () => {
  const draft=photo(['1m',null,'3m','1z']);
  assert.throws(()=>draft.toHand(4),/未知/);
  draft.tiles[1].tile='2m';
  assert.throws(()=>draft.setGroup(new Set([0,1,2]),false,3),/三麻不能吃/);
  draft.setGroup(new Set([0,1,2]),false,4);
  draft.setWinner(3,'tsumo');
  const added=draft.add('9m',1);
  assert.deepEqual(draft.tiles.map(t=>t.id),[0,1,added,2,3]);
  draft.remove(new Set([1,3]));
  assert.deepEqual(draft.toHand(4),{hand:'193m',win:'',method:null,open:false});
});

test('fourth kan tile counts physically but not as an extra concealed tile', () => {
  const draft=photo(['9s','9s','9s','9s','1m','2m','3m','4p','0p','6p','7s','8s','9p','9p','6s']);
  draft.setGroup(new Set([0,1,2,3]),true,4);
  const hand=draft.toHand(4);
  assert.equal(hand.open,false);
  assert.match(hand.hand,/\[9999s\]/);
  draft.add('1z');
  assert.throws(()=>draft.toHand(4),/牌数过多/);
  draft.release(new Set([0]));
  assert.equal(draft.groups.length,0);
});
