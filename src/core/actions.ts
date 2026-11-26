import type {
  FilmState,
  Segment,
  EndId,
  Side,
  ProjectionMode,
  ApprovedJoin,
} from './types';
import { parseEndId } from './types';
import { checkJoin, isSolvable } from './solver';
import { makeSegment } from './state';

export interface ApproveResult {
  state: FilmState;
  /** 被拒原因；为空表示核定成功 */
  error?: string;
}

/**
 * 核定一条接缝。
 * 静态规则不过，或新核定使整卷无解 → 拒绝并保留原状态与原接片指引。
 */
export function approveJoin(
  state: FilmState,
  a: EndId,
  b: EndId,
): ApproveResult {
  const check = checkJoin(state, a, b);
  if (!check.ok) return { state, error: check.reason };

  const candidate: ApprovedJoin = { a, b };
  const next: FilmState = { ...state, joins: [...state.joins, candidate] };
  if (!isSolvable(next)) {
    return {
      state,
      error: `冲突：核定 ${a} ↔ ${b} 后，整卷将无法从卷首拼到卷尾。已保留原有核定与接片指引。`,
    };
  }
  return { state: next };
}

export function removeJoin(state: FilmState, index: number): FilmState {
  const joins = state.joins.filter((_, i) => i !== index);
  return { ...state, joins };
}

export function addSegment(state: FilmState): FilmState {
  if (state.segments.length >= 12) return state;
  return { ...state, segments: [...state.segments, makeSegment()] };
}

export function removeSegment(state: FilmState, id: number): FilmState {
  if (state.segments.length <= 2) return state;
  const segments = state.segments.filter((s) => s.id !== id);
  // 连带清理涉及该段的接缝与卷首/卷尾指定
  const joins = state.joins.filter((j) => {
    const x = parseEndId(j.a);
    const y = parseEndId(j.b);
    return x.segmentId !== id && y.segmentId !== id;
  });
  const touches = (e: EndId | null) => e !== null && parseEndId(e).segmentId === id;
  return {
    ...state,
    segments,
    joins,
    reelHead: touches(state.reelHead) ? null : state.reelHead,
    reelTail: touches(state.reelTail) ? null : state.reelTail,
  };
}

export function updateSegment(
  state: FilmState,
  id: number,
  patch: Partial<Segment>,
): FilmState {
  return {
    ...state,
    segments: state.segments.map((s) => (s.id === id ? { ...s, ...patch } : s)),
  };
}

export function setReelEnd(
  state: FilmState,
  which: 'head' | 'tail',
  end: EndId | null,
): FilmState {
  // 卷首/卷尾若已出现在核定接缝里，不允许再指定
  if (end && state.joins.some((j) => j.a === end || j.b === end)) return state;
  if (which === 'head') {
    if (end === state.reelTail) return state;
    return { ...state, reelHead: end };
  }
  if (end === state.reelHead) return state;
  return { ...state, reelTail: end };
}

export function resetJoins(state: FilmState): FilmState {
  return { ...state, joins: [] };
}

export type { EndId, Side, ProjectionMode };
