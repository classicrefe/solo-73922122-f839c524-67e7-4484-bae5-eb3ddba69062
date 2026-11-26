// @vitest-environment jsdom
import { describe, it, expect, beforeEach, beforeAll, vi } from 'vitest';
import { defaultState, saveState } from '../src/core/state';

beforeAll(() => {
  // jsdom 不实现 rAF，用宏任务兜底（仅影响 SVG 连线绘制时机）
  if (!globalThis.requestAnimationFrame) {
    globalThis.requestAnimationFrame = (cb: FrameRequestCallback) =>
      setTimeout(() => cb(Date.now()), 0) as unknown as number;
  }
});

beforeEach(async () => {
  vi.resetModules();
  localStorage.clear();
  saveState(defaultState());
  document.body.innerHTML = '<div id="app"></div>';
});

async function boot() {
  await import('../src/main.ts'); // 导入即启动；resetModules 保证每次重新执行
  await new Promise((r) => setTimeout(r, 10));
  return document;
}

function clickEnd(doc: Document, endId: string) {
  const node = doc.querySelector(`.end-node[data-end-id="${endId}"]`) as HTMLElement;
  expect(node).toBeTruthy();
  node.click();
}

function candidateButtons(doc: Document): HTMLButtonElement[] {
  return [...doc.querySelectorAll('.candidate-row button')] as HTMLButtonElement[];
}

describe('接片台 DOM 交互', () => {
  it('初始渲染：4 段 8 端，状态可解，第一断口仅推荐 3-L', async () => {
    const doc = await boot();
    expect(doc.querySelectorAll('.seg-block')).toHaveLength(4);
    expect(doc.querySelectorAll('.end-node')).toHaveLength(8);
    expect(doc.querySelector('.status-line.ok')?.textContent).toContain('存在完整拼卷方案');

    const rows = [...doc.querySelectorAll('.candidate-row')];
    expect(rows).toHaveLength(1);
    expect(rows[0].textContent).toContain('3-L');
    expect(doc.querySelector('.chain .pending')?.textContent).toContain('1-R');
  });

  it('点选两个无共同记号的端：弹出错误且不产生核定', async () => {
    const doc = await boot();
    clickEnd(doc, '1-L');
    clickEnd(doc, '2-R'); // ★ vs C，无共同记号
    await new Promise((r) => setTimeout(r, 0));
    const toast = doc.querySelector('#toast .status-line.err');
    expect(toast?.textContent).toContain('没有共同记号');
    expect(doc.querySelectorAll('.join-row')).toHaveLength(0);
  });

  it('点选死路接缝 1-R↔2-L：提示冲突，保留原核定与指引', async () => {
    const doc = await boot();
    clickEnd(doc, '1-R');
    clickEnd(doc, '2-L'); // 共同记号 A，但会把 S3 晾在链外
    await new Promise((r) => setTimeout(r, 0));
    const toast = doc.querySelector('#toast .status-line.err');
    expect(toast?.textContent).toMatch(/冲突/);
    // 原状态保留：没有任何已核定接缝，指引仍给出 3-L
    expect(doc.querySelectorAll('.join-row')).toHaveLength(0);
    expect(doc.querySelectorAll('.candidate-row')).toHaveLength(1);
    expect(doc.querySelector('.candidate-row')?.textContent).toContain('3-L');
  });

  it('按指引逐口核定，最终拼成完整一卷并闭合到卷尾', async () => {
    const doc = await boot();

    // 第一口：1-R ↔ 3-L
    candidateButtons(doc)[0].click();
    await new Promise((r) => setTimeout(r, 0));
    expect(doc.querySelectorAll('.join-row')).toHaveLength(1);
    expect(doc.querySelector('.chain .pending')?.textContent).toContain('3-R');

    // 第二口候选应包含 2-L（共同 X）
    const step2 = candidateButtons(doc).map((b) =>
      b.closest('.candidate-row')!.textContent,
    );
    expect(step2.some((t) => t!.includes('2-L'))).toBe(true);
    candidateButtons(doc)
      .find((b) => b.closest('.candidate-row')!.textContent!.includes('2-L'))!
      .click();
    await new Promise((r) => setTimeout(r, 0));
    expect(doc.querySelectorAll('.join-row')).toHaveLength(2);
    expect(doc.querySelector('.chain .pending')?.textContent).toContain('2-R');

    // 第三口：2-R ↔ 4-L，闭合
    candidateButtons(doc)[0].click();
    await new Promise((r) => setTimeout(r, 0));
    expect(doc.querySelectorAll('.join-row')).toHaveLength(3);
    expect(doc.querySelector('.chain')?.textContent).toContain('已闭合');
    expect(doc.querySelector('.chain .pending')).toBeNull();
    expect(doc.querySelector('.status-line.ok')?.textContent).toContain('存在完整拼卷方案');

    // 已持久化（防抖 250ms）
    await new Promise((r) => setTimeout(r, 320));
    const saved = JSON.parse(localStorage.getItem('film-splice-bench:v1')!);
    expect(saved.joins).toHaveLength(3);
  });

  it('撤销接缝后断口回退，指引重新出现', async () => {
    const doc = await boot();
    candidateButtons(doc)[0].click(); // 核定 1-R↔3-L
    await new Promise((r) => setTimeout(r, 0));
    expect(doc.querySelectorAll('.join-row')).toHaveLength(1);

    const undo = doc.querySelector('.join-row button') as HTMLButtonElement;
    undo.click();
    await new Promise((r) => setTimeout(r, 0));
    expect(doc.querySelectorAll('.join-row')).toHaveLength(0);
    expect(doc.querySelector('.chain .pending')?.textContent).toContain('1-R');
    expect(doc.querySelectorAll('.candidate-row')).toHaveLength(1);
  });

  it('编辑器修改记号后指引实时重算', async () => {
    const doc = await boot();
    // 把 S3 左端的 B 去掉，1-R 与 3-L 不再相容，候选列表变化
    const inputs = doc.querySelectorAll('.seg-card input[type="text"]');
    const s3Left = inputs[4] as HTMLInputElement; // 第3张卡的左端输入
    expect(s3Left.value).toBe('B');
    s3Left.value = '';
    s3Left.dispatchEvent(new Event('input', { bubbles: true }));
    s3Left.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 320));
    // 此时 1-R 只能接 2-L（死路），没有任何能成卷的候选
    const errs = [...doc.querySelectorAll('.status-line.err')].map((e) => e.textContent);
    expect(errs.some((t) => t!.includes('没有任何对接端'))).toBe(true);
    expect(doc.querySelectorAll('.candidate-row')).toHaveLength(0);
  });
});
