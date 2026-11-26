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
import { isValidFrames, MIN_SEGMENT_FRAMES } from './screening';

export interface ApproveResult {
  state: FilmState;
  /** 被拒原因；为空表示核定成功 */
  error?: string;
}

/**
 * 核定一条接缝。
 * 静态规则不过，或新核定使整卷无解 → 拒绝并保留原状态与原接片指引。
 * 核定成功时分配唯一递增的核定批次号：撤销再核定会换新号，
 * 试映复检只沿用同一次核定的复核结果。
 */
export function approveJoin(
  state: FilmState,
  a: EndId,
  b: EndId,
): ApproveResult {
  const check = checkJoin(state, a, b);
  if (!check.ok) return { state, error: check.reason };

  const candidate: ApprovedJoin = { id: state.screening.nextJoinId, a, b };
  const next: FilmState = { ...state, joins: [...state.joins, candidate] };
  if (!isSolvable(next)) {
    return {
      state,
      error: `冲突：核定 ${a} ↔ ${b} 后，整卷将无法从卷首拼到卷尾。已保留原有核定与接片指引。`,
    };
  }
  return {
    state: {
      ...next,
      screening: {
        ...state.screening,
        nextJoinId: state.screening.nextJoinId + 1,
      },
    },
  };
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

/**
 * 填写某段的帧数：须为整数且至少 3 帧，否则拒绝并保留原值。
 * （开映后改帧数不影响本轮试映编号：补录仍认开映时的帧号。）
 */
export function setSegmentFrames(
  state: FilmState,
  id: number,
  frames: number,
): { state: FilmState; error?: string } {
  if (!isValidFrames(frames)) {
    return {
      state,
      error: `帧数须为不小于 ${MIN_SEGMENT_FRAMES} 的整数（收到：${
        Number.isFinite(frames) ? frames : '非数字'
      }）。已保留原帧数。`,
    };
  }
  return { state: updateSegment(state, id, { frames }) };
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
