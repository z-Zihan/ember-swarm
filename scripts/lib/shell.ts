// v1.8.0：无头运行真实入口，手动推进帧。画布沿用战斗检查的文字、路径和命中记录。
import assert from 'node:assert/strict';
import { withSeed } from './controls';
import type { LevelUpScreen } from '../../src/ui/LevelUpScreen';
import { createServer } from 'vite';
import type { World } from '../../src/game/World';
import type { GameState, StateMachine } from '../../src/game/StateMachine';
import type { Renderer } from '../../src/render/Renderer';
import type { Input } from '../../src/systems/Input';
import type { GameOverScreen, RunSummary } from '../../src/ui/GameOverScreen';
import type { Rect } from '../../src/ui/widgets';
import type { Records } from '../../src/game/save';
import { ctx } from './hud';

const container = { clientWidth: 390, clientHeight: 844 };
class Canvas {
  parentElement = container;
  addEventListener() {}
  focus() {}
  getContext() { return ctx; }
}
const canvas = new Canvas();
const location = { search: '', protocol: 'file:' };
Object.assign(globalThis, {
  __APP_VERSION__: 'test', HTMLCanvasElement: Canvas, location, requestAnimationFrame() {},
  // v1.8.0：允许集成检查派发真实的跨页存储事件。
  window: Object.assign(new EventTarget(), { location }),
  document: { getElementById: () => canvas, addEventListener() {}, createElement: () => new Canvas() },
});
// v1.8.0：先从真实入口初始化注册表，预载烬狼会让循环依赖提前读到尚未赋值的颜色。
async function loadShell() {
  const loader = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true } });
  try {
    await loader.ssrLoadModule('/src/main.ts');
    const { SpiritWolf, WOLF_COLOR } = await loader.ssrLoadModule('/src/weapons/SpiritWolf.ts') as typeof import('../../src/weapons/SpiritWolf');
    const { WEAPON_DEFS } = await loader.ssrLoadModule('/src/weapons/registry.ts') as typeof import('../../src/weapons/registry');
    const { allowScreenImages } = await loader.ssrLoadModule('/src/render/startupImages.ts') as typeof import('../../src/render/startupImages');
    return { SpiritWolf, WOLF_COLOR, WEAPON_DEFS, allowScreenImages };
  } finally {
    await loader.close();
  }
}
const { SpiritWolf, WOLF_COLOR, WEAPON_DEFS, allowScreenImages } = await loadShell();
export { SpiritWolf, allowScreenImages };
interface Game {
  fsm: StateMachine<GameState>;
  renderer: Renderer;
  gameOver: GameOverScreen;
  // v1.8.0：从实际触区发起导入与导出，核对仓库显示的记录和下载回执。
  saveScreen: Pick<import('../../src/ui/SaveScreen').SaveScreen, 'open' | 'update' | 'draw'> & {
    tab: string; exportRect: Rect; importRect: Rect; confirmRect: Rect; cancelRect: Rect; backRect: Rect;
    // v1.8.0：连续选档时核对确认框实际绑定的完整档案。
    pending: { records: Records } | null;
    refreshRecords(rec?: Records): Records;
    cachedRecords: Records; message: { text: string } | null;
  };
  input: Input;
  runMutations: string[];
  runLevel: number;
  records: Records;
  world: World;
  openBase(): void;
  openLevelUp(world: World): void;
  departureReady(): boolean;
  startRun(): void;
  endRun(world: World): void;
  openPause(): void;
  frame(now: number): void;
  update(dt: number): void;
  draw(dt: number): void;
}
export const game = (window as unknown as { __ember: Game }).__ember;
export const results = game.gameOver as unknown as {
  summary: RunSummary;
  layout(w: number, h: number): { card: Rect; actions: Rect[]; retry: Rect; exit: Rect; backup: Rect | null };
};
export function resize(w: number, h: number) {
  container.clientWidth = w;
  container.clientHeight = h;
  game.renderer.resize();
}
export function inputAt(r?: Rect, key?: string): Input {
  return {
    pressedAny: (...codes: string[]) => !!key && codes.includes(key),
    consumeClick: () => r && { x: r.x + r.w / 2, y: r.y + r.h / 2 },
  } as unknown as Input;
}

// v1.8.0：只从开牌时固定序列，避免本帧先执行的模拟和粒子改变抽牌起点。
export function seededLevelUp(seed: number, advance: () => void) {
  const open = game.openLevelUp;
  game.openLevelUp = world => withSeed(seed, () => open.call(game, world));
  try { advance(); } finally { game.openLevelUp = open; }
}

// v1.8.0：沿实际画帧路径验证烬狼。仅生成选项不能证明色盘成功画完。
export function assertWolfDrawn(draw: () => void) {
  const screen = (game as unknown as { levelUp: LevelUpScreen }).levelUp;
  const wolf = screen['options'].find(o => o.key === 'weapon:wolf');
  assert.ok(wolf, '这手必须抽到烬狼');
  assert.equal(WOLF_COLOR, '#ff7a3d');
  assert.equal(WEAPON_DEFS.wolf.color, WOLF_COLOR);
  assert.equal(wolf.color, WOLF_COLOR);
  const disc = screen['drawDisc'];
  let painted = false;
  screen['drawDisc'] = (...args) => {
    disc.call(screen, ...args);
    if (args[1] === wolf) painted = true;
  };
  try { draw(); } finally { screen['drawDisc'] = disc; }
  assert.ok(painted, '烬狼色盘没有画完');
}
