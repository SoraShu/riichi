import {PhotoDraft} from './photo-draft.js';
import {mountPhotoCrop, sourcePixels} from './photo-crop.js';
import {tileName} from './hand.js';

const $ = id => document.getElementById('photo-'+id);

export function mountPhotoEditor({tileButton,buildPalette,mode,apply}) {
  let draft = new PhotoDraft(), selected = new Set(), adding = false;
  let sourceFile, sourceRect, worker, generation = 0, busy = false;
  const crop = mountPhotoCrop(recognize);
  const status = text => { $('status').textContent = text; };
  const error = text => { $('error').textContent = text; };
  function stopWorker() {
    generation++;
    worker?.terminate(); worker = null; busy = false;
  }
  function reset() {
    stopWorker(); crop.close();
    sourceFile = null; sourceRect = null;
    $('image').width = $('image').height = 1;
    draft = new PhotoDraft(); selected.clear(); adding = false;
    $('review').hidden = true;
    $('tiles').replaceChildren(); $('boxes').replaceChildren(); error('');
    status('图片在本机识别。“离线就绪”后可断网使用。');
  }
  function toggle(id) {
    adding = false;
    if (selected.has(id)) selected.delete(id); else selected.add(id);
    error(''); render();
  }
  function correct(tile) {
    if (adding) {
      const id = draft.add(tile, [...selected][0]);
      selected = new Set([id]);
    } else if (selected.size === 1) {
      const hit = draft.tiles.find(t => selected.has(t.id));
      hit.tile = tile; hit.score = null;
      selected.clear();
    }
    error(''); render();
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
      const button = tile ? tileButton(tile,label,()=>toggle(id)) : document.createElement('button');
      if (!tile) { button.className='tile'; button.textContent='？'; button.onclick=()=>toggle(id); }
      button.setAttribute('aria-label',label);
      button.setAttribute('aria-pressed',active); button.title=label; button.dataset.focusKey='tile'+id;
      const caption=document.createElement('small');
      caption.textContent=[index+1,role || (uncertain?'待核':'')].filter(Boolean).join('·');
      if (uncertain) wrap.classList.add('uncertain');
      wrap.append(button,caption); $('tiles').append(wrap);
      if (box) {
        const b=document.createElement('button');
        b.className='photo-box'; b.setAttribute('aria-label',label); b.setAttribute('aria-pressed',active);
        b.style.left=box.x*100+'%'; b.style.top=box.y*100+'%';
        b.style.width=box.w*100+'%'; b.style.height=box.h*100+'%';
        const num=document.createElement('span'); num.textContent=index+1; b.append(num);
        b.onclick=()=>toggle(id); b.dataset.focusKey='box'+id; $('boxes').append(b);
      }
    }
    const n=selected.size;
    $('group').disabled=!(n===3 || n===4); $('kan').disabled=n!==4;
    $('remove').disabled=!n; $('ron').disabled=$('tsumo').disabled=n!==1;
    $('release').disabled=![...selected].some(id=>members.has(id) || id===draft.winner);
    $('deselect').disabled=!n && !adding;
    $('add').disabled=busy;
    $('add').setAttribute('aria-pressed',adding);
    $('correction').hidden=!adding && n!==1;
    const position=draft.tiles.findIndex(t=>selected.has(t.id))+1;
    $('palette-title').textContent=adding
      ? (position?'在第 '+position+' 张之后补牌':'在末尾补牌')
      : ('替换第 '+position+' 张');
    $('apply').disabled=busy || !draft.tiles.length;
    $('count').textContent=`${draft.tiles.length} 张 · 已选 ${n} 张`;
    if (focus) $('editor').querySelector('[data-focus-key="'+focus+'"]')?.focus({preventScroll:true});
  }
  function action(fn) {
    try { fn(); selected.clear(); adding=false; error(''); render(); }
    catch(e) { error(e.message); }
  }
  function recognize(img, file, rect) {
    // Crop in original pixels before applying the worker's 2048px input limit.
    const {x,y,width,height} = sourcePixels(rect, img.naturalWidth, img.naturalHeight);
    const ratio = Math.min(1, 2048/Math.max(width,height));
    const canvas = $('image').cloneNode(false);
    canvas.width = Math.max(1, Math.round(width*ratio));
    canvas.height = Math.max(1, Math.round(height*ratio));
    const ctx = canvas.getContext('2d', {willReadFrequently:true});
    ctx.fillStyle='#727272'; ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(img,x,y,width,height,0,0,canvas.width,canvas.height);
    const pixels = ctx.getImageData(0,0,canvas.width,canvas.height).data.buffer;

    stopWorker();
    const token = generation;
    sourceFile=file; sourceRect=rect;
    draft=new PhotoDraft(); selected.clear(); adding=false; error('');
    $('image').replaceWith(canvas); $('review').hidden=false;
    buildPalette($('palette'),correct);
    busy=true; render();
    status('正在加载本地模型…');
    try {
      worker=new Worker(new URL('./recognition-worker.js',import.meta.url),{type:'module'});
      function finish(hits,message) {
        if (generation!==token) return;
        worker.terminate(); worker=null; busy=false;
        draft=new PhotoDraft(hits); selected.clear(); adding=false;
        status(message); render();
      }
      worker.onmessage=({data})=>{
        if (generation!==token) return;
        if (data.status) status(data.status);
        else if (data.error) finish([],data.error);
        else finish(data.hits,data.hits.length?`识别到 ${data.hits.length} 张牌，请校对后应用。`:'未检出牌面。可以重新裁剪，或点“补牌”。');
      };
      worker.onerror=()=>finish([],'无法启动 WASM 识别。可重新选择图片重试，或点“补牌”。');
      worker.postMessage({pixels,width:canvas.width,height:canvas.height},[pixels]);
    } catch {
      stopWorker(); status('无法启动图片识别。可以重新裁剪后再试，或点“补牌”。'); render();
    }
  }
  function choose(file) { crop.open(file, null, draft.tiles.length>0); }
  for (const input of [$('file'),$('camera')]) input.onchange=()=>{
    const file=input.files[0]; input.value=''; choose(file);
  };
  $('recrop').onclick=()=>crop.open(sourceFile, sourceRect, draft.tiles.length>0);
  document.addEventListener('paste',e=>{
    if ($('editor').hidden || document.querySelector('dialog[open]')) return;
    const file=[...(e.clipboardData?.files || [])].find(f=>f.type.startsWith('image/'));
    if (file) { e.preventDefault(); choose(file); }
  });
  $('add').onclick=()=>{ if (busy) return; adding=!adding; if(selected.size!==1) selected.clear(); error(''); render(); };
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
