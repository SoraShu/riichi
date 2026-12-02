// The browser range handles dragging, touch and keyboard. Its numeric position
// maps to a rule value (e.g. the discarder list skips the winning seat).
export function makeDial(input, onChange) {
  const track = document.createElement('div');
  track.className = 'dial-track';
  const ticks = document.createElement('div');
  ticks.className = 'dial-ticks';
  const labels = document.createElement('div');
  labels.className = 'dial-labels';
  input.after(track, labels);
  track.append(ticks, input);
  input.min = 0;
  input.step = 1;
  let choices = [], gesture = false;
  input.addEventListener('input', () => {
    onChange(choices[input.valueAsNumber][0], !gesture);
    gesture = true;
  });
  // A drag can cross several stops. One undo restores its starting value.
  for (const event of ['change', 'pointercancel', 'blur']) {
    input.addEventListener(event, () => { gesture = false; });
  }
  return (next, value) => {
    if (choices.length !== next.length || next.some(([v, label], i) =>
      v !== choices[i][0] || label !== choices[i][1])) {
      choices = next;
      input.max = choices.length - 1;
      input.closest('.dial').style.setProperty('--stops', choices.length);
      ticks.replaceChildren(...choices.map(() => document.createElement('i')));
      labels.replaceChildren(...choices.map(([v, label]) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.tabIndex = -1;
        b.textContent = label;
        b.onclick = () => onChange(v, true);
        return b;
      }));
    }
    const index = choices.findIndex(([v]) => v === value);
    input.value = index;
    input.setAttribute('aria-valuetext', choices[index]?.[1] ?? '');
    track.style.setProperty('--fill', (100 * index / (choices.length - 1)) + '%');
    for (let i = 0; i < labels.children.length; i++) {
      labels.children[i].setAttribute('aria-pressed', i === index);
    }
  };
}

export function makeStepper(group, maximum, onChange) {
  const id = group.dataset.count;
  const name = document.getElementById(id + '-label').textContent;
  const value = document.createElement('output');
  value.id = id;
  value.setAttribute('aria-labelledby', id + '-label');
  function button(step, mark, verb) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = mark;
    b.setAttribute('aria-label', verb + name);
    b.onclick = () => onChange(Number(value.value) + step);
    return b;
  }
  const minus = button(-1, '−', '减少');
  const plus = button(1, '+', '增加');
  group.append(minus, value, plus);
  return n => {
    value.value = n;
    minus.disabled = n <= 0;
    plus.disabled = n >= maximum;
  };
}
