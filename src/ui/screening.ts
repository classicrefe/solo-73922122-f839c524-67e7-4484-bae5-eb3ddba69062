import type { FilmState, PassDirection } from '../core/types';
import {
  RECHECK_SPAN,
  closeRound,
  openRound,
  recheckList,
  reelComplete,
  registerWatch,
} from '../core/screening';
import type { AppCtx } from './types';

const DIRECTIONS: { value: PassDirection; label: string }[] = [
  { value: 'forward', label: '正向过机（卷首先过机）' },
  { value: 'reverse', label: '反向过机（卷尾先过机）' },
];

export function directionLabel(d: PassDirection): string {
  return d === 'forward' ? '正向过机' : '反向过机';
}

export function renderScreening(
  root: HTMLElement,
  state: FilmState,
  ctx: AppCtx,
): void {
  root.innerHTML = '';
  const panel = document.createElement('section');
  panel.className = 'panel';
  panel.innerHTML = `<h2>④ 试映复检（连续看过接缝前后各 ${RECHECK_SPAN} 帧才算复核）</h2>`;

  const complete = reelComplete(state);
  const round = state.screening.round;

  panel.appendChild(renderStatus(state, complete));

  if (!complete) {
    const note = document.createElement('p');
    note.className = 'empty-hint';
    const kept = state.screening.records.length;
    note.textContent =
      '复检表暂不出结论：等整卷核定完且能成卷后，这里会列出还要试映的接缝。' +
      (kept > 0 ? `（已保留 ${kept} 条看片登记，复核结果不丢失。）` : '');
    panel.appendChild(note);
  } else {
    if (!round) {
      panel.appendChild(renderOpenControls(state, ctx));
    } else {
      panel.appendChild(renderSnapshot(state, ctx));
      panel.appendChild(renderRegisterForm(state, ctx));
    }
    panel.appendChild(renderRecheckTable(state));
  }

  panel.appendChild(renderRecords(state));
  root.appendChild(panel);
}

function renderStatus(state: FilmState, complete: boolean): HTMLElement {
  const div = document.createElement('div');
  const round = state.screening.round;
  if (!complete) {
    div.className = 'status-line warn';
    div.textContent =
      '当前卷未核定完或无法成卷，暂不出复检结论。' +
      (round
        ? `（第 ${round.id} 轮试映仍在进行：开映编号第 1～${round.snapshot.totalFrames} 帧，改接后补录仍按此帧号。）`
        : '');
  } else if (round) {
    div.className = 'status-line ok';
    div.textContent = `第 ${round.id} 轮试映进行中 · ${directionLabel(
      round.direction,
    )} · 整卷共 ${round.snapshot.totalFrames} 帧（开映编号第 1～${
      round.snapshot.totalFrames
    } 帧）。`;
  } else {
    div.className = 'status-line ok';
    div.textContent = '整卷已核定完成且能成卷，可开启一轮试映。';
  }
  return div;
}

function renderOpenControls(state: FilmState, ctx: AppCtx): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'seg-opts screening-open';
  wrap.appendChild(textSpan('过机方向：'));
  const sel = document.createElement('select');
  for (const d of DIRECTIONS) {
    const o = document.createElement('option');
    o.value = d.value;
    o.textContent = d.label;
    sel.appendChild(o);
  }
  wrap.appendChild(sel);
  const btn = document.createElement('button');
  btn.className = 'primary';
  btn.textContent = '▶ 开启一轮试映';
  btn.onclick = () => {
    const res = openRound(state, sel.value as PassDirection);
    if (res.error) ctx.notify(res.error);
    else ctx.update(res.state);
  };
  wrap.appendChild(btn);
  const hint = document.createElement('span');
  hint.className = 'empty-hint';
  hint.textContent = '开映后按开映时的卷序、朝向和帧数从第 1 帧编号。';
  wrap.appendChild(hint);
  return wrap;
}

function renderSnapshot(state: FilmState, ctx: AppCtx): HTMLElement {
  const wrap = document.createElement('div');
  const round = state.screening.round!;
  wrap.innerHTML = '<h3>开映快照（帧号以开映时为准）</h3>';

  const box = document.createElement('div');
  box.className = 'solution-box';
  const parts: string[] = [];
  let cursor = 0;
  for (const p of round.snapshot.placements) {
    const len = round.snapshot.frames[p.segmentId] ?? 0;
    const from = cursor + 1;
    const to = cursor + len;
    cursor = to;
    parts.push(
      `S${p.segmentId}${p.reversed ? '【反向】' : '【正向】'} 第 ${from}–${to} 帧`,
    );
  }
  box.textContent = parts.join(' ⇒ ');
  wrap.appendChild(box);

  const note = document.createElement('p');
  note.className = 'empty-hint';
  note.style.marginBottom = '8px';
  note.textContent =
    '途中改接不影响本轮编号：补录仍按开映时的帧号；撤销再核定的接缝须重新试映。';
  wrap.appendChild(note);

  const close = document.createElement('button');
  close.className = 'tiny';
  close.textContent = '结束本轮试映';
  close.onclick = () => ctx.update(closeRound(state));
  wrap.appendChild(close);
  return wrap;
}

