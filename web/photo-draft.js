import {makeGroup, handText, inventory} from './hand.js';

// IDs refer to physical tiles so identical copies can have different roles.
export class PhotoDraft {
  constructor(hits = []) {
    this.tiles = hits.map((hit,id) => ({...hit,id}));
    this.nextId = hits.length;
    this.groups = [];
    this.winner = null;
    this.method = null;
  }
  add(tile, anchorId = null, side = 'after', box = null) {
    const id = this.nextId++;
    const pos = this.tiles.findIndex(t => t.id === anchorId);
    const index = side === 'before' ? Math.max(0,pos) : (pos < 0 ? this.tiles.length : pos+1);
    this.tiles.splice(index, 0, {id,tile,box,score:null});
    return id;
  }
  acceptBox(tile, box) {
    const next = this.tiles.find(t => t.box && t.box.x+t.box.w/2 > box.x+box.w/2);
    return this.add(tile, next?.id, next ? 'before' : 'after', box);
  }
  release(ids) {
    this.groups = this.groups.filter(group => !group.ids.some(id => ids.has(id)));
    if (ids.has(this.winner)) { this.winner = null; this.method = null; }
  }
  remove(ids) {
    this.release(ids);
    this.tiles = this.tiles.filter(t => !ids.has(t.id));
  }
  setGroup(ids, closed, mode) {
    const members = this.tiles.filter(t => ids.has(t.id));
    if (members.some(t => !t.tile)) throw new Error('请先修正这组中的未知牌。');
    if (this.groups.some(group => group.ids.some(id => ids.has(id))) || ids.has(this.winner))
      throw new Error('请先将已标记的牌还原为散牌。');
    if (this.groups.length === 4) throw new Error('一手牌最多四组面子。');
    const group = makeGroup(members.map(t => t.tile),closed);
    if (mode === 3 && group.type === '吃') throw new Error('三麻不能吃牌。');
    this.groups.push({ids:members.map(t => t.id),closed});
  }
  setWinner(id,method) {
    if (this.groups.some(group => group.ids.includes(id))) throw new Error('和牌张须从散牌中选择。');
    this.winner = id;
    this.method = method;
  }
  toHand(mode) {
    if (!this.tiles.length) throw new Error('请先添加手牌。');
    const all = this.tiles.map(t => t.tile);
    if (all.includes(null)) throw new Error('请修正或移除标有问号的未知牌。');
    inventory(all,mode);
    const byId = new Map(this.tiles.map(t => [t.id,t.tile]));
    const groups = this.groups.map(g => makeGroup(g.ids.map(id => byId.get(id)), g.closed));
    if (mode === 3 && groups.some(g => g.type === '吃')) throw new Error('三麻不能吃牌。');
    const grouped = new Set(this.groups.flatMap(g => g.ids));
    const concealed = this.tiles.filter(t => !grouped.has(t.id));
    if (concealed.length + 3*groups.length > 14)
      throw new Error('牌数过多。请移除多识别的牌，或将四张杠牌标为一组。');
    return {
      hand:handText(concealed.filter(t => t.id !== this.winner).map(t => t.tile),groups),
      win:byId.get(this.winner) || '', method:this.method, open:groups.some(g => !g.closed),
    };
  }
}
