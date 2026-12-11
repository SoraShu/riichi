const whole = {left:0, top:0, right:1, bottom:1};
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const isWhole = r => r.left === 0 && r.top === 0 && r.right === 1 && r.bottom === 1;

export function sourcePixels(rect, width, height) {
  const x = Math.min(width-1, Math.round(rect.left*width));
  const y = Math.min(height-1, Math.round(rect.top*height));
  return {x, y, width:Math.max(1, Math.round(rect.right*width)-x),
                height:Math.max(1, Math.round(rect.bottom*height)-y)};
}

// Keep coordinates relative to the oriented image so rotating the phone or
// resizing the preview never changes which source pixels are selected.
export function adjustCrop(rect, handle, dx, dy, minWidth, minHeight) {
  const r = {...rect};
  if (handle === 'move') {
    dx = clamp(dx, -r.left, 1-r.right);
    dy = clamp(dy, -r.top, 1-r.bottom);
    r.left += dx; r.right += dx;
    r.top += dy; r.bottom += dy;
  } else {
    if (handle.includes('w')) r.left = clamp(r.left+dx, 0, r.right-minWidth);
    if (handle.includes('e')) r.right = clamp(r.right+dx, r.left+minWidth, 1);
    if (handle.includes('n')) r.top = clamp(r.top+dy, 0, r.bottom-minHeight);
    if (handle.includes('s')) r.bottom = clamp(r.bottom+dy, r.top+minHeight, 1);
  }
  return r;
}

export function mountPhotoCrop(onConfirm) {
  const $ = name => document.getElementById('crop-'+name);
  const dialog = $('dialog'), surface = $('surface'), image = $('image');
  const confirm = $('confirm'), reset = $('reset');
  let url = '', file, rect = whole, gesture;

  function paint(next) {
    rect = next;
    for (const [edge, value] of Object.entries(rect)) {
      surface.style.setProperty('--'+edge, (value*100)+'%');
    }
    reset.disabled = surface.hidden || isWhole(rect);
    confirm.textContent = isWhole(rect) ? '识别整图' : '识别选区';
  }

  function close() {
    gesture = null;
    if (dialog.open) dialog.close();
    image.removeAttribute('src');
    if (url) URL.revokeObjectURL(url);
    url = ''; file = null;
  }

  async function open(source, selection, replaceDraft) {
    if (!source) return;
    if (url) close();
    file = source;
    const current = URL.createObjectURL(file);
    url = current;
    surface.hidden = true; confirm.disabled = true;
    $('status').textContent = '正在读取照片…';
    $('replace').hidden = !replaceDraft;
    paint(selection || whole);
    dialog.showModal();
    image.src = current;
    try {
      await image.decode();
      if (url !== current) return;
      surface.hidden = false; confirm.disabled = false;
      $('status').textContent = '';
      paint(rect);
    } catch {
      if (url === current) $('status').textContent = '无法读取这张照片，请取消后选择 JPEG 或 PNG 图片。';
    }
  }

  function point(e, bounds) {
    return {x:clamp((e.clientX-bounds.left)/bounds.width, 0, 1),
            y:clamp((e.clientY-bounds.top)/bounds.height, 0, 1)};
  }
  surface.onpointerdown = e => {
    if (gesture || e.button !== 0) return;
    const bounds = image.getBoundingClientRect();
    const start = point(e, bounds);
    const inside = start.x >= rect.left && start.x <= rect.right &&
                   start.y >= rect.top && start.y <= rect.bottom;
    let handle = inside && !isWhole(rect) ? 'move' : 'draw';
    if (e.target.dataset.corner) {
      // Finger targets can overlap on a thin row. Pick the nearest visible corner.
      const vertical = start.y < (rect.top+rect.bottom)/2 ? 'n' : 's';
      const horizontal = start.x < (rect.left+rect.right)/2 ? 'w' : 'e';
      handle = vertical+horizontal;
    }
    gesture = {id:e.pointerId, bounds, start, rect, handle};
    surface.setPointerCapture(e.pointerId);
  };
  function drag(e) {
    if (gesture?.id !== e.pointerId) return;
    const {bounds, start, rect:original, handle} = gesture;
    const p = point(e, bounds);
    const dx = p.x-start.x, dy = p.y-start.y;
    if (handle === 'draw') {
      if (Math.abs(dx)*bounds.width < 5 || Math.abs(dy)*bounds.height < 5) {
        paint(original);
        return;
      }
      paint({left:Math.min(start.x,p.x), top:Math.min(start.y,p.y),
             right:Math.max(start.x,p.x), bottom:Math.max(start.y,p.y)});
    } else {
      paint(adjustCrop(original, handle, dx, dy, Math.min(original.right-original.left, 5/bounds.width),
                      Math.min(original.bottom-original.top, 5/bounds.height)));
    }
  }
  surface.onpointermove = drag;
  surface.onpointerup = e => {
    if (gesture?.id !== e.pointerId) return;
    drag(e); gesture = null;
  };
  surface.onlostpointercapture = surface.onpointercancel = e => {
    if (gesture?.id === e.pointerId) { paint(gesture.rect); gesture = null; }
  };
  surface.onkeydown = e => {
    const arrows = {ArrowLeft:[-1,0], ArrowRight:[1,0], ArrowUp:[0,-1], ArrowDown:[0,1]};
    if (!Object.hasOwn(arrows,e.key)) return;
    e.preventDefault();
    const [x,y] = arrows[e.key];
    const step = e.shiftKey ? 10 : 1;
    paint(adjustCrop(rect, e.target.dataset.corner || 'move', x*step/image.clientWidth,
                     y*step/image.clientHeight, 1/image.naturalWidth, 1/image.naturalHeight));
  };
  reset.onclick = () => paint(whole);
  $('cancel').onclick = close;
  dialog.oncancel = e => { e.preventDefault(); close(); };
  confirm.onclick = () => {
    try {
      onConfirm(image, file, {...rect});
      close();
    } catch {
      $('status').textContent = '无法处理这张照片，请缩小选区或更换图片。';
    }
  };
  return {open, close};
}
