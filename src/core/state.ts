import type { FilmState, Segment, ProjectionMode, Side, EndId } from './types';
import { endId } from './types';

let nextId = 1;

export function makeSegment(partial?: Partial<Segment>): Segment {
  const id = partial?.id ?? nextId++;
  return {
    id,
    marksL: partial?.marksL ?? '',
    marksR: partial?.marksR ?? '',
    headSide: partial?.headSide ?? 'L',
    mode: partial?.mode ?? 'both',
  };
}

/**
 * 预置示例：4 段胶片。
 * 唯一完整拼法为 S1 → S3 → S2 → S4；
 * 其中 1-R 与 2-L 虽有共同记号 A，但直接相接会把 S3 晾在链外，是死路陷阱。
 */
export function defaultState(): FilmState {
  nextId = 1;
  const s1 = makeSegment({ id: 1, marksL: '★', marksR: 'A B', headSide: 'L', mode: 'both' });
  const s2 = makeSegment({ id: 2, marksL: 'A X', marksR: 'C', headSide: 'L', mode: 'forward' });
  const s3 = makeSegment({ id: 3, marksL: 'B', marksR: 'X Y', headSide: 'L', mode: 'both' });
  const s4 = makeSegment({ id: 4, marksL: 'C Y', marksR: '■', headSide: 'L', mode: 'both' });
  nextId = 5;
  return {
    segments: [s1, s2, s3, s4],
    reelHead: endId(1, 'L'), // ★ 端
    reelTail: endId(4, 'R'), // ■ 端
    joins: [],
  };
}

const STORAGE_KEY = 'film-splice-bench:v1';

export function loadState(): FilmState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultState();
    const parsed = JSON.parse(raw) as FilmState;
    if (!Array.isArray(parsed.segments) || parsed.segments.length === 0) {
      return defaultState();
    }
    nextId = parsed.segments.reduce((m, s) => Math.max(m, s.id), 0) + 1;
    return {
      segments: parsed.segments,
      reelHead: parsed.reelHead ?? null,
      reelTail: parsed.reelTail ?? null,
      joins: Array.isArray(parsed.joins) ? parsed.joins : [],
    };
  } catch {
    return defaultState();
  }
}

export function saveState(state: FilmState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // 隐私模式等场景忽略写入失败
  }
}

export function clearStorage(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

export type { FilmState, Segment, ProjectionMode, Side, EndId };
