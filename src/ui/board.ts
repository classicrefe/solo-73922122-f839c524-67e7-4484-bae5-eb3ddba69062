import type { FilmState, EndId } from '../core/types';
import { endId } from '../core/types';
import { parseMarks } from '../core/marks';
import type { AppCtx } from './types';
import { firstBreakCandidates } from '../core/solver';

export interface BoardView {
  selected: EndId | null;
}

interface NodeBox {
  id: EndId;
  x: number;
  y: number;
}

export function renderBoard(
  root: HTMLElement,
  state: FilmState,
  view: BoardView,
  _ctx: AppCtx,
  onSelect: (id: EndId | null) => void,
): void {
  root.innerHTML = '';
  const panel = document.createElement('section');
  panel.className = 'panel';
  panel.innerHTML =
    '<h2>② 接片台：点选任意两个端核定接缝（先核定，再接片）</h2>';

  const legend = document.createElement('div');
  legend.className = 'board-legend';
  legend.innerHTML = [
    '<span class="badge head">卷首</span>',
    '<span class="badge tail">卷尾</span>',
    '<span class="badge joined">已核定</span>',
    '<span class="badge break">待接断口</span>',
    '<span class="badge candidate">可对接端</span>',
  ].join('');
  panel.appendChild(legend);

  const wrap = document.createElement('div');
  wrap.className = 'board-wrap';

  const joinedEnds = new Set<EndId>();
  for (const j of state.joins) {
    joinedEnds.add(j.a);
    joinedEnds.add(j.b);
  }

  const { walk, candidates } = firstBreakCandidates(state);
  const candidateEnds = new Set(candidates.map((c) => c.end));
  const breakEnd = walk.openEnd;

  const nodeBoxes = new Map<EndId, NodeBox>();

  for (const seg of state.segments) {
    const block = document.createElement('div');
    block.className = 'seg-block';

    const name = document.createElement('div');
    name.className = 'seg-name';
    name.textContent = `段 S${seg.id}`;
    block.appendChild(name);

    const meta = document.createElement('div');
    meta.className = 'seg-meta';
    const modeText =
      seg.mode === 'forward' ? '仅正向' : seg.mode === 'reverse' ? '仅反向' : '正反均可';
    meta.textContent = `卷首=${seg.headSide} · ${modeText} · ${seg.frames} 帧`;
    block.appendChild(meta);

    for (const side of ['L', 'R'] as const) {
      const id = endId(seg.id, side);
      const node = document.createElement('div');
      node.className = 'end-node';
      node.dataset.endId = id;
      if (view.selected === id) node.classList.add('selected');

      const marks = parseMarks(side === 'L' ? seg.marksL : seg.marksR);
      const badges: string[] = [];
      if (state.reelHead === id) badges.push('<span class="badge head">卷首</span>');
      if (state.reelTail === id) badges.push('<span class="badge tail">卷尾</span>');
      if (joinedEnds.has(id)) badges.push('<span class="badge joined">已核定</span>');
      if (breakEnd === id) badges.push('<span class="badge break">待接断口</span>');
      if (candidateEnds.has(id))
        badges.push('<span class="badge candidate">可对接</span>');

      node.innerHTML = `
        <div class="end-name">${side === 'L' ? '左端' : '右端'}${badges.join('')}</div>
        <div class="end-marks">记号：${marks.length ? marks.join(', ') : '（空）'}</div>
      `;
      node.onclick = () => {
        if (view.selected === null) {
          onSelect(id);
        } else if (view.selected === id) {
          onSelect(null);
        } else {
          onSelect([view.selected, id].sort().join('|') as EndId);
          // main 层识别带 | 的复合选择并执行核定
        }
      };
      block.appendChild(node);
    }
    wrap.appendChild(block);
  }

  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.classList.add('join-svg');

  // 布局完成后计算节点坐标并画核定接缝曲线
  requestAnimationFrame(() => {
    const wrapRect = wrap.getBoundingClientRect();
    wrap.querySelectorAll<HTMLElement>('.end-node').forEach((node) => {
      const id = node.dataset.endId as EndId;
      const r = node.getBoundingClientRect();
      nodeBoxes.set(id, {
        id,
        x: r.left - wrapRect.left + r.width / 2,
        y: r.top - wrapRect.top + r.height / 2,
      });
    });

    svg.setAttribute('width', String(wrap.scrollWidth));
    svg.setAttribute('height', String(wrap.clientHeight));
    svg.innerHTML = '';
    for (const j of state.joins) {
      const a = nodeBoxes.get(j.a);
      const b = nodeBoxes.get(j.b);
      if (!a || !b) continue;
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      const midX = (a.x + b.x) / 2;
      const dip = 26;
      path.setAttribute(
        'd',
        `M ${a.x} ${a.y} C ${midX} ${a.y + dip}, ${midX} ${b.y + dip}, ${b.x} ${b.y}`,
      );
      path.setAttribute('stroke', 'var(--green)');
      path.setAttribute('stroke-width', '2.5');
      path.setAttribute('fill', 'none');
      svg.appendChild(path);
    }
  });

  wrap.appendChild(svg);
  panel.appendChild(wrap);

  const hint = document.createElement('p');
  hint.className = 'empty-hint';
  hint.style.margin = '6px 2px 0';
  hint.textContent = view.selected
    ? `已选中 ${view.selected}，再点另一端完成核定；再次点击该端取消选择。`
    : '点选一个端开始核定（也可直接在右侧指引面板一键核定推荐接缝）。';
  panel.appendChild(hint);

  root.appendChild(panel);
}
