// MPSZ uses one digit per physical tile, including zero for the red five.
export const suits = 'mpsz';
export const winds = ['east', 'south', 'west', 'north'];
export const windLabels = ['东', '南', '西', '北'];
const digits = '〇一二三四五六七八九';
export const normal = t => t.replace(/^0/, '5');
export function tileName(t) {
  const [n, suit] = t;
  if (suit === 'z') return '东南西北白发中'[Number(n) - 1];
  return (n === '0' ? '赤五' : digits[n]) + {m:'万',p:'筒',s:'索'}[suit];
}
function requireThat(ok, message) {
  if (!ok) throw new Error(message);
}
const clean = text => text.normalize('NFKC').replace(/\s+/g, '').toLowerCase();
export function tiles(text) {
  const s = clean(text);
  requireThat(/^(?:[0-9]+[mps]|[1-7]+z)*$/.test(s), '牌串格式有误。数牌用 1–9，赤五用 0，字牌用 1–7z。');
  return [...s.matchAll(/(\d+)([mpsz])/g)].flatMap(([,ns,suit]) => [...ns].map(n => n + suit));
}
export function compact(list) {
  const groups = [];
  for (const [n,suit] of list) {
    if (groups.at(-1)?.suit !== suit) groups.push({suit, digits:''});
    groups.at(-1).digits += n;
  }
  return groups.map(g => g.digits + g.suit).join('');
}
export function makeGroup(list, closed) {
  const sorted = [...list].sort((a,b) => normal(a).localeCompare(normal(b)));
  const same = list.every(t => normal(t) === normal(list[0]));
  const seq = sorted.length === 3 && ['m','p','s'].includes(sorted[0][1])
    && sorted.every((t,i) => t[1] === sorted[0][1] && +normal(t)[0] === +normal(sorted[0])[0] + i);
  requireThat(closed ? list.length === 4 && same : (same && [3,4].includes(list.length)) || seq,
    closed ? '暗杠需要四张同种牌。' : '明面子需要同色顺子、三张同牌或四张同牌。');
  return {list: sorted, closed, type: closed ? '暗杠' : seq ? '吃' : list.length === 3 ? '碰' : '明杠'};
}
export function parseHand(text) {
  const s = clean(text);
  const parts = s.match(/\([^()[\]]*\)|\[[^()[\]]*\]|[0-9mpsz]+/g) || [];
  requireThat(parts.join('') === s, '请检查副露括号。吃碰或明杠用 ( )，暗杠用 [ ]。');
  const loose = [], groups = [];
  for (const part of parts) {
    if ('(['.includes(part[0])) groups.push(makeGroup(tiles(part.slice(1,-1)), part[0] === '['));
    else loose.push(...tiles(part));
  }
  requireThat(groups.length <= 4, '一手牌最多有四组已宣告面子。');
  return {loose, groups};
}
export function groupCode(g) {
  return g.closed ? '[' + compact(g.list) + ']' : '(' + compact(g.list) + ')';
}
export function handText(loose, groups) {
  return [compact(loose), ...groups.map(groupCode)].filter(Boolean).join(' ');
}
export function inventory(list, mode) {
  const all = new Map(), physical = new Map();
  for (const t of list) {
    requireThat(!(mode === 3 && /[02345678]m/.test(t)), '三麻牌墙没有二万至八万。');
    const key = normal(t);
    all.set(key,(all.get(key)||0)+1);
    physical.set(t,(physical.get(t)||0)+1);
    requireThat(all.get(key) <= 4, tileName(key) + '超过四张，请同时检查指示牌和拔北。');
    if (t[1] !== 'z' && t[0] === '0') requireThat(physical.get(t) <= 1, '同花色的赤五最多一张。');
    if (t[1] !== 'z' && t[0] === '5') requireThat(physical.get(t) <= 3, '每色只有三张普通五，第四张请录为赤五。');
  }
}
export function splitWin(parsed, win) {
  const loose = [...parsed.loose];
  const full = loose.length === 14 - 3*parsed.groups.length;
  const index = full ? loose.lastIndexOf(win) : -1;
  if (index !== -1) loose.splice(index,1);
  return {loose, full, removed:index !== -1};
}
export function prepare(state) {
  const parsed = parseHand(state.hand);
  const winList = tiles(state.win);
  const first = state.special === 'tenhou';
  requireThat(winList.length <= 1, '和牌张只能填写一张。');
  const win = winList[0] || '';
  requireThat(parsed.loose.length > 0, '请先录入手牌。');
  requireThat(first || win, '请选择和牌张。');
  const needed = 14 - 3*parsed.groups.length;
  const {loose, full, removed} = splitWin(parsed, win);
  if (!full) requireThat(!!win && loose.length === needed - 1,
    '当前需要 ' + (needed - 1) + ' 张散牌和一张和牌张，或直接录入 ' + needed + ' 张含和牌张的散牌。');
  if (full && win) requireThat(removed, '完整牌串未包含这张和牌张，请检查牌种和赤五。');
  const complete = full ? parsed.loose : [...loose,win];
  const dora = tiles(state.dora), ura = tiles(state.ura);
  const open = parsed.groups.some(g => !g.closed);
  requireThat(state.mode !== 3 || !parsed.groups.some(g => g.type === '吃'), '雀魂三麻不能吃牌。');
  requireThat(!open || state.riichi === 'none', '副露后不能立直。');
  requireThat(state.riichi !== 'none' || !ura.length, '只有立直和牌才能使用里宝指示牌。');
  requireThat(dora.length <= 5 && ura.length <= 5, '同类指示牌最多五张。');
  requireThat(ura.length <= dora.length, '里宝指示牌数不能超过表指示牌数。');
  for (const [value, max, label] of [[state.nuki,4,'拔北'],[state.honba,999,'本场'],[state.sticks,999,'供托']]) {
    requireThat(Number.isInteger(value) && value >= 0 && value <= max, label + '数量须为 0 至 ' + max + ' 的整数。');
  }
  const tsumo = state.method === 'tsumo';
  const riichi = state.riichi !== 'none';
  const special = state.special;
  requireThat(!state.ippatsu || (riichi && !['rinshan','tenhou','chiihou'].includes(special)), '一发需要立直，且不能与该特殊和牌条件并用。');
  if (first || special === 'chiihou') {
    requireThat(tsumo && !riichi && !parsed.groups.length && !state.nuki && (first === (state.seat === 0)),
      first ? '天和须为庄家起手自摸，且无立直、杠或拔北。' : '地和须为闲家第一巡自摸，且无立直、杠或拔北。');
  }
  if (special === 'rinshan') requireThat(tsumo && (parsed.groups.some(g => g.list.length === 4) || state.nuki > 0), '岭上开花需要开杠或拔北后的补牌自摸。');
  if (special === 'chankan') requireThat(!tsumo, '抢杠需选荣和。');
  requireThat(state.mode === 3 || !state.nuki, '只有三麻可以拔北。');
  requireThat([0,1,2,3].slice(0,state.mode).includes(state.seat), '请检查自风。');
  if (!tsumo) requireThat(state.from !== state.seat && state.from >= 0 && state.from < state.mode, '请选择其他座位为放铳家。');
  inventory([...complete,...parsed.groups.flatMap(g=>g.list),...dora,...ura,...Array(state.nuki).fill('4z')],state.mode);
  const hand = handText(complete,parsed.groups);
  return {parsed, request:{
    hand, winning_tile:first ? null : normal(win), rules:{variant:state.mode === 3?'Sanma':'Yonma'},
    is_tsumo:tsumo, is_riichi:riichi, is_double_riichi:state.riichi === 'double', is_ippatsu:state.ippatsu,
    round_wind:winds[state.round],seat_wind:winds[state.seat],dora_indicators:dora.map(normal),
    ura_dora_indicators:ura.map(normal),nukidora:state.nuki,is_last_tile:special==='last',
    is_rinshan:special==='rinshan',is_chankan:special==='chankan',is_tenhou:first,is_chiihou:special==='chiihou'
  }};
}
export function sample(mode) {
  return {mode, hand:mode === 4 ? '123m22406p23478s' : '123406p2234578s',win:'9s',
    dora:mode === 4 ? '2m':'9m',ura:mode === 4 ? '6z':'1z',seat:1,round:0,from:2,
    method:mode === 4?'ron':'tsumo',riichi:'single',ippatsu:false,special:'none',
    nuki:mode === 4?0:1,honba:0,sticks:1,pao:-1};
}
