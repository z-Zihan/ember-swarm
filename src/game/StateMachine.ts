/**
 * 通用有限状态机 + 游戏顶层状态定义。
 * 所有合法迁移都在迁移表中显式声明，非法迁移会在控制台告警并被忽略，
 * 方便后续新增状态（如商店、结算动画）时排查流程问题。
 */

export type GameState = 'menu' | 'level' | 'base' | 'character' | 'save' | 'mutation' | 'playing' | 'paused' | 'levelup' | 'gameover';

/** 游戏顶层状态迁移表：标题 → 异变选择 → 游戏；标题 ⇄ 基地改装；结算「再来一局」沿用本局异变直接开局 */
export const GAME_TRANSITIONS: Readonly<Record<GameState, readonly GameState[]>> = {
  menu: ['mutation', 'level', 'base', 'character', 'save'],
  level: ['menu', 'base', 'character', 'mutation'],
  base: ['menu', 'level'],
  character: ['menu', 'level', 'mutation'],
  save: ['menu'],
  mutation: ['menu', 'playing'],
  playing: ['paused', 'levelup', 'gameover'],
  paused: ['playing', 'menu'],
  levelup: ['playing'],
  // v1.8.0：首通从结算直达仓库存档，离开仓库仍回标题。
  gameover: ['playing', 'menu', 'base', 'save'],
};

const CLEAR_EXIT = { label: '回基地交班', action: 'base' } as const;
const OTHER_EXIT = { label: '返回标题', action: 'menu' } as const;

/** 结算次按钮的文案与目的地同取一份，避免提示交班却回了标题。 */
export function resultExit(cleared?: boolean) {
  return cleared ? CLEAR_EXIT : OTHER_EXIT;
}

type Listener<S> = (from: S, to: S) => void;

export class StateMachine<S extends string> {
  private current: S;
  private elapsed = 0;
  private readonly listeners: Listener<S>[] = [];

  constructor(
    initial: S,
    private readonly transitions: Readonly<Record<S, readonly S[]>>,
  ) {
    this.current = initial;
  }

  get state(): S {
    return this.current;
  }

  /** 进入当前状态后经过的真实时间（秒），常用于界面淡入 */
  get timeInState(): number {
    return this.elapsed;
  }

  tick(dt: number): void {
    this.elapsed += dt;
  }

  can(to: S): boolean {
    return this.transitions[this.current].includes(to);
  }

  go(to: S): void {
    if (!this.can(to)) {
      console.warn(`[StateMachine] 非法迁移: ${this.current} → ${to}`);
      return;
    }
    const from = this.current;
    this.current = to;
    this.elapsed = 0;
    for (const fn of this.listeners) fn(from, to);
  }

  onChange(fn: Listener<S>): void {
    this.listeners.push(fn);
  }
}
