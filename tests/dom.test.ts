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

const tick = () => new Promise((r) => setTimeout(r, 0));

/** 模拟刷新：重置模块后重新启动应用（localStorage 保留） */
async function reboot() {
  vi.resetModules();
  await import('../src/main.ts');
  await new Promise((r) => setTimeout(r, 10));
  return document;
}

function buttonByText(doc: Document, text: string): HTMLButtonElement {
  const btn = [...doc.querySelectorAll('button')].find((b) =>
    b.textContent!.includes(text),
  );
  expect(btn).toBeTruthy();
  return btn as HTMLButtonElement;
}

function fillWatch(doc: Document, from: string, to: string) {
  const inputs = doc.querySelectorAll(
    '.register-form input[type="number"]',
  ) as NodeListOf<HTMLInputElement>;
  expect(inputs).toHaveLength(2);
  inputs[0].value = from;
  inputs[1].value = to;
}

function toasts(doc: Document): string[] {
  return [...doc.querySelectorAll('#toast .status-line')].map(
    (t) => t.textContent ?? '',
  );
}

/** 按指引核定示例卷全部三口接缝 */
async function approveAll(doc: Document) {
  candidateButtons(doc)[0].click(); // 1-R ↔ 3-L
  await tick();
  candidateButtons(doc)
    .find((b) => b.closest('.candidate-row')!.textContent!.includes('2-L'))!
    .click(); // 3-R ↔ 2-L
  await tick();
  candidateButtons(doc)[0].click(); // 2-R ↔ 4-L
  await tick();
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

describe('试映复检 DOM 交互', () => {
  it('初始：未核定完暂不出复检结论；帧数非法输入拒绝并保留原值', async () => {
    const doc = await boot();
    expect(doc.body.textContent).toContain('暂不出复检结论');
    expect(doc.body.textContent).toContain('已登记看片（0）');

    const framesInputs = doc.querySelectorAll('.frames-input');
    expect(framesInputs).toHaveLength(4);
    const s1 = framesInputs[0] as HTMLInputElement;
    expect(s1.value).toBe('12');

    // 非法帧数：提示并保留原帧数
    s1.value = '2';
    s1.dispatchEvent(new Event('change', { bubbles: true }));
    await tick();
    expect(toasts(doc).some((t) => t.includes('帧数'))).toBe(true);
    expect(
      (doc.querySelectorAll('.frames-input')[0] as HTMLInputElement).value,
    ).toBe('12');

    // 合法帧数生效
    const s1Again = doc.querySelectorAll('.frames-input')[0] as HTMLInputElement;
    s1Again.value = '20';
    s1Again.dispatchEvent(new Event('change', { bubbles: true }));
    await tick();
    expect(
      (doc.querySelectorAll('.frames-input')[0] as HTMLInputElement).value,
    ).toBe('20');
  });

  it('开映 → 登记 → 越界/倒置提示 → 改接 → 补录 → 刷新保留', async () => {
    const doc = await boot();
    await approveAll(doc);

    // 整卷核定完：可开启一轮试映
    expect(doc.body.textContent).toContain('可开启一轮试映');
    buttonByText(doc, '开启一轮试映').click();
    await tick();
    expect(doc.body.textContent).toContain('第 1 轮试映进行中');
    expect(doc.body.textContent).toContain('整卷共 36 帧');
    // 开映快照：按开映时的卷序与帧数编号
    expect(doc.body.textContent).toContain('S1【正向】 第 1–12 帧');
    expect(doc.body.textContent).toContain('S4【正向】 第 31–36 帧');

    // 登记 10～33：一次覆盖三条接缝（切点 12/22/30）
    fillWatch(doc, '10', '33');
    buttonByText(doc, '登记').click();
    await tick();
    expect(doc.querySelectorAll('.recheck-row .badge.done')).toHaveLength(3);
    expect(doc.querySelector('.recheck-conclusion')?.textContent).toContain(
      '均已试映复核',
    );

    // 帧号越界：提示并保留已登记结果
    fillWatch(doc, '1', '999');
    buttonByText(doc, '登记').click();
    await tick();
    expect(toasts(doc).some((t) => t.includes('越界'))).toBe(true);
    expect(doc.querySelectorAll('.record-row')).toHaveLength(1);

    // 起止倒置：同样提示并保留
    fillWatch(doc, '20', '10');
    buttonByText(doc, '登记').click();
    await tick();
    expect(toasts(doc).some((t) => t.includes('倒置'))).toBe(true);
    expect(doc.querySelectorAll('.record-row')).toHaveLength(1);

    // 途中改接：撤销第二口（3-R↔2-L）→ 暂不出复检结论，登记保留
    const undoBtns = [
      ...doc.querySelectorAll('.join-row button'),
    ] as HTMLButtonElement[];
    expect(undoBtns).toHaveLength(3);
    undoBtns[1].click();
    await tick();
    expect(doc.body.textContent).toContain('暂不出复检结论');
    expect(doc.querySelectorAll('.record-row')).toHaveLength(1);

    // 再核定原来那对断端（3-R↔2-L）：新批次号，这条要重看
    candidateButtons(doc)
      .find((b) => b.closest('.candidate-row')!.textContent!.includes('2-L'))!
      .click();
    await tick();
    expect(doc.querySelectorAll('.recheck-row .badge.done')).toHaveLength(2);
    expect(doc.querySelectorAll('.recheck-row .badge.todo')).toHaveLength(1);
    expect(doc.querySelector('.recheck-conclusion')?.textContent).toContain(
      '还有 1 条接缝待试映复核',
    );

    // 补录：仍认开映时的帧号（该接缝切点仍是第 22 帧后，覆盖 20～25）
    fillWatch(doc, '20', '25');
    buttonByText(doc, '登记').click();
    await tick();
    expect(doc.querySelectorAll('.recheck-row .badge.done')).toHaveLength(3);
    expect(doc.querySelector('.recheck-conclusion')?.textContent).toContain(
      '均已试映复核',
    );
    expect(doc.querySelectorAll('.record-row')).toHaveLength(2);

    // 刷新后保留已复核的结果
    await new Promise((r) => setTimeout(r, 320)); // 等防抖持久化
    const doc2 = await reboot();
    expect(doc2.querySelectorAll('.recheck-row .badge.done')).toHaveLength(3);
    expect(doc2.querySelectorAll('.record-row')).toHaveLength(2);
    expect(doc2.body.textContent).toContain('第 1 轮试映进行中');
  });

  it('换过机方向开新一轮：原方向的复核不能沿用', async () => {
    const doc = await boot();
    await approveAll(doc);
    buttonByText(doc, '开启一轮试映').click(); // 默认正向过机
    await tick();
    fillWatch(doc, '10', '33');
    buttonByText(doc, '登记').click();
    await tick();
    expect(doc.querySelectorAll('.recheck-row .badge.done')).toHaveLength(3);

    // 结束本轮，改选反向过机开新一轮
    buttonByText(doc, '结束本轮试映').click();
    await tick();
    const dirSel = doc.querySelector(
      '.screening-open select',
    ) as HTMLSelectElement;
    dirSel.value = 'reverse';
    dirSel.dispatchEvent(new Event('change', { bubbles: true }));
    buttonByText(doc, '开启一轮试映').click();
    await tick();
    expect(doc.body.textContent).toContain('反向过机');
    expect(doc.querySelectorAll('.recheck-row .badge.todo')).toHaveLength(3);

    // 反向补看后全部复核
    fillWatch(doc, '10', '33');
    buttonByText(doc, '登记').click();
    await tick();
    expect(doc.querySelectorAll('.recheck-row .badge.done')).toHaveLength(3);
  });
});
