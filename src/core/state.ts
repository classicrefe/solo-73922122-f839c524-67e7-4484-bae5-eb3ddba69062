import type {
  FilmState,
  Segment,
  ProjectionMode,
  Side,
  EndId,
  ScreeningState,
} from './types';
import { endId } from './types';
import { isValidFrames } from './screening';

let nextId = 1;

/** 新段的默认帧数（合法值须为 ≥3 的整数） */
const DEFAULT_FRAMES = 24;

export function makeSegment(partial?: Partial<Segment>): Segment {
  const id = partial?.id ?? nextId++;
  return {
    id,
    marksL: partial?.marksL ?? '',
    marksR: partial?.marksR ?? '',
    headSide: partial?.headSide ?? 'L',
    mode: partial?.mode ?? 'both',
    frames: partial?.frames ?? DEFAULT_FRAMES,
  };
}

export function defaultScreening(): ScreeningState {
  return {
    nextJoinId: 1,
    nextRoundId: 1,
    nextRecordId: 1,
    round: null,
    records: [],
  };
}

/**
 * 预置示例：4 段胶片。
 * 唯一完整拼法为 S1 → S3 → S2 → S4；
 * 其中 1-R 与 2-L 虽有共同记号 A，但直接相接会把 S3 晾在链外，是死路陷阱。
 *
 * 帧数：S1=12、S3=10、S2=8、S4=6，整卷 36 帧；
 * 开映后三条接缝的切点依次在第 12、22、30 帧后。
 */
export function defaultState(): FilmState {
  nextId = 1;
  const s1 = makeSegment({ id: 1, marksL: '★', marksR: 'A B', headSide: 'L', mode: 'both', frames: 12 });
  const s2 = makeSegment({ id: 2, marksL: 'A X', marksR: 'C', headSide: 'L', mode: 'forward', frames: 8 });
  const s3 = makeSegment({ id: 3, marksL: 'B', marksR: 'X Y', headSide: 'L', mode: 'both', frames: 10 });
  const s4 = makeSegment({ id: 4, marksL: 'C Y', marksR: '■', headSide: 'L', mode: 'both', frames: 6 });
  nextId = 5;
  return {
    segments: [s1, s2, s3, s4],
    reelHead: endId(1, 'L'), // ★ 端
    reelTail: endId(4, 'R'), // ■ 端
    joins: [],
    screening: defaultScreening(),
  };
}

const STORAGE_KEY = 'film-splice-bench:v1';

function sanitizeFrames(frames: unknown): number {
  return typeof frames === 'number' && isValidFrames(frames)
    ? frames
    : DEFAULT_FRAMES;
}

/** 开映快照/轮次形状校验（防止损坏存档在刷新后影响渲染） */
function isValidRound(raw: unknown): boolean {
  if (!raw || typeof raw !== 'object') return false;
  const r = raw as { snapshot?: unknown };
  const snap = r.snapshot as Partial<{
    placements: unknown;
    totalFrames: unknown;
    cuts: unknown;
  }> | null;
  return (
    !!snap &&
    Array.isArray(snap.placements) &&
    typeof snap.totalFrames === 'number' &&
    Array.isArray(snap.cuts)
  );
}

/** 兼容旧存档：补默认试映状态，并校验各字段形状 */
function migrateScreening(raw: unknown): ScreeningState {
  const base = defaultScreening();
  if (!raw || typeof raw !== 'object') return base;
  const s = raw as Partial<ScreeningState>;
  return {
    nextJoinId:
      typeof s.nextJoinId === 'number' && s.nextJoinId >= 1
        ? Math.floor(s.nextJoinId)
        : base.nextJoinId,
    nextRoundId:
      typeof s.nextRoundId === 'number' && s.nextRoundId >= 1
        ? Math.floor(s.nextRoundId)
        : base.nextRoundId,
    nextRecordId:
      typeof s.nextRecordId === 'number' && s.nextRecordId >= 1
        ? Math.floor(s.nextRecordId)
        : base.nextRecordId,
    round: isValidRound(s.round) ? (s.round as ScreeningState['round']) : null,
    records: Array.isArray(s.records) ? s.records : [],
  };
}

export function loadState(): FilmState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultState();
    const parsed = JSON.parse(raw) as FilmState;
    if (!Array.isArray(parsed.segments) || parsed.segments.length === 0) {
      return defaultState();
    }
    nextId = parsed.segments.reduce((m, s) => Math.max(m, s.id), 0) + 1;
    // 旧数据迁移：补帧数、核定批次号与试映状态
    const segments = parsed.segments.map((s) => ({
      ...s,
      frames: sanitizeFrames(s.frames),
    }));
    const screening = migrateScreening(parsed.screening);
    const joins = (Array.isArray(parsed.joins) ? parsed.joins : []).map(
      (j, i) => ({
        id:
          typeof j.id === 'number' && j.id >= 1
            ? j.id
            : screening.nextJoinId + i,
        a: j.a,
        b: j.b,
      }),
    );
    screening.nextJoinId = Math.max(
      screening.nextJoinId,
      1,
      ...joins.map((j) => j.id + 1),
    );
    return {
      segments,
      reelHead: parsed.reelHead ?? null,
      reelTail: parsed.reelTail ?? null,
      joins,
      screening,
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
