import type { FilmState, EndId } from '../core/types';
import { endId, parseEndId } from '../core/types';
import {
  solve,
  firstBreakCandidates,
  walkApprovedPrefix,
} from '../core/solver';
import { approveJoin, removeJoin, resetJoins } from '../core/actions';
import { commonMarks } from '../core/marks';
import type { AppCtx } from './types';

export function renderGuidance(
  root: HTMLElement,
  state: FilmState,
  ctx: AppCtx,
): void {
  root.innerHTML = '';
  const panel = document.createElement('section');
  panel.className = 'panel';
  panel.innerHTML = '<h2>③ 接片指引</h2>';

  const result = solve(state, 1);
  const { walk, candidates } = firstBreakCandidates(state);

  panel.appendChild(renderStatus(state, result.solvable, result.reason));
  panel.appendChild(renderChain(state));
  panel.appendChild(renderCandidates(state, walk.openEnd, candidates, ctx));
  panel.appendChild(renderApproved(state, ctx));
  panel.appendChild(renderExample(state, result.solvable));

  root.appendChild(panel);
}

function renderStatus(
  state: FilmState,
  solvable: boolean,
  reason: string | undefined,
): HTMLElement {
  const div = document.createElement('div');
  if (!state.reelHead || !state.reelTail) {
    div.className = 'status-line warn';
    div.textContent = '请先在左侧指定整卷的卷首端与卷尾端。';
  } else if (solvable) {
    div.className = 'status-line ok';
    div.textContent = `当前条件下存在完整拼卷方案（${state.segments.length} 段全部使用、已核定接缝全部保留）。`;
  } else {
    div.className = 'status-line err';
    div.textContent = `整卷暂不可解：${reason ?? '条件冲突。'}`;
  }
  return div;
}

function segLabel(state: FilmState, id: number): string {
  const s = state.segments.find((x) => x.id === id);
  return s ? `S${s.id}` : `?${id}`;
}

function renderChain(state: FilmState): HTMLElement {
  const wrap = document.createElement('div');
  wrap.innerHTML = '<h3>沿已核定接缝（从卷首）</h3>';
  const walk = walkApprovedPrefix(state);
  const chain = document.createElement('div');
  chain.className = 'chain';

  if (walk.error && walk.chain.length === 0) {
    chain.textContent = walk.error;
    wrap.appendChild(chain);
    return wrap;
  }

  const parts: string[] = [];
  if (state.reelHead) {
    parts.push(`<span class="badge head">卷首</span>${state.reelHead}`);
  }
  for (const p of walk.chain) {
    parts.push(
      `${segLabel(state, p.segmentId)}${p.reversed ? '(反向)' : ''}→${endId(
        p.segmentId,
        p.downstreamSide,
      )}`,
    );
  }
  if (walk.openEnd) {
    parts.push(`<span class="pending">待接断口：${walk.openEnd}</span>`);
  } else if (!walk.error) {
    parts.push('<span class="badge tail">卷尾</span>（已闭合）');
  }
  chain.innerHTML = parts.join(' <span class="arr">⇒</span> ');
  if (walk.error) {
    const e = document.createElement('div');
    e.className = 'status-line err';
    e.style.marginTop = '8px';
    e.textContent = walk.error;
    wrap.append(chain, e);
  } else {
    wrap.appendChild(chain);
  }
  return wrap;
}

