import type { FilmState, EndId } from '../core/types';
import {
  addSegment,
  removeSegment,
  updateSegment,
  setReelEnd,
  setSegmentFrames,
} from '../core/actions';
import { MIN_SEGMENT_FRAMES } from '../core/screening';
import { parseMarks } from '../core/marks';
import type { AppCtx } from './types';

const MODES: { value: string; label: string }[] = [
  { value: 'forward', label: '仅正向' },
  { value: 'both', label: '正/反均可' },
  { value: 'reverse', label: '仅反向' },
];

export function renderEditor(
  root: HTMLElement,
  state: FilmState,
  ctx: AppCtx,
): void {
  root.innerHTML = '';

  const panel = document.createElement('section');
  panel.className = 'panel';
  panel.innerHTML = `<h2>① 胶片录入（${state.segments.length}/12 段）</h2>`;

  for (const seg of state.segments) {
    panel.appendChild(renderSegCard(seg, state, ctx));
  }

  const toolbar = document.createElement('div');
  toolbar.className = 'toolbar';
  const addBtn = document.createElement('button');
  addBtn.className = 'primary';
  addBtn.textContent = '＋ 增加一段';
  addBtn.disabled = state.segments.length >= 12;
  addBtn.onclick = () => ctx.update(addSegment(state));
  toolbar.appendChild(addBtn);

  const resetBtn = document.createElement('button');
  resetBtn.textContent = '恢复示例数据';
  resetBtn.onclick = () => ctx.resetDemo();
  toolbar.appendChild(resetBtn);
  panel.appendChild(toolbar);

  panel.appendChild(renderReelEnds(state, ctx));

  root.appendChild(panel);
}

function renderSegCard(
  seg: FilmState['segments'][number],
  state: FilmState,
  ctx: AppCtx,
): HTMLElement {
  const card = document.createElement('div');
  card.className = 'seg-card';

  const title = document.createElement('div');
  title.className = 'seg-title';
  title.innerHTML = `<span class="tag">段 S${seg.id}</span>`;
  const del = document.createElement('button');
  del.className = 'tiny danger';
  del.textContent = '删除';
  del.disabled = state.segments.length <= 2;
  del.title = state.segments.length <= 2 ? '至少保留 2 段' : '';
  del.onclick = () => ctx.update(removeSegment(state, seg.id));
  title.appendChild(del);
  card.appendChild(title);

  const grid = document.createElement('div');
  grid.className = 'ends-grid';
  for (const side of ['L', 'R'] as const) {
    const box = document.createElement('div');
    box.className = 'end-edit';
    const label = document.createElement('label');
    label.textContent = side === 'L' ? '左端记号（空格/逗号分隔）' : '右端记号（空格/逗号分隔）';
    const input = document.createElement('input');
    input.type = 'text';
    input.value = side === 'L' ? seg.marksL : seg.marksR;
    input.placeholder = '如：★ A 12';
    input.oninput = () => {
      ctx.update(
        updateSegment(state, seg.id, {
          [side === 'L' ? 'marksL' : 'marksR']: input.value,
        }),
        { skipPersist: true },
      );
    };
    input.onchange = () => ctx.persist();
    box.append(label, input);
    grid.appendChild(box);
  }
  card.appendChild(grid);

  const opts = document.createElement('div');
  opts.className = 'seg-opts';

  opts.appendChild(textSpan('卷首所在端：'));
  const headSel = document.createElement('select');
  for (const side of ['L', 'R'] as const) {
    const o = document.createElement('option');
    o.value = side;
    o.textContent = side === 'L' ? '左端' : '右端';
    headSel.appendChild(o);
  }
  headSel.value = seg.headSide;
  headSel.onchange = () =>
    ctx.update(updateSegment(state, seg.id, { headSide: headSel.value as 'L' | 'R' }));
  opts.appendChild(headSel);

  opts.appendChild(textSpan('放映方向：'));
  const modeSel = document.createElement('select');
  for (const m of MODES) {
    const o = document.createElement('option');
    o.value = m.value;
    o.textContent = m.label;
    modeSel.appendChild(o);
  }
  modeSel.value = seg.mode;
  modeSel.onchange = () =>
    ctx.update(
      updateSegment(state, seg.id, { mode: modeSel.value as typeof seg.mode }),
    );
  opts.appendChild(modeSel);

  // 帧数：整数且至少 3 帧，非法输入拒绝并还原显示
  opts.appendChild(textSpan('帧数：'));
  const framesInput = document.createElement('input');
  framesInput.type = 'number';
  framesInput.min = String(MIN_SEGMENT_FRAMES);
  framesInput.step = '1';
  framesInput.value = String(seg.frames);
  framesInput.className = 'frames-input';
  framesInput.title = `整数，至少 ${MIN_SEGMENT_FRAMES} 帧`;
  framesInput.onchange = () => {
    const res = setSegmentFrames(state, seg.id, Number(framesInput.value));
    if (res.error) {
      ctx.notify(res.error);
      framesInput.value = String(seg.frames); // 保留原帧数
      return;
    }
    ctx.update(res.state);
  };
  opts.appendChild(framesInput);

  const markPreview = document.createElement('span');
  markPreview.style.color = 'var(--muted)';
  const ml = parseMarks(seg.marksL);
  const mr = parseMarks(seg.marksR);
  markPreview.textContent = `有效记号：L{${ml.join(',') || '空'}} R{${mr.join(',') || '空'}}`;
  opts.appendChild(markPreview);

  card.appendChild(opts);
  return card;
}

function renderReelEnds(state: FilmState, ctx: AppCtx): HTMLElement {
  const wrap = document.createElement('div');
  wrap.innerHTML = '<h3>整卷卷首 / 卷尾端</h3>';

  const allEndOptions: { value: EndId; label: string }[] = [];
  for (const seg of state.segments) {
    for (const side of ['L', 'R'] as const) {
      allEndOptions.push({
        value: `${seg.id}-${side}`,
        label: `S${seg.id} 的${side === 'L' ? '左' : '右'}端`,
      });
    }
  }

  for (const which of ['head', 'tail'] as const) {
    const row = document.createElement('div');
    row.className = 'seg-opts';
    row.appendChild(textSpan(which === 'head' ? '卷首：' : '卷尾：'));
    const sel = document.createElement('select');
    const blank = document.createElement('option');
    blank.value = '';
    blank.textContent = '（请选择）';
    sel.appendChild(blank);
    for (const opt of allEndOptions) {
      const o = document.createElement('option');
      o.value = opt.value;
      o.textContent = opt.label;
      sel.appendChild(o);
    }
    const cur = which === 'head' ? state.reelHead : state.reelTail;
    sel.value = cur ?? '';
    sel.onchange = () =>
      ctx.update(
        setReelEnd(state, which, sel.value ? (sel.value as EndId) : null),
      );
    row.appendChild(sel);
    wrap.appendChild(row);
  }

  const hint = document.createElement('p');
  hint.className = 'empty-hint';
  hint.style.marginBottom = '0';
  hint.textContent = '注：卷首/卷尾端不能参与任何接缝；多段时二者须落在不同段上。';
  wrap.appendChild(hint);
  return wrap;
}

function textSpan(t: string): HTMLSpanElement {
  const s = document.createElement('span');
  s.textContent = t;
  return s;
}
