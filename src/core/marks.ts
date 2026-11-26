import type { Segment, Side, EndId } from './types';
import { endId } from './types';

/**
 * 记号以空格、逗号（中英文）、顿号、分号分隔。
 * 记号区分大小写、原样保留，去空白与重复项。
 */
export function parseMarks(raw: string): string[] {
  const parts = raw
    .split(/[\s,，、;；/]+/)
    .map((m) => m.trim())
    .filter((m) => m.length > 0);
  return [...new Set(parts)];
}

export function marksAt(seg: Segment, side: Side): string[] {
  return parseMarks(side === 'L' ? seg.marksL : seg.marksR);
}

/** 该端的记号集合（Set 便于求交） */
export function markSetAt(seg: Segment, side: Side): Set<string> {
  return new Set(marksAt(seg, side));
}

/** 两端是否拥有共同记号；空集之间不可接 */
export function shareMark(
  aSeg: Segment,
  aSide: Side,
  bSeg: Segment,
  bSide: Side,
): boolean {
  const a = markSetAt(aSeg, aSide);
  const b = markSetAt(bSeg, bSide);
  if (a.size === 0 || b.size === 0) return false;
  for (const m of a) if (b.has(m)) return true;
  return false;
}

export function commonMarks(
  aSeg: Segment,
  aSide: Side,
  bSeg: Segment,
  bSide: Side,
): string[] {
  const b = markSetAt(bSeg, bSide);
  return marksAt(aSeg, aSide).filter((m) => b.has(m));
}

/** 端的全局记号标签，用于 UI 展示，如 "S2·L {★, A}" */
export function endLabel(seg: Segment, side: Side): string {
  const marks = marksAt(seg, side);
  return `S${seg.id}·${side}${marks.length ? ` {${marks.join(', ')}}` : ' {}'}`;
}

export function allEnds(segments: Segment[]): EndId[] {
  const out: EndId[] = [];
  for (const s of segments) {
    out.push(endId(s.id, 'L'));
    out.push(endId(s.id, 'R'));
  }
  return out;
}