function renderRegisterForm(state: FilmState, ctx: AppCtx): HTMLElement {
  const wrap = document.createElement('div');
  wrap.innerHTML = '<h3>登记看片（实际连续看过的首尾帧号）</h3>';

  const row = document.createElement('div');
  row.className = 'seg-opts register-form';
  row.appendChild(textSpan('首帧号'));
  const fromInput = document.createElement('input');
  fromInput.type = 'number';
  fromInput.min = '1';
  fromInput.step = '1';
  fromInput.placeholder = '如 10';
  row.appendChild(fromInput);
  row.appendChild(textSpan('尾帧号'));
  const toInput = document.createElement('input');
  toInput.type = 'number';
  toInput.min = '1';
  toInput.step = '1';
  toInput.placeholder = '如 33';
  row.appendChild(toInput);

  const btn = document.createElement('button');
  btn.className = 'primary';
  btn.textContent = '登记';
  btn.onclick = () => {
    if (fromInput.value.trim() === '' || toInput.value.trim() === '') {
      ctx.notify('请先填写首帧号和尾帧号。');
      return;
    }
    const from = Number(fromInput.value);
    const to = Number(toInput.value);
    const res = registerWatch(state, from, to);
    if (res.error) {
      ctx.notify(res.error); // 帧号越界/起止倒置：提示并保留已登记结果
      return;
    }
    ctx.update(res.state);
    ctx.notify(
      `已登记第 ${from}～${to} 帧，本次覆盖复核接缝 ${res.coveredCount ?? 0} 条。`,
      'ok',
    );
  };
  row.appendChild(btn);

  const hint = document.createElement('span');
  hint.className = 'empty-hint';
  hint.textContent = `单次登记覆盖接缝前后各 ${RECHECK_SPAN} 帧才算复核。`;
  row.appendChild(hint);

  wrap.appendChild(row);
  return wrap;
}

function renderRecheckTable(state: FilmState): HTMLElement {
  const wrap = document.createElement('div');
  const items = recheckList(state);
  const head = document.createElement('h3');
  head.textContent = `复检表（当前卷接缝 ${items.length} 条）`;
  wrap.appendChild(head);

  if (items.length === 0) {
    const p = document.createElement('p');
    p.className = 'empty-hint';
    p.textContent = '尚无核定接缝。';
    wrap.appendChild(p);
    return wrap;
  }

  for (const item of items) {
    const row = document.createElement('div');
    row.className = 'recheck-row';
    const info = document.createElement('span');
    info.className = 'info';
    const cutText =
      item.cutAfter === null
        ? '切点待定'
        : `切点第 ${item.cutAfter} 帧后 · 需单次覆盖第 ${item.needFrom}～${item.needTo} 帧`;
    info.innerHTML = `<strong>${item.join.a} ↔ ${item.join.b}</strong>
      <span class="via" style="color:var(--muted)">（核定批次 #${item.join.id} · ${cutText}）</span>`;
    const badge = document.createElement('span');
    badge.className = `badge ${item.done ? 'done' : 'todo'}`;
    badge.textContent = item.done ? '已复核' : '待试映';
    row.append(info, badge);
    wrap.appendChild(row);
  }

  const pending = items.filter((i) => !i.done).length;
  const conclusion = document.createElement('div');
  if (pending === 0) {
    conclusion.className = 'status-line ok recheck-conclusion';
    conclusion.textContent = `复检结论：${items.length} 条接缝均已试映复核，可以交付。`;
  } else {
    conclusion.className = 'status-line warn recheck-conclusion';
    conclusion.textContent = `复检结论：还有 ${pending} 条接缝待试映复核。`;
  }
  wrap.appendChild(conclusion);
  return wrap;
}

function renderRecords(state: FilmState): HTMLElement {
  const wrap = document.createElement('div');
  const records = state.screening.records;
  const head = document.createElement('h3');
  head.textContent = `已登记看片（${records.length}）`;
  wrap.appendChild(head);

  if (records.length === 0) {
    const p = document.createElement('p');
    p.className = 'empty-hint';
    p.textContent = '尚无登记。';
    wrap.appendChild(p);
    return wrap;
  }

  for (const r of [...records].reverse()) {
    const row = document.createElement('div');
    row.className = 'record-row';
    const covered =
      r.covered.length > 0
        ? `覆盖接缝 ${r.covered.length} 条（${r.covered
            .map((c) => c.label)
            .join('、')}）`
        : '未覆盖任何接缝';
    row.textContent = `#${r.id} · 第 ${r.from}～${r.to} 帧 · ${directionLabel(
      r.direction,
    )} · ${covered}`;
    wrap.appendChild(row);
  }
  return wrap;
}

function textSpan(t: string): HTMLSpanElement {
  const s = document.createElement('span');
  s.textContent = t;
  return s;
}
