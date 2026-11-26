import type { FilmState } from '../core/types';

export interface AppCtx {
  update(next: FilmState, opts?: { skipPersist?: boolean }): void;
  persist(): void;
  resetDemo(): void;
  flashError(): void;
  notify(msg: string, kind?: 'err' | 'ok' | 'warn'): void;
}
