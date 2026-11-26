import { describe, it, expect } from 'vitest';
import type { FilmState, Segment } from '../src/core/types';
import { endId } from '../src/core/types';
import { parseMarks, shareMark } from '../src/core/marks';
import {
  solve,
  checkJoin,
  firstBreakCandidates,
  walkApprovedPrefix,
} from '../src/core/solver';
import { approveJoin } from '../src/core/actions';
import { makeSegment, defaultState, defaultScreening } from '../src/core/state';

/** 手写 FilmState 字面量时补试映状态 */
function st(partial: Omit<FilmState, 'screening'>): FilmState {
  return { ...partial, screening: defaultScreening() };
}

/** 手写核定接缝字面量（批次号仅用于占位） */
function j(id: number, a: string, b: string) {
  return { id, a, b };
}

function seg(
  id: number,
  marksL: string,
  marksR: string,
  headSide: 'L' | 'R' = 'L',
  mode: Segment['mode'] = 'both',
): Segment {
  return makeSegment({ id, marksL, marksR, headSide, mode });
}

describe('记号解析', () => {
  it('支持空格、逗号、顿号、分号分隔并去重', () => {
    expect(parseMarks('A, B，A、C; D')).toEqual(['A', 'B', 'C', 'D']);
    expect(parseMarks('  ')).toEqual([]);
  });

  it('空记号之间不可接', () => {
    const a = seg(1, '', 'A');
    const b = seg(2, '', 'A');
    expect(shareMark(a, 'L', b, 'L')).toBe(false);
    expect(shareMark(a, 'R', b, 'R')).toBe(true);
  });
});

describe('示例数据求解', () => {
  it('预置 4 段示例存在且仅存在一条完整拼卷方案', () => {
    const res = solve(defaultState());
    expect(res.solvable).toBe(true);
    const order = res.solutions[0].placements.map((p) => p.segmentId);
    expect(order).toEqual([1, 3, 2, 4]);
  });

  it('第一处断口只列出保留全部核定且能成卷的对接端', () => {
    const { walk, candidates } = firstBreakCandidates(defaultState());
    expect(walk.openEnd).toBe('1-R');
    // S2-L 虽有共同记号 A，但走它无法用尽 4 段，必须被排除
    expect(candidates.map((c) => c.end)).toEqual(['3-L']);
    expect(candidates[0].viaMarks).toEqual(['B']);
  });
});

describe('核定接缝的冲突处理', () => {
  it('无共同记号的接缝直接拒绝', () => {
    const s = defaultState();
    const check = checkJoin(s, '1-L', '2-L');
    expect(check.ok).toBe(false);
  });

  it('新核定使整卷无解时拒绝并保留原状态', () => {
    const s = defaultState();
    const before = structuredClone(s);
    const res = approveJoin(s, '1-R', '2-L'); // 共同记号 A，但成死路
    expect(res.error).toMatch(/冲突/);
    expect(res.state).toEqual(before);
    expect(res.state.joins).toHaveLength(0);
  });

  it('正确的接缝可被核定，并把断口推进到下一段', () => {
    let s = defaultState();
    const r1 = approveJoin(s, '1-R', '3-L'); // 共同记号 B
    expect(r1.error).toBeUndefined();
    s = r1.state;
    expect(s.joins).toHaveLength(1);

    const walk = walkApprovedPrefix(s);
    expect(walk.openEnd).toBe('3-R');

    // 3-R {X,Y} 与 2-R {C} 无共同记号
    const r2 = approveJoin(s, '3-R', '2-R');
    expect(r2.error).toBeDefined();

    // 3-R → 2-L（共同 X），段2 正向，下游 2-R
    const r3 = approveJoin(s, '3-R', '2-L');
    expect(r3.error).toBeUndefined();
    s = r3.state;
    const walk2 = walkApprovedPrefix(s);
    expect(walk2.openEnd).toBe('2-R');
    expect(walk2.chain.map((p) => p.segmentId)).toEqual([1, 3, 2]);

    // 2-R(C) → 4-L(C,Y)，段4 下游到卷尾 4-R，链闭合
    const r4 = approveJoin(s, '2-R', '4-L');
    expect(r4.error).toBeUndefined();
    s = r4.state;
    const walk3 = walkApprovedPrefix(s);
    expect(walk3.openEnd).toBeNull();
    expect(walk3.chain.map((p) => p.segmentId)).toEqual([1, 3, 2, 4]);
  });
});

