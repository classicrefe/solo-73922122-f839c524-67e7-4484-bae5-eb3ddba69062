import type {
  ApprovedJoin,
  EndId,
  FilmState,
  PassDirection,
  Placement,
  RollSnapshot,
  ScreeningRound,
  SnapshotCut,
  WatchRecord,
} from './types';
import { endId } from './types';
import { solve, walkApprovedPrefix } from './solver';

/** 每段胶片的最少帧数；保证任何接缝前后都至少各有 3 帧可看 */
export const MIN_SEGMENT_FRAMES = 3;

/** 复核要求：单次登记覆盖接缝前后各 3 帧 */
export const RECHECK_SPAN = 3;

/** 帧数是否合法：整数且至少 3 帧 */
export function isValidFrames(frames: number): boolean {
  return Number.isInteger(frames) && frames >= MIN_SEGMENT_FRAMES;
}

/** 一对断端（无序）的键，用于在快照里找回切点 */
export function pairKeyOf(a: EndId, b: EndId): string {
  return [a, b].sort().join('|');
}

/** 整卷是否已核定完且能成卷：从卷首沿核定接缝闭合到卷尾、用尽全部段、且有解 */
export function reelComplete(state: FilmState): boolean {
  if (!solve(state, 1).solvable) return false;
  const walk = walkApprovedPrefix(state);
  return (
    !walk.error &&
    walk.openEnd === null &&
    walk.chain.length === state.segments.length
  );
}

/** 由链式摆放 + 帧数表算出帧编号布局（总帧数与各接缝切点） */
function layoutFrom(
  chain: Placement[],
  frames: Record<number, number>,
): { totalFrames: number; cuts: SnapshotCut[] } {
  const cuts: SnapshotCut[] = [];
  let cursor = 0;
  chain.forEach((p, i) => {
    cursor += frames[p.segmentId] ?? 0;
    if (i < chain.length - 1) {
      const next = chain[i + 1];
      const up = endId(p.segmentId, p.downstreamSide);
      const down = endId(next.segmentId, next.upstreamSide);
      cuts.push({ pairKey: pairKeyOf(up, down), up, down, cutAfter: cursor });
    }
  });
  return { totalFrames: cursor, cuts };
}

function currentFrames(state: FilmState): Record<number, number> {
  const frames: Record<number, number> = {};
  for (const s of state.segments) frames[s.id] = s.frames;
  return frames;
}

/** 开映快照：按开映时的卷序、朝向和帧数从第 1 帧编号；未核定完或无法成卷时返回 null */
export function buildSnapshot(state: FilmState): RollSnapshot | null {
  if (!reelComplete(state)) return null;
  const walk = walkApprovedPrefix(state);
  const frames = currentFrames(state);
  const { totalFrames, cuts } = layoutFrom(walk.chain, frames);
  return {
    placements: walk.chain.map((p) => ({ ...p })),
    frames,
    totalFrames,
    cuts,
  };
}

/**
 * 当前每条核定接缝的切点帧号（pairKey → cutAfter）。
 *
 * - 开映中：以开映快照为准；途中改接出的新接缝不在快照里，
 *   用当前链序配上开映时的帧数折算（补录仍认开映时的帧号）。
 * - 未开映：按当前链序与当前帧数预估（仅供展示）。
 */
export function cutPositions(state: FilmState): Map<string, number> {
  const round = state.screening.round;
  if (round) {
    const map = new Map<string, number>(
      round.snapshot.cuts.map((c) => [c.pairKey, c.cutAfter] as const),
    );
    const walk = walkApprovedPrefix(state);
    if (
      !walk.error &&
      walk.openEnd === null &&
      walk.chain.length === state.segments.length
    ) {
      // 快照里没有的段（开映后新录入的）退回用其当前帧数
      const frames = { ...currentFrames(state), ...round.snapshot.frames };
      const { cuts } = layoutFrom(walk.chain, frames);
      for (const c of cuts) if (!map.has(c.pairKey)) map.set(c.pairKey, c.cutAfter);
    }
    return map;
  }
  const walk = walkApprovedPrefix(state);
  if (walk.error || walk.chain.length !== state.segments.length) {
    return new Map();
  }
  const { cuts } = layoutFrom(walk.chain, currentFrames(state));
  return new Map(cuts.map((c) => [c.pairKey, c.cutAfter] as const));
}

