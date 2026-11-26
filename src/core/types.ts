/** 放映方向：正向、双向、反向 */
export type ProjectionMode = 'forward' | 'both' | 'reverse';

/** 物理端：L = 左端，R = 右端 */
export type Side = 'L' | 'R';

export interface Segment {
  id: number;
  /** 左端候选接缝记号（原始输入文本，展示用） */
  marksL: string;
  /** 右端候选接缝记号（原始输入文本，展示用） */
  marksR: string;
  /** 卷首（片首）所在的物理端 */
  headSide: Side;
  /** 允许的放映方向 */
  mode: ProjectionMode;
  /** 该段胶片的帧数：整数，至少 3 帧 */
  frames: number;
}

/** 已核定接缝：两个不同胶片段上的端 */
export interface ApprovedJoin {
  /**
   * 核定批次号：每次核定唯一递增。
   * 撤销再核定同一对断端会换新的批次号，
   * 旧批次号上的试映复核结果不再沿用（必须重看）。
   */
  id: number;
  a: EndId;
  b: EndId;
}

/** 全局状态 */
export interface FilmState {
  segments: Segment[];
  /** 全卷卷首所在端 */
  reelHead: EndId | null;
  /** 全卷卷尾所在端 */
  reelTail: EndId | null;
  joins: ApprovedJoin[];
  /** 试映复检状态 */
  screening: ScreeningState;
}

/** 端标识：段序号-物理端，如 "3-L" */
export type EndId = string;

export function endId(segmentId: number, side: Side): EndId {
  return `${segmentId}-${side}`;
}

export function parseEndId(id: EndId): { segmentId: number; side: Side } {
  const [seg, side] = id.split('-');
  return { segmentId: Number(seg), side: side as Side };
}

/** 一段胶片在整卷中的摆放朝向 */
export interface Placement {
  segmentId: number;
  /** true 表示摆放时翻转（胶片的物理端与接片流向相反） */
  reversed: boolean;
  /** 朝向卷首一侧的物理端 */
  upstreamSide: Side;
  /** 朝向卷尾一侧的物理端 */
  downstreamSide: Side;
}

/** 一条完整的拼卷方案 */
export interface Solution {
  placements: Placement[];
}

/* ---------------- 试映复检 ---------------- */

/** 过机方向：正向 = 卷首先过机；反向 = 卷尾先过机 */
export type PassDirection = 'forward' | 'reverse';

/** 开映快照里一条核定接缝的切点位置 */
export interface SnapshotCut {
  /** 两端排序后拼接的键；改接同一对断端时用于找回切点 */
  pairKey: string;
  /** 朝卷首一侧的端 */
  up: EndId;
  /** 朝卷尾一侧的端 */
  down: EndId;
  /** 接缝前最后一帧的帧号（接缝位于第 cutAfter 帧与第 cutAfter+1 帧之间） */
  cutAfter: number;
}

/**
 * 开映快照：按开映时的卷序、朝向和帧数，从第 1 帧起为整卷编号。
 * 开映后改接、改帧数都不影响本轮编号，补录仍按此帧号。
 */
export interface RollSnapshot {
  /** 开映时的卷序与朝向（从卷首到卷尾） */
  placements: Placement[];
  /** 段 id → 开映时的帧数 */
  frames: Record<number, number>;
  /** 整卷总帧数 */
  totalFrames: number;
  /** 开映时各核定接缝的切点 */
  cuts: SnapshotCut[];
}

/** 一轮试映 */
export interface ScreeningRound {
  id: number;
  /** 本轮过机方向 */
  direction: PassDirection;
  openedAt: number;
  snapshot: RollSnapshot;
}

/** 一次看片登记：实际连续看过的首尾帧号 */
export interface WatchRecord {
  id: number;
  /** 登记时所属轮次 */
  roundId: number;
  /** 登记时的过机方向（复核结果只沿用于同一方向） */
  direction: PassDirection;
  /** 首帧号（按开映编号） */
  from: number;
  /** 尾帧号（按开映编号） */
  to: number;
  at: number;
  /**
   * 本次登记覆盖复核的接缝（按核定批次号记录）。
   * 只认登记那一刻的核定批次：之后撤销再核定的接缝不在其列。
   */
  covered: { joinId: number; label: string }[];
}

/** 试映复检状态 */
export interface ScreeningState {
  /** 下一个核定批次号 */
  nextJoinId: number;
  nextRoundId: number;
  nextRecordId: number;
  /** 当前进行中的一轮试映；null 表示未开映 */
  round: ScreeningRound | null;
  /** 已登记的看片记录（登记错误时不丢、刷新后保留） */
  records: WatchRecord[];
}