describe('放映方向约束', () => {
  it('仅正向的段不能翻转（headSide 须朝卷首）', () => {
    // 段2 headSide=L、仅正向；若让其 R 端朝卷首（翻转摆放）则非法
    const s: FilmState = st({
      segments: [
        seg(1, 'H', 'X', 'L', 'both'),
        seg(2, 'T', 'X', 'L', 'forward'),
      ],
      reelHead: '1-L',
      reelTail: '2-L',
      joins: [],
    });
    // 1-R(X) → 2-R(X)：段2 需 R 朝卷首 = 翻转，违反仅正向
    expect(solve(s).solvable).toBe(false);

    // 改成双向即可解（段2 翻转）
    s.segments[1].mode = 'both';
    const r = solve(s);
    expect(r.solvable).toBe(true);
    expect(r.solutions[0].placements[1].reversed).toBe(true);
  });

  it('仅反向的段只能翻转摆放（headSide 朝卷尾）', () => {
    // 段2 headSide=L、仅反向；接片进入其 R 端（翻转摆放：R 朝卷首、L 朝卷尾）
    const s: FilmState = st({
      segments: [
        seg(1, 'H', 'X', 'L', 'both'),
        seg(2, 'T', 'X', 'L', 'reverse'),
      ],
      reelHead: '1-L',
      reelTail: '2-L',
      joins: [],
    });
    const res = solve(s);
    expect(res.solvable).toBe(true);
    expect(res.solutions[0].placements[1].reversed).toBe(true);

    // 把卷尾改到段2 的 R 端，则段2 须正向（L 朝卷首），违反仅反向
    s.reelTail = '2-R';
    expect(solve(s).solvable).toBe(false);
  });
});

describe('卷首/卷尾规则', () => {
  it('未指定卷首卷尾时无解并给出原因', () => {
    const s = defaultState();
    const res = solve({ ...s, reelHead: null, reelTail: null });
    expect(res.solvable).toBe(false);
    expect(res.reason).toMatch(/卷首/);
  });

  it('卷首尾不能在同一段（多段时）', () => {
    const s = defaultState();
    const res = solve({ ...s, reelHead: '1-L', reelTail: '1-R' });
    expect(res.solvable).toBe(false);
  });

  it('卷首/卷尾端不能参与接缝', () => {
    const s = defaultState();
    expect(checkJoin(s, '1-L', '2-L').ok).toBe(false);
  });
});

describe('结构非法的核定', () => {
  it('同一段的两端不能自接', () => {
    const s = defaultState();
    expect(checkJoin(s, '1-L', '1-R').ok).toBe(false);
  });

  it('已在接缝中的端不能再次核定', () => {
    let s = approveJoin(defaultState(), '1-R', '3-L').state;
    const check = checkJoin(s, '1-R', '2-L');
    expect(check.ok).toBe(false);
  });

  it('卷首端出现在接缝中时整卷无解', () => {
    const state: FilmState = st({
      segments: [
        seg(1, 'H', 'A', 'L', 'both'),
        seg(2, 'A', 'B', 'L', 'both'),
        seg(3, 'B', 'T', 'L', 'both'),
      ],
      reelHead: '1-L',
      reelTail: '3-R',
      joins: [j(1, '1-L', '2-L')],
    });
    expect(solve(state).solvable).toBe(false);
  });

  it('核定接缝形成环时 walk 给出错误且整卷无解', () => {
    // 卷首段 1 之后进入由 2、3、4 构成的闭环，卷尾独立在段5
    const state: FilmState = st({
      segments: [
        seg(1, 'H', 'A', 'L', 'both'),
        seg(2, 'A', 'B', 'L', 'both'),
        seg(3, 'B', 'C', 'L', 'both'),
        seg(4, 'C', 'A', 'L', 'both'),
        seg(5, 'Z', 'T', 'L', 'both'),
      ],
      reelHead: '1-L',
      reelTail: '5-R',
      joins: [
        j(1, '1-R', '2-L'),
        j(2, '2-R', '3-L'),
        j(3, '3-R', '4-L'),
        j(4, '4-R', '2-L'), // 回到已访问的段2，成环
      ],
    });
    const walk = walkApprovedPrefix(state);
    expect(walk.error).toMatch(/环/);
    expect(solve(state).solvable).toBe(false);
  });
});

describe('回溯规模', () => {
  it('12 段全连接图也能快速枚举（带解上限）', () => {
    const segments: Segment[] = [];
    for (let i = 1; i <= 12; i++) {
      segments.push(
        seg(
          i,
          i === 1 ? 'HEAD' : 'M',
          i === 12 ? 'TAIL' : 'M',
          'L',
          'both',
        ),
      );
    }
    const state: FilmState = st({
      segments,
      reelHead: endId(1, 'L'),
      reelTail: endId(12, 'R'),
      joins: [],
    });
    const t0 = Date.now();
    const res = solve(state);
    const elapsed = Date.now() - t0;
    expect(res.solvable).toBe(true);
    expect(elapsed).toBeLessThan(3000);
  });
});
