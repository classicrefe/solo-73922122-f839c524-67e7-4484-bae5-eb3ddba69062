import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { FilmState } from '../src/core/types';
import {
  buildSnapshot,
  cutPositions,
  openRound,
  closeRound,
  registerWatch,
  recheckList,
  reelComplete,
  pairKeyOf,
} from '../src/core/screening';
import {
  approveJoin,
  removeJoin,
  setSegmentFrames,
} from '../src/core/actions';
import { defaultState, loadState, saveState } from '../src/core/state';

/** 按指引核定示例卷的全部三口接缝：1-R↔3-L、3-R↔2-L、2-R↔4-L */
function approvedState(): FilmState {
  let s = defaultState();
  for (const [a, b] of [
    ['1-R', '3-L'],
    ['3-R', '2-L'],
    ['2-R', '4-L'],
  ] as const) {
    const r = approveJoin(s, a, b);
    if (r.error) throw new Error(r.error);
    s = r.state;
  }
  return s;
}

function stubLocalStorage() {
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
  });
  return store;
}

beforeEach(() => {
  vi.unstubAllGlobals();
});

describe('帧数填写', () => {
  it('帧数须为不小于 3 的整数，非法值拒绝并保留原帧数', () => {
    const s = defaultState();
    expect(setSegmentFrames(s, 1, 2).error).toMatch(/整数/);
    expect(setSegmentFrames(s, 1, 2.5).error).toMatch(/整数/);
    expect(setSegmentFrames(s, 1, NaN).error).toMatch(/整数/);
    expect(setSegmentFrames(s, 1, 2).state.segments[0].frames).toBe(12);

    const ok = setSegmentFrames(s, 1, 3);
    expect(ok.error).toBeUndefined();
    expect(ok.state.segments[0].frames).toBe(3);
  });
});

describe('开映条件与快照编号', () => {
  it('未核定完不能开映；核定完且能成卷才可开映', () => {
    const s = defaultState();
    expect(reelComplete(s)).toBe(false);
    expect(openRound(s, 'forward').error).toMatch(/未核定完或无法成卷/);

    const full = approvedState();
    expect(reelComplete(full)).toBe(true);
    const r = openRound(full, 'forward');
    expect(r.error).toBeUndefined();
    expect(r.state.screening.round?.id).toBe(1);
    // 已有一轮进行中时不能重复开映
    expect(openRound(r.state, 'forward').error).toMatch(/正在进行/);
  });

  it('按开映时的卷序、朝向和帧数从第 1 帧编号', () => {
    const snap = buildSnapshot(approvedState())!;
    // 卷序 S1(12) → S3(10) → S2(8) → S4(6)，共 36 帧
    expect(snap.placements.map((p) => p.segmentId)).toEqual([1, 3, 2, 4]);
    expect(snap.totalFrames).toBe(36);
    expect(snap.cuts).toHaveLength(3);
    expect(snap.cuts[0]).toMatchObject({
      pairKey: pairKeyOf('1-R', '3-L'),
      cutAfter: 12,
    });
    expect(snap.cuts[1]).toMatchObject({
      pairKey: pairKeyOf('3-R', '2-L'),
      cutAfter: 22,
    });
    expect(snap.cuts[2]).toMatchObject({
      pairKey: pairKeyOf('2-R', '4-L'),
      cutAfter: 30,
    });
  });
});

describe('看片登记', () => {
  it('未开映不能登记', () => {
    const s = approvedState();
    expect(registerWatch(s, 1, 10).error).toMatch(/尚未开映/);
  });

  it('起止倒置、帧号越界、非整数都提示且保留已登记结果', () => {
    let s = openRound(approvedState(), 'forward').state;
    s = registerWatch(s, 10, 33).state;
    expect(s.screening.records).toHaveLength(1);

    for (const [from, to, pattern] of [
      [20, 10, /起止倒置/],
      [0, 10, /越界/],
      [1, 37, /越界/],
      [1.5, 10, /整数/],
    ] as const) {
      const r = registerWatch(s, from, to);
      expect(r.error).toMatch(pattern);
      expect(r.state.screening.records).toHaveLength(1); // 保留已登记结果
    }
  });

  it('单次登记须覆盖接缝前后各 3 帧才算复核', () => {
    let s = openRound(approvedState(), 'forward').state;
    // 切点 12：恰好覆盖 10～15 → 复核第 1 条
    let r = registerWatch(s, 10, 15);
    expect(r.error).toBeUndefined();
    expect(r.coveredCount).toBe(1);
    s = r.state;
    // 少看一帧（11～15）：首帧 > 10，不算
    r = registerWatch(s, 11, 15);
    expect(r.coveredCount).toBe(0);
    s = r.state;
    // 尾帧差一帧（10～14）：也不算
    r = registerWatch(s, 10, 14);
    expect(r.coveredCount).toBe(0);
    s = r.state;
    // 10～33 一次覆盖三条切点（12/22/30）
    r = registerWatch(s, 10, 33);
    expect(r.coveredCount).toBe(3);
  });
});

