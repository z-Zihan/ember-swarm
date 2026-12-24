// v1.8.0：无头运行真实入口，手动推进帧。画布沿用战斗检查的文字、路径和命中记录。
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
const loader = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true } });
// v1.8.0：直接创建对局的检查也要能像标题出发一样放行贴图。
export const { allowScreenImages } = await loader.ssrLoadModule('/src/render/startupImages.ts') as typeof import('../../src/render/startupImages');
// v1.8.0：用暂停菜单正在控制的减闪实例检查狼。
export const { SpiritWolf } = await loader.ssrLoadModule('/src/weapons/SpiritWolf.ts') as typeof import('../../src/weapons/SpiritWolf');
try {
  await loader.ssrLoadModule('/src/main.ts');
} finally {
  await loader.close();
}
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
