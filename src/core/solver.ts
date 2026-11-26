import type {
  FilmState,
  Segment,
  Side,
  EndId,
  Placement,
  Solution,
} from './types';
import { endId, parseEndId } from './types';
import { shareMark, markSetAt, marksAt } from './marks';

const opposite = (s: Side): Side => (s === 'L' ? 'R' : 'L');

/**
 * 朝向是否符合该段允许的放映方向。
 *
 * 统一语义（与 placementEnds 配套）：
 * - 胶片按原始方向（未翻转）过机时，片首先出、片尾后出；
 * - reversed=true 表示把该段物理翻转：原本的片尾端先过机（朝整卷卷首），
 *   银幕上的放映顺序与原始相反。
 *
 * 判定：仅正向 → 不能翻转；仅反向 → 必须翻转；双向 → 均可。
 */
export function orientationAllowed(seg: Segment, reversed: boolean): boolean {
  if (seg.mode === 'both') return true;
  // reversed=true：物理翻转后过机，放映顺序与原始相反
  if (seg.mode === 'forward') return !reversed; // 仅正向：禁止翻转
  return reversed; // 仅反向：必须翻转
}

/**
 * 依据 headSide 与摆放朝向，算出朝卷首 / 卷尾的物理端。
 *
 * reversed=false（正向摆放）：片首先出，片首端 headSide 朝整卷卷首；
 * reversed=true（翻转摆放）：片尾先出，headSide 朝整卷卷尾。
 */
function placementEnds(
  seg: Segment,
  reversed: boolean,
): { upstreamSide: Side; downstreamSide: Side } {
  const upstream = reversed ? opposite(seg.headSide) : seg.headSide;
  return { upstreamSide: upstream, downstreamSide: opposite(upstream) };
}

interface PartnerMap {
  /** endId -> 与之核定相接的另一端 */
  map: Map<EndId, EndId>;
}

function buildPartnerMap(joins: { a: EndId; b: EndId }[]): PartnerMap {
  // 同一端出现在多条接缝里属于非法配置；保留最后一条映射，
  // 求解器随后会因结构矛盾返回无解（UI 层的 checkJoin 会提前拦截）。
  const map = new Map<EndId, EndId>();
  for (const j of joins) {
    map.set(j.a, j.b);
    map.set(j.b, j.a);
  }
  return { map };
}

export interface SolveResult {
  solvable: boolean;
  solutions: Solution[];
  /** 不可解的原因（供提示用） */
  reason?: string;
}

const SOLUTION_CAP = 500;

/**
 * 判定在给定状态下，整卷是否存在一条
 * 「卷首 → …（每段恰好一次、核定接缝全部保留）… → 卷尾」的拼法。
 *
 * 采用带回溯的深度优先搜索：每段最多两种朝向，n ≤ 12，
 * 并以记号相容性、放映方向、核定接缝做强剪枝。
 */