/** 开启一轮试映：整卷核定完且能成卷时才可开映 */
export function openRound(
  state: FilmState,
  direction: PassDirection,
): { state: FilmState; error?: string } {
  if (state.screening.round) {
    return { state, error: '已有一轮试映正在进行，请先结束本轮再开映。' };
  }
  const snapshot = buildSnapshot(state);
  if (!snapshot) {
    return { state, error: '当前卷未核定完或无法成卷，暂不能开映。' };
  }
  const round: ScreeningRound = {
    id: state.screening.nextRoundId,
    direction,
    openedAt: Date.now(),
    snapshot,
  };
  return {
    state: {
      ...state,
      screening: {
        ...state.screening,
        nextRoundId: state.screening.nextRoundId + 1,
        round,
      },
    },
  };
}

/** 结束本轮试映；已登记的看片记录保留 */
export function closeRound(state: FilmState): FilmState {
  if (!state.screening.round) return state;
  return { ...state, screening: { ...state.screening, round: null } };
}

export interface RegisterResult {
  state: FilmState;
  /** 被拒原因（帧号越界、起止倒置等）；为空表示登记成功 */
  error?: string;
  /** 本次登记覆盖复核的接缝条数 */
  coveredCount?: number;
}

/**
 * 登记一次看片：实际连续看过的首尾帧号（按开映时的编号）。
 * 帧号越界或起止倒置 → 拒绝并保留全部已登记结果。
 * 单次登记覆盖接缝前后各 3 帧，才算复核该接缝。
 */
export function registerWatch(
  state: FilmState,
  from: number,
  to: number,
): RegisterResult {
  const round = state.screening.round;
  if (!round) return { state, error: '尚未开映，不能登记看片帧号。' };
  if (!Number.isInteger(from) || !Number.isInteger(to)) {
    return { state, error: '帧号须为整数。已保留原有登记。' };
  }
  if (from > to) {
    return {
      state,
      error: `起止倒置：首帧 ${from} 大于尾帧 ${to}。已保留原有登记。`,
    };
  }
  const total = round.snapshot.totalFrames;
  if (from < 1 || to > total) {
    return {
      state,
      error: `帧号越界：本轮开映编号为第 1～${total} 帧（登记的是 ${from}～${to}）。已保留原有登记。`,
    };
  }
  const cuts = cutPositions(state);
  const covered: WatchRecord['covered'] = [];
  for (const j of state.joins) {
    const cut = cuts.get(pairKeyOf(j.a, j.b));
    if (cut === undefined) continue;
    // 覆盖接缝前后各 RECHECK_SPAN 帧：首帧 ≤ cut-2 且尾帧 ≥ cut+3
    if (from <= cut - (RECHECK_SPAN - 1) && to >= cut + RECHECK_SPAN) {
      covered.push({ joinId: j.id, label: `${j.a} ↔ ${j.b}` });
    }
  }
  const record: WatchRecord = {
    id: state.screening.nextRecordId,
    roundId: round.id,
    direction: round.direction,
    from,
    to,
    at: Date.now(),
    covered,
  };
  return {
    state: {
      ...state,
      screening: {
        ...state.screening,
        nextRecordId: state.screening.nextRecordId + 1,
        records: [...state.screening.records, record],
      },
    },
    coveredCount: covered.length,
  };
}

/** 当前过机方向语境：开映中用本轮方向；否则沿用最近一次登记的方向 */
export function directionContext(state: FilmState): PassDirection | null {
  if (state.screening.round) return state.screening.round.direction;
  const recs = state.screening.records;
  return recs.length ? recs[recs.length - 1].direction : null;
}

export interface RecheckItem {
  join: ApprovedJoin;
  /** 切点帧号（开映编号）；无法定位时为 null */
  cutAfter: number | null;
  /** 复核所需覆盖区间 [needFrom, needTo]（接缝前后各 3 帧） */
  needFrom: number | null;
  needTo: number | null;
  /** 是否已复核（只沿用同一次核定、同一过机方向的登记） */
  done: boolean;
}

/** 复检表：当前卷各接缝的试映复核状态 */
export function recheckList(state: FilmState): RecheckItem[] {
  const cuts = cutPositions(state);
  const dir = directionContext(state);
  return state.joins.map((join) => {
    const cut = cuts.get(pairKeyOf(join.a, join.b)) ?? null;
    const done =
      dir !== null &&
      state.screening.records.some(
        (r) =>
          r.direction === dir &&
          r.covered.some((c) => c.joinId === join.id),
      );
    return {
      join,
      cutAfter: cut,
      needFrom: cut === null ? null : cut - (RECHECK_SPAN - 1),
      needTo: cut === null ? null : cut + RECHECK_SPAN,
      done,
    };
  });
}
