import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {initSync, score_hand} from '../dist/pkg/agari_wasm.js';
import {prepare, sample, parseHand, splitWin} from '../dist/hand.js';

const dir=new URL('../dist/pkg/',import.meta.url);
initSync({module:await readFile(new URL('agari_wasm_bg.wasm',dir))});
const {instance}=await WebAssembly.instantiate(await readFile(new URL('riichi_settlement.wasm',dir)));
const settle=instance.exports.payer_amount;
function score(s) {
  const r=score_hand(prepare(s).request);
  assert.equal(r.success,true,r.error);
  return r.result;
}
test('both input lengths preserve the actual winning tile and its red identity',()=>{
  const s=sample(4), full='123m22406p234789s';
  assert.equal(score(s).payment.total,7700);
  assert.equal(score({...s,hand:full}).payment.total,7700);
  assert.equal(score({...s,hand:full,win:'2p'}).payment.total,5200);
  assert.equal(score({...s,hand:full,win:'0p'}).dora.aka,1);
  assert.throws(()=>prepare({...s,hand:full,win:'5p'}),/未包含/);
  assert.equal(splitWin(parseHand(full),'0p').loose.length,13);
});
test('seven pairs, thirteen orphans, ankan and no-yaku are distinct results',()=>{
  const basic={...sample(4),riichi:'none',dora:'',ura:''};
  const pairs=score({...basic,hand:'1122m3344p6677s55z',win:'5z'});
  assert.deepEqual([pairs.total_han,pairs.fu,pairs.payment.total],[2,25,1600]);
  const heaven=score({...basic,hand:'119m19p19s1234567z',seat:0,win:'',method:'tsumo',special:'tenhou'});
  assert.equal(heaven.payment.total,144000);
  const kan=score({...basic,hand:'123m789p23s22z[1111z]',win:'4s'});
  assert.ok(kan.fu>=60);
  const open={...basic,hand:'123m22p23478s(406p)',win:'9s'};
  assert.match(score_hand(prepare(open).request).error,/no valid yaku/i);
});
test('physical tile counts, indicators, open hands and sanma restrictions',()=>{
  const s=sample(4);
  for(const hand of ['(888z)','[123m]','(124m)','123m!']) assert.throws(()=>parseHand(hand));
  assert.throws(()=>prepare({...s,dora:'00p'}),/赤五/);
  assert.throws(()=>prepare({...s,hand:'123m22p23478s(406p)'}),/副露后/);
  assert.throws(()=>prepare({...s,mode:3}),/三麻牌墙/);
  assert.throws(()=>prepare({...sample(3),hand:'22s345789s123p(406p)',riichi:'none',ura:''}),/不能吃牌/);
  assert.throws(()=>prepare({...s,honba:-1}),/本场/);
  const sanma=score(sample(3));
  assert.deepEqual(sanma.payment,{total:6000,from_discarder:undefined,from_dealer:4000,from_non_dealer:2000});
  assert.equal(sanma.dora.nuki,1);
  assert.equal(settle(3,1,4,0,4000,4,0,1),4100);
});
test('mixed yakuman and responsibility preserve other yakuman payments',()=>{
  const s={...sample(3),hand:'111z2z(555z)(666z)(777z)',win:'2z',seat:2,method:'tsumo',
    riichi:'none',ura:'',dora:'9m',nuki:0};
  const r=score(s);
  assert.equal(r.payment.total,48000);
  assert.equal(settle(3,2,4,1,r.payment.from_non_dealer,1,1,1),32200);
  assert.equal(settle(3,2,4,0,r.payment.from_dealer,1,1,1),16000);
});
