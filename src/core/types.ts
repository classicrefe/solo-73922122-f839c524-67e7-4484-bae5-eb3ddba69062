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
}

/** 已核定接缝：两个不同胶片段上的端 */
export interface ApprovedJoin {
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
