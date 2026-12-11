import {PhotoDraft} from './photo-draft.js';
import {mountPhotoCrop, drawPhoto} from './photo-crop.js';
import {tileName} from './hand.js';

const $ = id => document.getElementById('photo-'+id);

export function mountPhotoEditor({tileButton,buildPalette,mode,apply}) {
  let draft = new PhotoDraft(), selected = new Set(), adding = false;
  let sourceFile, sourceView, worker, generation = 0, busy = false;
  let insertSide = 'after', suggestions = [], pendingBox = null;
  const crop = mountPhotoCrop(recognize);
  const status = text => { $('status').textContent = text; };
  const error = text => { $('error').textContent = text; };
  function stopWorker() {
    generation++;
    worker?.terminate(); worker = null; busy = false;
  }
  function reset() {
    stopWorker(); crop.close();
    sourceFile = null; sourceView = null; pendingBox = null; suggestions = [];
    $('image').width = $('image').height = 1;
    draft = new PhotoDraft(); selected.clear(); adding = false;
    $('review').hidden = true;
    $('tiles').replaceChildren(); $('boxes').replaceChildren(); error('');
    status('图片在本机识别。“离线就绪”后可断网使用。');
  }
  function toggle(hit) {
    adding = false; pendingBox = null;
    if (selected.has(hit.id)) selected.delete(hit.id);
    else {
      if (!hit.tile) selected.clear();
      selected.add(hit.id);
    }
    error(''); render();
    if (!hit.tile && selected.has(hit.id)) $('palette-title').scrollIntoView({block:'nearest'});
  }
  function correct(tile) {
    if (pendingBox) {
      draft.acceptBox(tile, pendingBox);
      suggestions = suggestions.filter(box => box !== pendingBox);
      pendingBox = null;
    } else if (adding) {
      const id = draft.add(tile, [...selected][0], insertSide);
      selected = new Set([id]);
      insertSide = 'after';
    } else if (selected.size === 1) {
      const hit = draft.tiles.find(t => selected.has(t.id));
      hit.tile = tile; hit.score = null;
      selected.clear();
    }
    error(''); render();
  }
  function drawBox(box, text, label, kind, active, focusKey, click) {
    const button = document.createElement('button');
    button.className = 'photo-box '+kind;
    button.setAttribute('aria-label',label); button.setAttribute('aria-pressed',active);
    button.title = label; button.dataset.focusKey = focusKey; button.onclick = click;
    Object.assign(button.style, {left:box.x*100+'%',top:box.y*100+'%',width:box.w*100+'%',height:box.h*100+'%'});
    const badge = document.createElement('span');
    badge.textContent = text; button.append(badge); $('boxes').append(button);
  }
  function render() {
    const focus = document.activeElement?.dataset.focusKey;
    const members = new Map();
    draft.groups.forEach((g,i) => g.ids.forEach(id => members.set(id,(g.closed?'暗杠':'副露')+(i+1))));
    $('tiles').replaceChildren(); $('boxes').replaceChildren();
    for (const [index,hit] of draft.tiles.entries()) {
      const {id,tile,box,score} = hit;
      const active = selected.has(id);
      const role = members.get(id) || (id===draft.winner ? (draft.method==='ron'?'荣和':'自摸') : '');
      const uncertain = !tile || (score!==null && score<0.60);
      const label = [`第 ${index+1} 张`,tile?tileName(tile):'未知牌',role,
        score===null?'':`置信度 ${Math.round(score*100)}%`].filter(Boolean).join('，');
      const wrap=document.createElement('div');
      wrap.className='photo-token';
      const button = tile ? tileButton(tile,label,()=>toggle(hit)) : document.createElement('button');
      if (!tile) { button.className='tile'; button.textContent='？'; button.onclick=()=>toggle(hit); }
      button.setAttribute('aria-label',label);
      button.setAttribute('aria-pressed',active); button.title=label; button.dataset.focusKey='tile'+id;
      const caption=document.createElement('small');
      caption.textContent=[index+1,role || (!tile?'未知':uncertain?'待核':'')].filter(Boolean).join('·');
      if (uncertain) wrap.classList.add('uncertain');
      wrap.append(button,caption); $('tiles').append(wrap);
      if (box) {
        drawBox(box, tile ? index+1 : (index+1)+'？', label, tile?'':'unknown', active, 'box'+id, ()=>toggle(hit));
      }
    }
    suggestions.forEach((box,i) => drawBox(box, '＋', '疑似漏牌，点此补入', 'proposal', pendingBox===box, 'gap'+i, ()=>{
      pendingBox = pendingBox === box ? null : box;
      selected.clear(); adding=false; error(''); render();
      if (pendingBox) $('palette-title').scrollIntoView({block:'nearest'});
    }));
    const hints = [];
    const unknown = draft.tiles.filter(t=>!t.tile).length;
    if (unknown) hints.push(unknown+' 张未知牌，点带问号的编号框改牌。');
    if (suggestions.length) hints.push('虚线加号框是疑似漏牌，选框后点牌才会补入。');
    $('hints').hidden = !hints.length; $('hints').textContent = hints.join('');
    const n=selected.size;
    $('group').disabled=!(n===3 || n===4); $('kan').disabled=n!==4;
    $('remove').disabled=!n; $('ron').disabled=$('tsumo').disabled=n!==1;
    $('release').disabled=![...selected].some(id=>members.has(id) || id===draft.winner);
    $('deselect').disabled=!n && !adding && !pendingBox;
    $('add').disabled=busy;
    $('add').setAttribute('aria-pressed',adding);
    $('correction').hidden=!adding && !pendingBox && n!==1;
    $('insert').hidden=!adding;
    $('before').textContent=n?'在此牌前':'在开头';
    $('after').textContent=n?'在此牌后':'在末尾';
    for (const side of ['before','after']) $(side).setAttribute('aria-pressed',insertSide===side);
    const position=draft.tiles.findIndex(t=>selected.has(t.id))+1;
    let title = '替换第 '+position+' 张';
    if (pendingBox) title = '选择疑似漏牌的牌面';
    if (adding) title = position ? '在第 '+position+' 张'+(insertSide==='before'?'前':'后')+'补牌'
                                : (insertSide==='before'?'在开头补牌':'在末尾补牌');
    $('palette-title').textContent=title;
    $('apply').disabled=busy || !draft.tiles.length;
    $('count').textContent=`${draft.tiles.length} 张 · 已选 ${n} 张`;
    if (focus) $('editor').querySelector('[data-focus-key="'+focus+'"]')?.focus({preventScroll:true});
  }
  function action(fn) {
    try { fn(); selected.clear(); adding=false; pendingBox=null; error(''); render(); }
    catch(e) { error(e.message); }
  }
  function recognize(img, file, view) {
    const canvas = $('image').cloneNode(false);
    const ctx = drawPhoto(canvas, img, view, 2048, true);
    const pixels = ctx.getImageData(0,0,canvas.width,canvas.height).data.buffer;

    stopWorker();
    const token = generation;
    sourceFile=file; sourceView=view; suggestions=[]; pendingBox=null;
    draft=new PhotoDraft(); selected.clear(); adding=false; error('');
    $('image').replaceWith(canvas); $('review').hidden=false;
    buildPalette($('palette'),correct);
    busy=true; render();
    status('正在加载本地模型…');
    try {
      worker=new Worker(new URL('./recognition-worker.js',import.meta.url),{type:'module'});
      function finish(hits,message,gaps=[]) {
        if (generation!==token) return;
        worker.terminate(); worker=null; busy=false;
        draft=new PhotoDraft(hits); suggestions=gaps; selected.clear(); adding=false;
        status(message); render();
      }
      worker.onmessage=({data})=>{
        if (generation!==token) return;
        if (data.status) status(data.status);
        else if (data.error) finish([],data.error);
        else finish(data.hits,data.hits.length?`识别到 ${data.hits.length} 张牌，请校对后应用。`:'未检出牌面。可以重新裁剪，或点“补牌”。',data.suggestions);
      };
      worker.onerror=()=>finish([],'无法启动 WASM 识别。可重新选择图片重试，或点“补牌”。');
      worker.postMessage({pixels,width:canvas.width,height:canvas.height},[pixels]);
    } catch {
      stopWorker(); status('无法启动图片识别。可以重新裁剪后再试，或点“补牌”。'); render();
    }
  }
  function choose(file) { crop.open(file, null, draft.tiles.length>0); }
  const input = $('file');
  input.onchange=()=>{
    const file=input.files[0]; input.value=''; choose(file);
  };
  $('recrop').onclick=()=>crop.open(sourceFile, sourceView, draft.tiles.length>0);
  document.addEventListener('paste',e=>{
    if ($('editor').hidden || document.querySelector('dialog[open]')) return;
    const file=[...(e.clipboardData?.files || [])].find(f=>f.type.startsWith('image/'));
    if (file) { e.preventDefault(); choose(file); }
  });
  $('add').onclick=()=>{ if (busy) return; adding=!adding; pendingBox=null; insertSide='after'; if(selected.size!==1) selected.clear(); error(''); render(); };
  for (const side of ['before','after']) $(side).onclick=()=>{ insertSide=side; render(); };
  $('deselect').onclick=()=>action(()=>{});
  $('remove').onclick=()=>action(()=>draft.remove(selected));
  $('release').onclick=()=>action(()=>draft.release(selected));
  $('group').onclick=()=>action(()=>draft.setGroup(selected,false,mode()));
  $('kan').onclick=()=>action(()=>draft.setGroup(selected,true,mode()));
  for(const method of ['ron','tsumo']) $(method).onclick=()=>action(()=>draft.setWinner([...selected][0],method));
  $('apply').onclick=()=>{
    try { const hand=draft.toHand(mode()); apply(hand); reset(); }
    catch(e) { error(e.message); }
  };
  reset();
  return {reset};
}