export function solve(state: FilmState, limit = SOLUTION_CAP): SolveResult {
  const segs = state.segments;
  if (segs.length < 2) {
    return { solvable: false, solutions: [], reason: '至少需要 2 段胶片。' };
  }
  if (!state.reelHead || !state.reelTail) {
    return {
      solvable: false,
      solutions: [],
      reason: '请先指定整卷的卷首端与卷尾端。',
    };
  }

  const segById = new Map<number, Segment>();
  for (const s of segs) segById.set(s.id, s);

  const head = parseEndId(state.reelHead);
  const tail = parseEndId(state.reelTail);
  const headSegRaw = segById.get(head.segmentId);
  const tailSeg = segById.get(tail.segmentId);
  if (!headSegRaw || !tailSeg) {
    return { solvable: false, solutions: [], reason: '卷首/卷尾端无效。' };
  }
  const headSeg: Segment = headSegRaw;
  if (head.segmentId === tail.segmentId && segs.length > 1) {
    return {
      solvable: false,
      solutions: [],
      reason: '多段胶片的卷首与卷尾不能在同一段上。',
    };
  }

  const { map: partner } = buildPartnerMap(state.joins);

  // 核定接缝的硬性结构检查：同段自接、无共同记号
  for (const j of state.joins) {
    const a = parseEndId(j.a);
    const b = parseEndId(j.b);
    if (a.segmentId === b.segmentId) {
      return {
        solvable: false,
        solutions: [],
        reason: `核定接缝 ${j.a} ↔ ${j.b} 位于同一段胶片上，无法接片。`,
      };
    }
    const sa = segById.get(a.segmentId)!;
    const sb = segById.get(b.segmentId)!;
    if (!shareMark(sa, a.side, sb, b.side)) {
      return {
        solvable: false,
        solutions: [],
        reason: `核定接缝 ${j.a} ↔ ${j.b} 两端没有共同记号。`,
      };
    }
  }

  // 卷首端既不能有核定接缝，也不能被接片进入（它是链的起点）
  if (partner.has(state.reelHead)) {
    return {
      solvable: false,
      solutions: [],
      reason: '卷首端不能参与接缝。',
    };
  }
  // 卷尾端不能有核定接缝；但末段通过自由接片进入卷尾端是正常拼法
  if (partner.has(state.reelTail)) {
    return {
      solvable: false,
      solutions: [],
      reason: '卷尾端不能参与核定接缝。',
    };
  }

  const solutions: Solution[] = [];
  const used = new Set<number>();
  const path: Placement[] = [];

  /**
   * @param curDownEnd 当前路径最后一段朝卷尾的端；null 表示尚未放置首段
   */
  function dfs(curDownEnd: EndId | null): void {
    if (solutions.length >= limit) return;
    if (used.size === segs.length) {
      if (curDownEnd === state.reelTail) {
        solutions.push({ placements: path.map((p) => ({ ...p })) });
      }
      return;
    }

    if (curDownEnd === null) {
      // 首段：必须是卷首所在段，且其朝卷首端就是卷首端
      if (used.has(headSeg.id)) return;
      for (const reversed of [false, true]) {
        if (!orientationAllowed(headSeg, reversed)) continue;
        const { upstreamSide, downstreamSide } = placementEnds(headSeg, reversed);
        if (upstreamSide !== head.side) continue;
        place(headSeg, reversed, upstreamSide, downstreamSide);
      }
      return;
    }

    const cur = parseEndId(curDownEnd);
    const curSeg = segById.get(cur.segmentId)!;
    const forced = partner.get(curDownEnd);

    if (forced) {
      // 当前端已核定：下一段是唯一的，朝向由核定关系唯一确定
      const f = parseEndId(forced);
      if (used.has(f.segmentId)) return;
      const next = segById.get(f.segmentId);
      if (!next) return;
      for (const reversed of [false, true]) {
        if (!orientationAllowed(next, reversed)) continue;
        const { upstreamSide, downstreamSide } = placementEnds(next, reversed);
        if (upstreamSide !== f.side) continue;
        place(next, reversed, upstreamSide, downstreamSide);
      }
      return;
    }

    // 自由选择下一段。卷尾端只能作为整条链的结束：
    // 它可以被接片进入（此时下一段就是末段），但其上不能有核定接缝，
    // 且进入后若仍有未用段，回溯自然找不到后续。
    for (const next of segs) {
      if (used.has(next.id)) continue;
      for (const reversed of [false, true]) {
        if (!orientationAllowed(next, reversed)) continue;
        const { upstreamSide, downstreamSide } = placementEnds(next, reversed);
        const upId = endId(next.id, upstreamSide);
        if (partner.has(upId)) continue; // 该端已核定给别的端
        if (!shareMark(curSeg, cur.side, next, upstreamSide)) continue;
        place(next, reversed, upstreamSide, downstreamSide);
      }
    }
  }

  function place(
    seg: Segment,
    reversed: boolean,
    upstreamSide: Side,
    downstreamSide: Side,
  ): void {
    const placement: Placement = {
      segmentId: seg.id,
      reversed,
      upstreamSide,
      downstreamSide,
    };
    used.add(seg.id);
    path.push(placement);
    dfs(endId(seg.id, downstreamSide));
    path.pop();
    used.delete(seg.id);
  }

  dfs(null);

  return {
    solvable: solutions.length > 0,
    solutions,
    reason: solutions.length ? undefined : '当前条件下无法拼成完整一卷。',
  };
}

export function isSolvable(state: FilmState): boolean {
  return solve(state, 1).solvable;
}

/** 沿已核定接缝，从卷首出发，得到当前已锁定的拼链 */
export interface PrefixWalk {
  /** 从卷首段开始，按核定接缝串起的摆放序列 */
  chain: Placement[];
  /** 链末朝卷尾的端（待接断口）；整卷已闭合时为 null */
  openEnd: EndId | null;
  /** 无法走出链的原因（如配置缺失、核定结构成环等） */
  error?: string;
}

export function walkApprovedPrefix(state: FilmState): PrefixWalk {
  if (!state.reelHead || !state.reelTail) {
    return { chain: [], openEnd: null, error: '请先指定卷首端与卷尾端。' };
  }
  const segById = new Map<number, Segment>();
  for (const s of state.segments) segById.set(s.id, s);

  const { map: partner } = buildPartnerMap(state.joins);
  const head = parseEndId(state.reelHead);
  const headSeg = segById.get(head.segmentId);
  if (!headSeg) return { chain: [], openEnd: null, error: '卷首端无效。' };

  const chain: Placement[] = [];
  const visited = new Set<number>();
  let curSeg: Segment | undefined = headSeg;
  let entrySide: Side | null = head.side; // 本段朝卷首一侧的端

  while (curSeg && entrySide) {
    if (visited.has(curSeg.id)) {
      return { chain, openEnd: null, error: '核定接缝形成了环，无法成卷。' };
    }
    visited.add(curSeg.id);

    let reversed: boolean | null = null;
    for (const r of [false, true]) {
      const { upstreamSide } = placementEnds(curSeg, r);
      if (upstreamSide === entrySide && orientationAllowed(curSeg, r)) {
        reversed = r;
        break;
      }
    }
    if (reversed === null) {
      return {
        chain,
        openEnd: null,
        error: `段 S${curSeg.id} 的放映方向不允许当前朝向。`,
      };
    }

    const { upstreamSide, downstreamSide } = placementEnds(curSeg, reversed);
    chain.push({ segmentId: curSeg.id, reversed, upstreamSide, downstreamSide });

    const downId = endId(curSeg.id, downstreamSide);
    if (downId === state.reelTail) {
      return { chain, openEnd: null }; // 已到卷尾
    }
    const next = partner.get(downId);
    if (!next) {
      return { chain, openEnd: downId }; // 第一处待接断口
    }
    const np = parseEndId(next);
    curSeg = segById.get(np.segmentId);
    entrySide = np.side;
  }

  return { chain, openEnd: null, error: '核定接缝指向了无效的端。' };
}