describe('复检表', () => {
  it('只沿用同一过机方向的复核结果', () => {
    let s = openRound(approvedState(), 'forward').state;
    s = registerWatch(s, 10, 33).state;
    expect(recheckList(s).every((i) => i.done)).toBe(true);

    // 结束并换反向过机开新一轮：正向的复核不能沿用
    s = closeRound(s);
    s = openRound(s, 'reverse').state;
    expect(recheckList(s).every((i) => i.done)).toBe(false);
    // 反向补看一轮后才全部复核
    s = registerWatch(s, 10, 33).state;
    expect(recheckList(s).every((i) => i.done)).toBe(true);
  });

  it('撤销再核定同一对断端要重看；途中改接后补录仍认开映时的帧号', () => {
    let s = openRound(approvedState(), 'forward').state;
    s = registerWatch(s, 10, 33).state; // 三条接缝全部复核
    const oldJoinId = s.joins[1].id;

    // 途中改接：撤销第二口（3-R↔2-L），整卷未核定完
    s = removeJoin(s, 1);
    expect(reelComplete(s)).toBe(false);
    // 再核定原来那对断端：换了新的核定批次号
    const re = approveJoin(s, '3-R', '2-L');
    expect(re.error).toBeUndefined();
    s = re.state;
    expect(reelComplete(s)).toBe(true);
    const newJoin = s.joins.find((x) => x.a === '3-R' && x.b === '2-L')!;
    expect(newJoin.id).not.toBe(oldJoinId);

    // 复检表：未动的两条沿用旧复核，重核的这条要重看
    const items = recheckList(s);
    const byPair = new Map(
      items.map((i) => [pairKeyOf(i.join.a, i.join.b), i.done] as const),
    );
    expect(byPair.get(pairKeyOf('1-R', '3-L'))).toBe(true);
    expect(byPair.get(pairKeyOf('2-R', '4-L'))).toBe(true);
    expect(byPair.get(pairKeyOf('3-R', '2-L'))).toBe(false);

    // 补录仍认开映时的帧号：切点仍是第 22 帧后，覆盖 20～25 即复核
    expect(cutPositions(s).get(pairKeyOf('3-R', '2-L'))).toBe(22);
    const r = registerWatch(s, 20, 25);
    expect(r.error).toBeUndefined();
    expect(r.coveredCount).toBe(1);
    s = r.state;
    expect(recheckList(s).every((i) => i.done)).toBe(true);
  });

  it('开映后改帧数不影响本轮编号（补录仍认开映时的帧号）', () => {
    let s = openRound(approvedState(), 'forward').state;
    // 开映后把 S1 改成 50 帧：本轮仍按 36 帧编号
    s = setSegmentFrames(s, 1, 50).state;
    expect(s.screening.round?.snapshot.totalFrames).toBe(36);
    expect(registerWatch(s, 1, 36).error).toBeUndefined();
    expect(registerWatch(s, 1, 37).error).toMatch(/越界/);
  });
});

describe('持久化', () => {
  it('刷新后保留已复核的结果', () => {
    stubLocalStorage();
    let s = openRound(approvedState(), 'forward').state;
    s = registerWatch(s, 10, 33).state;
    saveState(s);

    const loaded = loadState(); // 模拟刷新
    expect(loaded.screening.round?.id).toBe(1);
    expect(loaded.screening.records).toHaveLength(1);
    expect(loaded.joins.map((j) => j.id)).toEqual([1, 2, 3]);
    expect(recheckList(loaded).every((i) => i.done)).toBe(true);
  });

  it('旧存档迁移：补帧数、核定批次号与试映状态', () => {
    const store = stubLocalStorage();
    store.set(
      'film-splice-bench:v1',
      JSON.stringify({
        segments: [
          { id: 1, marksL: '★', marksR: 'A B', headSide: 'L', mode: 'both' },
          { id: 2, marksL: 'A X', marksR: 'C', headSide: 'L', mode: 'forward' },
        ],
        reelHead: '1-L',
        reelTail: '2-R',
        joins: [{ a: '1-R', b: '2-L' }],
      }),
    );
    const s = loadState();
    expect(s.segments[0].frames).toBe(24); // 默认帧数
    expect(s.joins[0].id).toBe(1); // 补核定批次号
    expect(s.screening.nextJoinId).toBe(2);
    expect(s.screening.round).toBeNull();
    expect(s.screening.records).toEqual([]);
  });
});
