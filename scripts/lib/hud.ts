// v1.8.0：用真实世界驱动界面，记录最终送给画布的文字、字号与边界。字宽保守估算，另用浏览器核对。
import { createServer } from 'vite';
import type { Input } from '../../src/systems/Input';
import type { Rect } from '../../src/ui/widgets';

const loader = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true } });
const load = (path: string) => loader.ssrLoadModule('/src/' + path + '.ts');
export const { World } = await load('game/World') as typeof import('../../src/game/World');
export const { HUD } = await load('ui/HUD') as typeof import('../../src/ui/HUD');
export const { CharacterScreen } = await load('ui/CharacterScreen') as typeof import('../../src/ui/CharacterScreen');
export const { Renderer } = await load('render/Renderer') as typeof import('../../src/render/Renderer');
export const { CHARACTERS } = await load('systems/Characters') as typeof import('../../src/systems/Characters');
export const { LEVELS } = await load('systems/Levels') as typeof import('../../src/systems/Levels');
export const { BOSSES } = await load('systems/Bosses') as typeof import('../../src/systems/Bosses');
// v1.8.0：临时僚机可由消耗品、邮袋重放和技能生成，覆盖真实创建入口。
export const { applyReward, REWARD_BY_ID, updateRewards } = await load('systems/Rewards') as typeof import('../../src/systems/Rewards');
export const { spawnSkillMinion } = await load('systems/SkillSystem') as typeof import('../../src/systems/SkillSystem');
export const { killEnemy } = await load('systems/Combat') as typeof import('../../src/systems/Combat');
// v1.8.0：在同一个输入模块切换左右手，验证预警避让。
export const { pauseButtonRect, skillButtonRect, toggleJoystickRight } = await load('systems/Input') as typeof import('../../src/systems/Input');
export const widgets = await load('ui/widgets') as typeof import('../../src/ui/widgets');
// v1.8.0：战斗界面与武器、减闪开关必须来自同一个模块实例。
export const motion = await load('render/motion') as typeof import('../../src/render/motion');
export const { EVOLUTIONS, CATALOG_MAP, weaponDefOf } = await load('weapons/registry') as typeof import('../../src/weapons/registry');
// v1.8.0：在同一个世界实例上比较机关命中、地面占位及最终广播。
export const { battleRadio, groundWarnings, coversGround, project } = await load('ui/battleSignals') as typeof import('../../src/ui/battleSignals');
export const { updateJaws, updateFoldWalls, updateStormGates, stormGateSide } = await load('systems/BossProps') as typeof import('../../src/systems/BossProps');
await loader.close();

// v1.8.0：后期组合帧显式放入正在显示的教学，避免首播截止让原有布局断言失去覆盖。
export function activeSkillTutorial(hud: InstanceType<typeof HUD>, world: InstanceType<typeof World>): void {
  hud['tutUntil'] = world.time + 10;
}

// v1.8.0：独立求解的正向样例要求地面无遮挡。保留出圈状态、机关和口令，把圈边与机关放到镜头外。
export function clearHintArea(world: InstanceType<typeof World>): void {
  world.storm.radius = 1000;
  for (const mark of [...world.sealSpots,...world.mintSeals]) mark.x = mark.owner.x;
  for (const jaw of world.jaws) jaw.cx = jaw.owner.x;
}

// v1.8.0：直接读实画气泡底板，教学可换边、收边，不能从技能按钮的位置反推。
export function skillBubble(): Rect | null {
  const corner=paths.findLastIndex((v,i)=>v.op==='quadraticCurveTo' && paths[i+4]?.op==='quadraticCurveTo'
    && paths[i+4]!.args[1]!-v.args[1]! === 32 && v.args[0]!-paths[i+4]!.args[0]!>100);
  if (corner<0) return null;
  const [right,topY]=paths[corner]!.args;
  const left=paths[corner+4]!.args[0]!;
  return {x:left,y:topY!,w:right!-left,h:32};
}