export interface CandidateJoin {
  /** 可对接的端 */
  end: EndId;
  /** 对接所用的共同记号 */
  viaMarks: string[];
}

/**
 * 找到第一处待接断口，并枚举：
 * 保留全部已核定接缝、且能拼完整卷的所有对接端。
 */
export function firstBreakCandidates(
  state: FilmState,
): { walk: PrefixWalk; candidates: CandidateJoin[] } {
  const walk = walkApprovedPrefix(state);
  const candidates: CandidateJoin[] = [];
  if (!walk.openEnd) return { walk, candidates };

  const segById = new Map<number, Segment>();
  for (const s of state.segments) segById.set(s.id, s);
  const open = parseEndId(walk.openEnd);
  const openSeg = segById.get(open.segmentId)!;
  const tail = state.reelTail ? parseEndId(state.reelTail) : null;
  const usedSegs = new Set(walk.chain.map((p) => p.segmentId));

  for (const seg of state.segments) {
    if (usedSegs.has(seg.id)) continue;
    for (const side of ['L', 'R'] as Side[]) {
      const upId = endId(seg.id, side);
      if (upId === state.reelHead) continue;
      // 卷尾端只在该段能作为末段（即其下游端就是卷尾）时才可对接
      if (upId === state.reelTail) {
        if (!tail) continue;
        const canBeLast =
          (orientationAllowed(seg, false) &&
            placementEnds(seg, false).upstreamSide === side &&
            placementEnds(seg, false).downstreamSide === tail.side) ||
          (orientationAllowed(seg, true) &&
            placementEnds(seg, true).upstreamSide === side &&
            placementEnds(seg, true).downstreamSide === tail.side);
        if (!canBeLast) continue;
      }
      // 该端必须能作为某合法朝向的朝卷首端
      const canBeUpstream =
        (orientationAllowed(seg, false) &&
          placementEnds(seg, false).upstreamSide === side) ||
        (orientationAllowed(seg, true) &&
          placementEnds(seg, true).upstreamSide === side);
      if (!canBeUpstream) continue;
      const via = sharedMarksList(openSeg, open.side, seg, side);
      if (via.length === 0) continue;

      // 关键：加入这条试拼接缝后，整卷仍须有解
      // （试接不算核定，批次号占位为 0，不写入状态）
      const trial: FilmState = {
        ...state,
        joins: [...state.joins, { id: 0, a: walk.openEnd, b: upId }],
      };
      if (isSolvable(trial)) candidates.push({ end: upId, viaMarks: via });
    }
  }
  return { walk, candidates };
}

function sharedMarksList(
  a: Segment,
  aSide: Side,
  b: Segment,
  bSide: Side,
): string[] {
  const set = markSetAt(b, bSide);
  return marksAt(a, aSide).filter((m) => set.has(m));
}

/** 核定接缝前的静态检查（动态可解性由调用方再跑 solve） */
export type JoinCheck =
  | { ok: true }
  | { ok: false; reason: string };

export function checkJoin(
  state: FilmState,
  a: EndId,
  b: EndId,
): JoinCheck {
  if (a === b) return { ok: false, reason: '不能把一个端与自身相接。' };
  const ea = parseEndId(a);
  const eb = parseEndId(b);
  if (ea.segmentId === eb.segmentId) {
    return { ok: false, reason: '同一胶片的两个端不能自接。' };
  }
  const segById = new Map(state.segments.map((s) => [s.id, s]));
  const sa = segById.get(ea.segmentId);
  const sb = segById.get(eb.segmentId);
  if (!sa || !sb) return { ok: false, reason: '端不属于任何胶片段。' };
  if (!shareMark(sa, ea.side, sb, eb.side)) {
    return {
      ok: false,
      reason: `${a} 与 ${b} 没有共同记号，无法核定。`,
    };
  }
  const busy = state.joins.some((j) => j.a === a || j.b === a || j.a === b || j.b === b);
  if (busy) {
    return { ok: false, reason: '其中至少一个端已经在已核定接缝中。' };
  }
  if (state.reelHead === a || state.reelHead === b) {
    return { ok: false, reason: '卷首端不能参与接缝。' };
  }
  if (state.reelTail === a || state.reelTail === b) {
    return { ok: false, reason: '卷尾端不能参与接缝。' };
  }
  return { ok: true };
}
