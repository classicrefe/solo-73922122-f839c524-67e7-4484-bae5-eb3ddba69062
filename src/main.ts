import './styles.css';
import type { FilmState, EndId } from './core/types';
import { loadState, saveState, defaultState, clearStorage } from './core/state';
import { approveJoin } from './core/actions';
import { renderEditor } from './ui/editor';
import { renderBoard, type BoardView } from './ui/board';
import { renderGuidance } from './ui/guidance';
import { renderScreening } from './ui/screening';
import type { AppCtx } from './ui/types';

class App {
  private state: FilmState;
  private view: BoardView = { selected: null };
  private editorRoot!: HTMLElement;
  private boardRoot!: HTMLElement;
  private guidanceRoot!: HTMLElement;
  private screeningRoot!: HTMLElement;
  private toastRoot!: HTMLElement;
  private persistTimer: number | null = null;

  constructor() {
    this.state = loadState();
  }

  start(): void {
    const app = document.getElementById('app')!;
    app.innerHTML = `
      <header class="app-header">
        <h1>胶片修复接片台</h1>
        <span class="sub">录入 2～12 段旧胶片并填帧数 → 指定卷首/卷尾与放映方向 → 点选两端核定接缝 → 接成整卷后开映试映、逐条复核接缝</span>
      </header>
      <div class="layout">
        <div id="editor-col"></div>
        <div>
          <div id="board-col"></div>
          <div id="guidance-col" style="margin-top:16px"></div>
          <div id="screening-col" style="margin-top:16px"></div>
        </div>
      </div>
      <div id="toast" style="position:fixed;top:18px;left:50%;transform:translateX(-50%);z-index:99;display:flex;flex-direction:column;gap:8px;align-items:center"></div>
      <p class="footer-note">数据自动保存在浏览器 localStorage · 记号以空格/逗号/顿号分隔 · 两端须有共同记号才可接</p>
    `;
    this.editorRoot = document.getElementById('editor-col')!;
    this.boardRoot = document.getElementById('board-col')!;
    this.guidanceRoot = document.getElementById('guidance-col')!;
    this.screeningRoot = document.getElementById('screening-col')!;
    this.toastRoot = document.getElementById('toast')!;
    this.renderAll();
  }

  private ctx: AppCtx = {
    update: (next, opts) => this.update(next, opts),
    persist: () => this.persist(),
    resetDemo: () => this.resetDemo(),
    flashError: () => this.flashError(),
    notify: (msg, kind) => this.showToast(msg, kind ?? 'err'),
  } as AppCtx;

  private update(next: FilmState, opts?: { skipPersist?: boolean }): void {
    this.state = next;
    if (!opts?.skipPersist) this.persist();
    this.renderAll();
  }

  private persist(): void {
    if (this.persistTimer !== null) window.clearTimeout(this.persistTimer);
    this.persistTimer = window.setTimeout(() => {
      saveState(this.state);
      this.persistTimer = null;
    }, 250);
  }

  private resetDemo(): void {
    clearStorage();
    this.state = defaultState();
    this.view.selected = null;
    saveState(this.state);
    this.renderAll();
    this.showToast('已恢复示例数据。', 'ok');
  }

  private flashError(): void {
    const el = document.querySelector('.status-line.err');
    if (el) {
      el.classList.remove('flash');
      // 强制重排以重启动画
      void (el as HTMLElement).offsetWidth;
      el.classList.add('flash');
    }
  }

  private showToast(msg: string, kind: 'err' | 'ok' | 'warn'): void {
    const div = document.createElement('div');
    div.className = `status-line ${kind}`;
    div.style.margin = '0';
    div.style.maxWidth = '680px';
    div.textContent = msg;
    this.toastRoot.appendChild(div);
    window.setTimeout(() => div.remove(), 4200);
  }

  private renderAll(): void {
    renderEditor(this.editorRoot, this.state, this.ctx);
    renderBoard(this.boardRoot, this.state, this.view, this.ctx, (id) =>
      this.onBoardSelect(id),
    );
    renderGuidance(this.guidanceRoot, this.state, this.ctx);
    renderScreening(this.screeningRoot, this.state, this.ctx);
  }

  private onBoardSelect(payload: EndId | null): void {
    if (payload === null) {
      this.view.selected = null;
      this.renderAll();
      return;
    }
    if (!payload.includes('|')) {
      this.view.selected = payload;
      this.renderAll();
      return;
    }
    // 复合选择：执行核定
    const [a, b] = payload.split('|') as [EndId, EndId];
    const res = approveJoin(this.state, a, b);
    this.view.selected = null;
    if (res.error) {
      this.flashError();
      this.showToast(res.error, 'err');
    } else {
      this.showToast(`已核定接缝：${a} ↔ ${b}`, 'ok');
    }
    this.update(res.state);
  }
}

new App().start();