export const saved = new Map<string, string>();
export function storage(blocked = false) {
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem(key: string) { if (blocked) throw Error('禁读'); return saved.get(key) ?? null; },
    setItem(key: string, value: string) { if (blocked) throw Error('禁写'); saved.set(key, value); },
  } });
}
storage();
const audio = new Proxy({}, { get: () => () => {} }) as ConstructorParameters<typeof World>[0];
export function run(levelIndex = 0, id = 'survivor', mutations: string[] = [], base?: ConstructorParameters<typeof World>[2]) {
  const world = new World(audio, mutations, base, 'scavenger', id, { levelIndex });
  world.time = 20;
  return world;
}
export function spawn(world: InstanceType<typeof World>, index = 0, x = 0, y = 0) {
  const e = world.spawnEnemy(BOSSES[world.level.bosses[index]!]!.def, x, y, 1, 1);
  world.bosses.register(e, world);
  return e;
}
export const sizes = [[390,844],[375,667],[844,390],[1280,800],[320,568],[667,375],[640,519],[640,520]] as const;
export const area = (a: Rect, b: Rect) => Math.max(0, Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x))
  * Math.max(0, Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y));
export const labels: (Rect & { text: string; alpha: number })[] = [];
export const paths: { op: string; args: number[] }[] = [];
const fontSize = () => Number(/([\d.]+)px/.exec(ctx.font)?.[1]);
function width(text: string): number {
  return Array.from(text).reduce((n, c) => n + (c.charCodeAt(0) < 128 ? 0.62 : 1)*fontSize() + (parseFloat(ctx.letterSpacing) || 0), 0);
}
let scaleY = 1;
const stack: { scaleY: number; font: string; textAlign: CanvasTextAlign; letterSpacing: string; globalAlpha: number }[] = [];
export const ctx = new Proxy({
  font:'12px sans-serif', letterSpacing:'0px', globalAlpha:1, textAlign:'left',
  save() { const {font,textAlign,letterSpacing,globalAlpha} = ctx; stack.push({font,textAlign,letterSpacing,globalAlpha,scaleY}); },
  restore() {
    const state=stack.pop()!;
    scaleY=state.scaleY;
    Object.assign(ctx,state);
  },
  scale(_x:number,y:number) { scaleY*=y; },
  getTransform: () => ({a:1}),
  measureText: (s:string) => ({ width:width(s) }),
  fillText(text:string, x:number, y:number) {
    const w=width(text), h=fontSize()*scaleY;
    labels.push({ text, x:x-(ctx.textAlign==='right'?w:ctx.textAlign==='center'?w/2:0), y:y-h/2, w, h, alpha:ctx.globalAlpha });
  },
  createLinearGradient: () => ({addColorStop(){}}),
  createRadialGradient: () => ({addColorStop(){}}),
}, { get:(o,k) => Reflect.get(o,k) ?? ((...args:number[])=>paths.push({op:String(k),args})) }) as unknown as CanvasRenderingContext2D;
Object.assign(globalThis,{document:{createElement:()=>({getContext:()=>ctx})}});
export function paint(hud: InstanceType<typeof HUD>, world: InstanceType<typeof World>, w=390, h=844, joy: Input['joystick']=null, overlay=false) {
  labels.length=paths.length=0;
  const zoom = Math.max(0.55, Math.min(w/720,h/720,1));
  // v1.8.0：与实际绘制入口相同，黑潮和普通局都只从世界读取本帧缩放。
  world.viewZoom=zoom*(world.darkNight?1.15:1);
  hud.draw(ctx,world,w,h,1/60,overlay,{isTouch:true,joystick:joy} as Input);
  return labels.filter(l=>l.alpha>0).map(l=>l.text).join('|');
}
export function renderer(zoom: number): InstanceType<typeof Renderer> {
  return Object.assign(Object.create(Renderer.prototype), { ctx, zoom, width:390, height:844, time:1, background:{setBiome(){},drawBiome(){},drawGridWorld(){}}, viewL:-900, viewR:900, viewT:-900, viewB:900 });
}