function renderCandidates(
  state: FilmState,
  openEnd: EndId | null,
  candidates: { end: EndId; viaMarks: string[] }[],
  ctx: AppCtx,
): HTMLElement {
  const wrap = document.createElement('div');
  wrap.innerHTML = '<h3>第一处待接断口的可对接端（保留全部核定且能拼完整卷）</h3>';

  if (!openEnd) {
    const p = document.createElement('p');
    p.className = 'empty-hint';
    p.textContent = state.reelHead
      ? '当前没有待接断口（链已到卷尾，或核定结构存在错误，见上方提示）。'
      : '指定卷首/卷尾后显示。';
    wrap.appendChild(p);
    return wrap;
  }

  const info = document.createElement('p');
  info.className = 'empty-hint';
  info.style.marginTop = '0';
  info.textContent = `待接断口 ${openEnd}，共 ${candidates.length} 个可行对接端：`;
  wrap.appendChild(info);

  if (candidates.length === 0) {
    const none = document.createElement('div');
    none.className = 'status-line err';
    none.textContent = '没有任何对接端能在保留现有核定的前提下拼完整卷——请撤销部分接缝。';
    wrap.appendChild(none);
    return wrap;
  }

  const list = document.createElement('div');
  list.className = 'candidate-list';
  for (const c of candidates) {
    const row = document.createElement('div');
    row.className = 'candidate-row';
    const infoDiv = document.createElement('div');
    infoDiv.className = 'info';
    const target = parseEndId(c.end);
    infoDiv.innerHTML = `<strong>${c.end}</strong>
      <div class="via">对接 ${openEnd}，共同记号：${c.viaMarks.join('、')}（段 ${segLabel(
      state,
      target.segmentId,
    )}）</div>`;
    const btn = document.createElement('button');
    btn.className = 'tiny primary';
    btn.textContent = '核定此接缝';
    btn.onclick = () => {
      const res = approveJoin(state, openEnd, c.end);
      if (res.error) ctx.flashError();
      ctx.update(res.state);
      if (res.error) ctx.notify(res.error);
    };
    row.append(infoDiv, btn);
    list.appendChild(row);
  }
  wrap.appendChild(list);
  return wrap;
}

function renderApproved(state: FilmState, ctx: AppCtx): HTMLElement {
  const wrap = document.createElement('div');
  const head = document.createElement('h3');
  head.textContent = `已核定接缝（${state.joins.length}）`;
  wrap.appendChild(head);

  if (state.joins.length === 0) {
    const p = document.createElement('p');
    p.className = 'empty-hint';
    p.textContent = '尚无核定接缝。';
    wrap.appendChild(p);
    return wrap;
  }

  state.joins.forEach((j, i) => {
    const row = document.createElement('div');
    row.className = 'join-row';
    const segA = state.segments.find((s) => s.id === parseEndId(j.a).segmentId);
    const segB = state.segments.find((s) => s.id === parseEndId(j.b).segmentId);
    const via =
      segA && segB
        ? commonMarks(
            segA,
            parseEndId(j.a).side,
            segB,
            parseEndId(j.b).side,
          )
        : [];
    const info = document.createElement('span');
    info.innerHTML = `${j.a} <span class="arr" style="color:var(--green)">↔</span> ${j.b}
      <span class="via" style="color:var(--muted)">（${via.join('、') || '无共同记号'}）</span>`;
    const btn = document.createElement('button');
    btn.className = 'tiny danger';
    btn.textContent = '撤销';
    btn.onclick = () => ctx.update(removeJoin(state, i));
    row.append(info, btn);
    wrap.appendChild(row);
  });

  const clear = document.createElement('button');
  clear.className = 'tiny';
  clear.textContent = '清空全部核定';
  clear.onclick = () => ctx.update(resetJoins(state));
  wrap.appendChild(clear);
  return wrap;
}

function renderExample(state: FilmState, solvable: boolean): HTMLElement {
  const wrap = document.createElement('div');
  wrap.innerHTML = '<h3>一条完整拼法示例</h3>';
  const box = document.createElement('div');
  box.className = 'solution-box';
  if (!solvable) {
    box.textContent = '（无解）';
    wrap.appendChild(box);
    return wrap;
  }
  const res = solve(state, 1);
  const sol = res.solutions[0];
  const segById = new Map(state.segments.map((s) => [s.id, s]));
  const lines: string[] = [];
  sol.placements.forEach((p, idx) => {
    const seg = segById.get(p.segmentId)!;
    lines.push(
      `${idx + 1}. 段 S${p.segmentId} ${p.reversed ? '【反向】' : '【正向】'}：${endId(
        p.segmentId,
        p.upstreamSide,
      )} ⇒ ${endId(p.segmentId, p.downstreamSide)}（卷首端=${seg.headSide}）`,
    );
  });
  box.innerHTML = lines.join('<br/>');
  wrap.appendChild(box);
  return wrap;
}
