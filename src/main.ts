// v1.7.8：先接管启动期图片预载，再初始化渲染器和各个页面模块。
import { afterTitleFrame, allowScreenImages, beginTitleBackdrop } from './render/startupImages';
import { CharacterScreen } from './ui/CharacterScreen';
import { canStart, LevelScreen } from './ui/LevelScreen';
import { baseTreeCheck } from './systems/BaseTree';
import { CHARACTER_BY_ID } from './systems/Characters';
import { SaveScreen } from './ui/SaveScreen';
import { DEFAULT_CHARACTER_ID } from './systems/Characters';
import { CONFIG } from './game/config';
import { hasFutureSave, loadRecords, peekRecords, purchaseBaseNode, readBaseRecords, submitRun, type Records } from './game/save';
import { requestPersistentStorage, requestWorker } from './game/storageGuard';
import { GAME_TRANSITIONS, StateMachine, type GameState } from './game/StateMachine';
import { World } from './game/World';
import { Renderer } from './render/Renderer';
import { layerCacheSize } from './render/spriteCache';
import { clearBossWhiteCache } from './render/bossSprites';
import { clearEnemyWhiteCache } from './render/enemySprites';
import { clearHeroWhiteCache, preloadHeroSprite } from './render/heroSprites';
import { clearWeaponTintCache } from './render/weaponSprites';
import { clearEffectTintCache, prewarmEffectSprites } from './render/effectSprites';
import { prewarmPickupSprites } from './render/pickupSprites';
import { preloadLevelSprites } from './render/creatures';
import { BOSSES } from './systems/Bosses';
import { SoundFx } from './systems/Audio';
import { Input, pauseButtonRect } from './systems/Input';
import { rollContract, type ContractId } from './systems/Contracts';
import { creditMultiplier, rollMutationOffer, type MutationId } from './systems/Mutations';
import { difficultyOf, isLastLevel, levelAt, type DifficultyTier } from './systems/Levels';
import { rollUpgrades } from './systems/Upgrades';
import { BaseScreen } from './ui/BaseScreen';
import { GameOverScreen } from './ui/GameOverScreen';
import { HUD } from './ui/HUD';
import { LevelUpScreen } from './ui/LevelUpScreen';
import { MutationScreen } from './ui/MutationScreen';
import { PauseMenu } from './ui/PauseMenu';
import { TitleScreen } from './ui/TitleScreen';
import { MenuList, dimScreen, drawTag, drawText, setKeyHintsDeviceTouch, setKeyHintsVisible, setPointerDown, TAG_H } from './ui/widgets';
import { TOKENS } from './render/color';

/** 地址带 ?debug 时才在暂停页显示帧率（玩家平时不该看到调试信息） */
const DEBUG_URL = new URLSearchParams(window.location.search).has('debug');

/** 标题画面背景的缓慢漂移速度（像素/秒），让网格和余烬有视差流动感 */
const MENU_DRIFT = { x: 18, y: -10 };
/** F3 耗时显示的滑动平均系数（指数平均，约 20 帧窗口） */
const PERF_SMOOTH = 0.05;
/** v1.7.8：空闲预载和快速开局补载共用原来的拾取物 → 特效顺序。 */
const COMBAT_PRELOADS = [prewarmPickupSprites, prewarmEffectSprites] as const;

/**
 * 游戏入口：组装渲染/输入/音频/UI，用状态机驱动 menu(⇄ base) → mutation → playing ⇄ levelup/paused → gameover 的循环。
 * 一局的全部运行时状态都在 World 中，开新局直接重建。
 */
class Game {
  private readonly renderer: Renderer;
  private readonly input: Input;
  private readonly audio = new SoundFx();
  private readonly fsm = new StateMachine<GameState>('menu', {
    ...GAME_TRANSITIONS,
    // v1.7.8：首局允许从标题直接进入战斗，保留原有菜单转移。
    menu: [...GAME_TRANSITIONS.menu, 'playing'],
  });

  private readonly title = new TitleScreen();
  private readonly base = new BaseScreen();
  private readonly mutation = new MutationScreen();
  private readonly hud = new HUD();
  private readonly pause = new PauseMenu();
  private readonly levelUp = new LevelUpScreen();
  private readonly gameOver = new GameOverScreen();

  private world: World | null = null;
  /** 本局启用的异变：「再来一局」沿用，回标题后重新选择；只存在内存，不写存档 */
  private runMutations: readonly MutationId[] = [];
  /** v1.7.8：本局打法偏好，与异变一起在「再来一局」时沿用，不写存档。 */
  private runBuildPref: World['buildPref'] = 'free';
  /** 本局主角（标题屏「选择主角」） */
  private runCharacter = DEFAULT_CHARACTER_ID;
  private readonly characterScreen = new CharacterScreen();
  private readonly levelScreen = new LevelScreen();
  /** 从基地返回时回到哪个屏（关卡屏 → 基地 → 关卡屏） */
  private baseReturn: 'menu' | 'level' = 'menu';
  private readonly saveScreen = new SaveScreen();
  /** 本局合约：进异变屏时随机（异变屏同屏展示），「再来一局」重新随机；只存在内存，不写存档 */
  private runContract: ContractId = rollContract();
  private records: Records = loadRecords();
  // v1.8.0：开局前提示新版存档只读，绘制时不反复读取本机存储。
  private futureSave = hasFutureSave();
  private menuCamX = 0;
  private menuCamY = 0;

  private lastTime = 0;
  private showDebug = false;
  /** FPS 统计（每 0.5 秒刷新一次显示值） */
  private fps = 0;
  /** 本局（playing 状态）观测到的最低帧率，开新局时重置 */
  private minFps = 999;
  /** 每半秒采样；连续低帧降质、持续高帧恢复。 */
  private lowFpsStreak = 0;
  perfDrops = 0;
  private highFpsStreak = 0;
  private fpsFrames = 0;
  private fpsTimer = 0;
  /** 暂停/升级/结算时冻结的战场底图（进入时抓一次；尺寸变化或回到战斗即作废） */
  private snapshot: HTMLCanvasElement | null = null;
  private snapshotKey = '';
  /** F3 性能打点：当帧子步数、模拟/渲染耗时的滑动平均（ms） */
  private lastSteps = 0;
  private simMs = 0;
  private drawMs = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new Renderer(canvas);
    this.input = new Input(canvas);
    this.fsm.onChange(() => this.input.clearClicks());
    this.input.onFirstGesture(() => {
      this.audio.unlock();
      // v1.7.11：首次手势后申请持久存储；结果仅供排查，不参与存档读写。
      void requestPersistentStorage().then((persistent) => {
        try {
          localStorage.setItem('ember-swarm.storage.persistent', persistent ? '1' : '0');
        } catch {
          // 浏览器禁止写入时忽略，不影响游戏。
        }
      });
    });
    window.addEventListener('storage', (e) => {
      if (e.key && !e.key.startsWith('ember-swarm.records.')) return;
      // v1.8.0：对局中的 records 保留开局进度，结算页由游戏实例保留本局结果。
      this.futureSave = hasFutureSave();
      if (this.world) return;
      if (this.fsm.state === 'base' && this.base.awaitingCheck) {
        this.refreshBase();
        return;
      }
      this.records = peekRecords();
      if (this.fsm.state === 'level') this.levelScreen.open(this.runLevel, this.records.levelProgress);
    });
    canvas.focus();
    // 开发环境暴露实例，便于在浏览器控制台 / 自动化里复现问题（生产构建不含）
    if (import.meta.env.DEV) (window as unknown as { __ember?: Game }).__ember = this;
    // v1.8.0：仅生产包启用离线入口和版本检查。
    if (!import.meta.env.DEV) this.watchForUpdates();

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible') return;
      this.lastTime = 0;
      this.resetFpsSampling();
    });

    // 窗口失焦时自动暂停，避免切出去回来已经被围死
    window.addEventListener('blur', () => {
      if (this.fsm.state === 'playing') this.openPause();
    });

    // v1.7.11：从当前部署目录注册离线缓存，不阻塞游戏启动。
    if (!import.meta.env.DEV && (location.protocol === 'http:' || location.protocol === 'https:') && 'serviceWorker' in navigator) {
      void (async () => {
        try {
          await navigator.serviceWorker.register(new URL('sw.js', document.baseURI));
        } catch (error) {
          console.warn('v1.7.11：离线缓存注册失败', error);
        }
      })();
    }
  }

  start(): void {
    requestAnimationFrame((now) => {
      this.lastTime = now;
      this.frame(now);
    });
  }

  // v1.8.0：检查不改入口，切回前台只记下待更新版本，回标题才让玩家决定。
  private pendingVersion = '';
  private applyingUpdate = false;
  private updateToken = '';
  private updateError = '';
  private readonly updateMenu = new MenuList([
    { label: '更新并重新打开', action: 'apply', variant: 'primary' },
    { label: '稍后再说', action: 'later', variant: 'secondary' },
  ]);

  private watchForUpdates(): void {
    const current = [...document.querySelectorAll<HTMLScriptElement>('script[type="module"][src]')].map((s) => s.src).join('\n');
    let checking = false;
    const check = async (): Promise<void> => {
      if (!current || checking || this.applyingUpdate || document.visibilityState !== 'visible') return;
      checking = true;
      try {
        const version = await requestWorker({ type: 'check' });
        if (typeof version === 'string' && version && version !== current) {
          this.pendingVersion = version;
          this.updateMenu.selected = 1;
        }
      } catch { /* 下次回到前台再试 */ }
      finally { checking = false; }
    };
    document.addEventListener('visibilitychange', check);
    window.addEventListener('pageshow', (e) => { if (e.persisted) void check(); });
    if (navigator.serviceWorker?.controller) void check();
  }

  private updatePrompt(w: number, h: number): void {
    this.updateMenu.layout(w / 2, h / 2 - 28, Math.min(w - 64, 320), 48, 10);
    this.updateMenu.showHints = this.input.showKeyHints;
    if (this.applyingUpdate && !this.updateToken) { this.input.consumeClick(); return; }
    const choice = this.updateMenu.update(this.input);
    if (choice === 'later' || this.input.pressedAny('Escape')) {
      this.pendingVersion = '';
      this.updateToken = '';
      this.applyingUpdate = false;
      this.updateError = '';
    } else if (choice === 'apply' && !this.applyingUpdate) {
      void this.applyUpdate();
    }
  }

  // v1.8.0：下载完成后由仍停留在标题的页面确认切换。超时或选择稍后，旧请求即失效。
  private async applyUpdate(): Promise<void> {
    const token = this.updateToken = crypto.randomUUID();
    const version = this.pendingVersion;
    const expires = Date.now() + 15000;
    this.applyingUpdate = true;
    const ready = await requestWorker({ type: 'prepare', version, token, expires }).catch(() => false);
    if (this.updateToken !== token) return;
    this.updateToken = '';
    if (ready === true && Date.now() < expires && this.fsm.state === 'menu' && this.pendingVersion === version) {
      const ok = await requestWorker({ type: 'commit', token }).catch(() => undefined);
      if (ok === true && this.fsm.state === 'menu') {
        window.location.reload();
        return;
      }
      // v1.8.0：入口替换已经发出但回执丢失时，无法断定更新失败。
      if (ok === undefined || ok === null) {
        this.applyingUpdate = false;
        this.updateError = '暂未收到更新结果，仍可使用当前版本';
        return;
      }
    }
    this.applyingUpdate = false;
    this.updateError = '更新没完成，仍可使用当前版本';
  }

  private readonly frame = (now: number): void => {
    // 限制单帧时长，防止切后台回来后时间"爆炸"
    const elapsed = this.lastTime ? (now - this.lastTime) / 1000 : 0;
    const dt = Math.min(elapsed, CONFIG.maxFrameTime);
    this.lastTime = now;
    // 键帽提示总开关：触屏设备（且本局没用过键盘）→ 所有界面的键帽都不画
    setKeyHintsVisible(this.input.showKeyHints);
    // 触屏设备上键帽一律不画（手机浏览器会偶发 keydown，不能让它把 Esc/Enter 召回屏幕）
    setKeyHintsDeviceTouch(this.input.isTouch);
    // 同步当前按住坐标，供全站按钮提供机械开关式即时按下反馈
    setPointerDown(this.input.pointerDown);
    // 虚拟摇杆只在游戏进行中生效；刚回到 playing 时把还按着的手指转成摇杆
    const playing = this.fsm.state === 'playing';
    if (playing && !this.input.joystickEnabled) this.input.resumeJoystickIfHeld();
    this.input.joystickEnabled = playing;
    this.fsm.tick(dt);
    if (elapsed > 0) this.updateFps(elapsed);

    this.handleGlobalKeys();
    this.lastSteps = 0;
    this.update(dt);
    const t0 = performance.now();
    this.draw(dt);
    this.drawMs += (performance.now() - t0 - this.drawMs) * PERF_SMOOTH;

    this.input.endFrame();
    requestAnimationFrame(this.frame);
  };

  // ───────────────────────── 逻辑 ─────────────────────────

  private handleGlobalKeys(): void {
    const { input } = this;
    if (input.pressedAny('KeyM')) this.audio.toggleMute();
    if (input.pressedAny('F3')) this.showDebug = !this.showDebug;
  }

  private update(dt: number): void {
    const { width: w, height: h } = this.renderer;
    const { input } = this;

    switch (this.fsm.state) {
      case 'menu': {
        if (this.pendingVersion) {
          this.updatePrompt(w, h);
          break;
        }
        this.menuCamX += MENU_DRIFT.x * dt;
        this.menuCamY += MENU_DRIFT.y * dt;
        this.title.heroId = this.runCharacter;
        this.title.heroName = CHARACTER_BY_ID.get(this.runCharacter)?.name ?? '幸存者';
        // v1.7.8：首局主按钮显示实际要去的第 1 关，点出发才覆盖此前的选关。
        const firstRun = this.records.runs === 0;
        const level = firstRun ? 0 : this.runLevel;
        const tier = firstRun ? 0 : this.runTier;
        this.title.levelLabel = `第 ${level + 1} 关 · ${levelAt(level).name} · ${difficultyOf(tier).name}`;
        const action = this.title.update(dt, input, w, h);
        if (action === 'start') {
          this.runLevel = level;
          this.runTier = tier;
          this.prepareDeparture(firstRun);
        } else if (action === 'level') this.openLevel();
        else if (action === 'character') this.openCharacter();
        else if (action === 'save') this.openSave();
        break;
      }

      case 'save': {
        this.menuCamX += MENU_DRIFT.x * dt;
        this.menuCamY += MENU_DRIFT.y * dt;
        if (this.saveScreen.update(dt, input, w, h) === 'back') {
          this.audio.play('select');
          // 回标题时重读存档（可能刚导入）
          this.records = loadRecords();
          this.fsm.go('menu');
        }
        break;
      }

      case 'level': {
        this.menuCamX += MENU_DRIFT.x * dt;
        this.menuCamY += MENU_DRIFT.y * dt;
        const action = this.levelScreen.update(dt, input, w, h);
        if (!action) break;
        if (action === 'back') {
          this.audio.play('select');
          this.fsm.go('menu');
        } else if (action.kind === 'base') {
          this.baseReturn = 'level';
          this.openBase();
        } else {
          this.runLevel = action.level;
          this.runTier = action.tier;
          this.audio.play('levelup');
          // 每一关都先选人：让「谁去这一班」和本班建议在出征前被看见
          this.openCharacter();
        }
        break;
      }

      case 'character': {
        this.menuCamX += MENU_DRIFT.x * dt;
        this.menuCamY += MENU_DRIFT.y * dt;
        const action = this.characterScreen.update(dt, input, w, h);
        if (action === 'back') {
          this.audio.play('select');
          this.fsm.go(this.choosingForLevel ? 'level' : 'menu');
        } else if (action && action.kind === 'pick') {
          this.runCharacter = action.id;
          // v1.7.8：主动选关仍走异变页，不按首局跳过。
          if (this.choosingForLevel) this.prepareDeparture();
          else {
            this.audio.play('levelup');
            this.fsm.go('menu');
          }
        }
        break;
      }

      case 'base': {
        this.menuCamX += MENU_DRIFT.x * dt;
        this.menuCamY += MENU_DRIFT.y * dt;
        const action = this.base.update(dt, input, w, h);
        if (!action) break;
        if (action.kind === 'back') {
          this.audio.play('select');
          this.fsm.go(this.baseReturn);
          break;
        }
        // v1.8.0：购买未确认后下一次操作只刷新报价，不能直接扣下一等级的钱。
        if (action.kind === 'refresh') {
          if (!this.refreshBase()) this.base.deny(action.id, true);
          break;
        }
        // v1.8.0：未确认时保留玩家看到的余额和等级，不把未核实的扣款显示为成功。
        const next = purchaseBaseNode(action.id, action.level);
        if (next) {
          this.records = next;
          this.base.confirm(action.id);
          this.audio.play('levelup');
        } else {
          this.base.deny(action.id, next === undefined);
          this.audio.play('hurt');
        }
        break;
      }

      case 'mutation': {
        this.menuCamX += MENU_DRIFT.x * dt;
        this.menuCamY += MENU_DRIFT.y * dt;
        const action = this.mutation.update(dt, input, w, h);
        if (action === 'back') {
          this.audio.play('select');
          this.fsm.go('menu');
        } else if (action === 'start') {
          this.runMutations = this.mutation.selected;
          this.runBuildPref = this.mutation.buildPref;
          this.startRun();
        }
        break;
      }

      case 'playing': {
        const world = this.world;
        if (!world) break;
        if (input.pressedAny('Escape') && !world.ended) {
          this.openPause();
          break;
        }
        // 主角技能：桌面 Q / 空格，触屏右下角按钮
        if (!world.ended && (input.skillPressed || input.pressedAny('KeyQ', 'Space'))) {
          if (world.skill.cast(world)) this.audio.play('select');
        }
        // 触屏：右上角暂停按钮（其余触点在左侧形成摇杆，不作为点击）
        const c = input.consumeClick();
        if (input.isTouch && !world.ended) {
          if (c) {
            const r = pauseButtonRect(w, h);
            if (c.x >= r.x && c.x <= r.x + r.w && c.y >= r.y && c.y <= r.y + r.h) {
              this.openPause();
              break;
            }
          }
        }
        this.simulate(world, dt);
        if (world.isOver) this.endRun(world);
        else if (world.player.pendingLevelUps > 0 && !world.ended) this.openLevelUp(world);
        break;
      }

      case 'levelup': {
        const world = this.world;
        if (!world) break;
        // 升级期间模拟冻结，只让相机震动和横幅继续衰减
        world.camera.update(dt);
        const picked = this.levelUp.update(dt, input, w, h);
        if (!picked) break;
        this.levelUp.reset();
        picked.apply(world);
        if (picked.kind === 'evolve') world.evolvedThisRun = true;
        world.player.pendingLevelUps--;
        world.levelUpCount++;
        // E5 加餐票：每 4 次升级送一碗热汤（回 6）
        if (world.levelUpCount % 4 === 0 && world.base('E5') > 0) {
          world.player.heal(6);
          world.texts.add(world.player.x, world.player.y - 44, '热汤 +6', '#8fd0a8', 13);
        }
        // F8 火漆封名：初武升到 V 送 1 次免费重掷
        const w0 = world.weapons[0];
        if ((picked.kind === 'weapon' || picked.kind === 'boost' || picked.kind === 'evolve') && w0?.isMaxed && world.base('F8') > 0 && !world.rewards.primeMaxGiven) {
          world.rewards.primeMaxGiven = true;
          world.rewards.rerolls++;
          world.texts.add(world.player.x, world.player.y - 56, '火漆封名 · 重掷 +1', '#ffd878', 13);
        }
        // 双栏账本 P23：没选武器卡记一笔，两笔换 1 次免费重掷
        if (world.rewards.owned.has('P23') && picked.kind !== 'weapon' && picked.kind !== 'evolve' && picked.kind !== 'boost') {
          world.rewards.skipTally++;
          if (world.rewards.skipTally >= 2) {
            world.rewards.skipTally -= 2;
            world.rewards.rerolls++;
            world.texts.add(world.player.x, world.player.y - 40, '双栏账本 · 重掷 +1', '#ffd878', 13);
          }
        }
        this.audio.play('select');
        // 一次拾取连升多级时，继续抽下一轮
        if (world.player.pendingLevelUps > 0) {
          input.clearClicks();
          this.levelUp.onReroll = () => rollUpgrades(world);
          this.levelUp.open(rollUpgrades(world), world);
        } else this.fsm.go('playing');
        break;
      }

      case 'paused': {
        const world = this.world;
        if (!world) break;
        this.pause.muted = this.audio.muted;
        const action = this.pause.update(dt, input, w, h, world);
        if (action === 'resume') {
          this.audio.play('select');
          this.fsm.go('playing');
        } else if (action === 'quit') {
          this.audio.play('select');
          this.leaveRun('menu');
        } else if (action === 'mute') {
          this.audio.toggleMute();
          this.pause.muted = this.audio.muted;
          if (!this.audio.muted) this.audio.play('select');
        }
        break;
      }

      case 'gameover': {
        const action = this.gameOver.update(dt, input, w, h);
        // v1.8.0：重试会基于最新进度重新结算，游戏实例同步保留更新后的结果。
        if (this.gameOver.records) this.records = this.gameOver.records;
        if (action === 'retry') {
          // 再来一局：沿用异变，合约重新随机
          this.runContract = rollContract();
          this.startRun();
        }
        else if (action === 'base') this.leaveRun('base');
        else if (action === 'menu') this.leaveRun('menu');
        break;
      }
    }
  }

  /** 按固定上限拆分子步推进模拟，保证高速物体的碰撞稳定（余量说明见 CONFIG.substepSlack） */
  private simulate(world: World, dt: number): void {
    const t0 = performance.now();
    this.syncView(world);
    const steps = Math.min(CONFIG.maxSubsteps, Math.max(1, Math.ceil(dt / CONFIG.maxSubstep - CONFIG.substepSlack)));
    const sub = dt / steps;
    const move = this.input.moveAxis();
    let ran = 0;
    // 多子步 = 设备已经在吃力：告诉 World 降频（分离每 2 步一次、粒子只推寿命）
    world.lowPower = steps > 1;
    for (let i = 0; i < steps; i++) {
      // v1.7.8：比较子步前后的经验与等级，不把开局自带的数值或刚开始磁吸当成拾取。
      const { xp, level } = world.player;
      world.update(sub, move);
      this.hud.updateGemTut(world, xp, level);
      ran++;
      // 升级或死亡演出结束时立即停下，剩余子步不再推进
      if (world.isOver || (world.player.pendingLevelUps > 0 && !world.ended)) break;
    }
    this.lastSteps = ran;
    this.simMs += (performance.now() - t0 - this.simMs) * PERF_SMOOTH;
  }

  // v1.8.0：再次操作、重进基地和存储通知都要读到可核实的记录，刷新后才能恢复购买。
  private refreshBase(): boolean {
    const actual = readBaseRecords();
    if (!actual) return false;
    this.records = actual;
    this.base.refreshed();
    return true;
  }

  private openBase(): void {
    if (this.fsm.state !== 'level') this.baseReturn = 'menu';
    // 进入前重读存档，保证与 localStorage 一致（多标签页等情况）
    if (this.base.awaitingCheck) this.refreshBase();
    else this.records = loadRecords();
    this.base.open();
    this.audio.play('select');
    this.fsm.go('base');
  }

  private openSave(tab: 'save' | 'achievements' = 'save'): void {
    this.saveScreen.open(tab);
    this.audio.play('select');
    this.fsm.go('save');
  }

  private openLevel(): void {
    this.records = loadRecords();
    this.levelScreen.open(this.runLevel, this.records.levelProgress ?? {});
    this.audio.play('select');
    this.fsm.go('level');
  }

  private choosingForLevel = false;

  private openCharacter(): void {
    this.choosingForLevel = this.fsm.state === 'level';
    this.characterScreen.open(this.runCharacter, levelAt(this.runLevel));
    this.audio.play('select');
    this.fsm.go('character');
  }

  /** v1.7.8：两条出发路径共用合约与贴图预载，只有标题首局跳过异变选择。 */
  private prepareDeparture(skipMutation = false): void {
    this.runContract = rollContract();
    const defaultPref = CHARACTER_BY_ID.get(this.runCharacter)?.affinity ?? 'free';
    const lv = levelAt(this.runLevel);
    // v1.7.8：即使首帧就收到出发输入，本关敌人、Boss 和所选主角也直接请求，不排在通用特效后。
    allowScreenImages();
    // 提前异步预载本关敌人池 + 本关 Boss + 主角贴图，既省内存又消除开局首见闪烁
    preloadLevelSprites(
      ['swarmer', ...lv.enemies.map((e) => e.kind)],
      lv.bosses.map((idx) => BOSSES[idx]?.kind).filter((k): k is NonNullable<typeof k> => !!k),
    );
    preloadHeroSprite(this.runCharacter);
    if (skipMutation) {
      // v1.7.8：不读取异变页残留的选择，使用无异变和当前主角的默认偏好。
      this.runMutations = [];
      this.runBuildPref = defaultPref;
      this.startRun();
      return;
    }
    this.mutation.open(rollMutationOffer(), this.runContract, defaultPref);
    const difficulty = difficultyOf(this.runTier);
    this.mutation.runLabel = `第 ${this.runLevel + 1} 关 · ${lv.name}`;
    this.mutation.difficultyLabel = `${difficulty.name} / 难度 ×${difficulty.creditMul.toFixed(2)}`;
    this.audio.play('select');
    this.fsm.go('mutation');
  }

  /** v1.1.0 本次出发的关卡与难度档（关卡选择屏设置） */
  runLevel = 0;
  runTier: DifficultyTier = 0;

  private startRun(): void {
    // v1.8.0：导入或别页替换进度后，标题快捷出发和重开也要重新验锁。
    this.records = loadRecords();
    if (!canStart(this.records.levelProgress, this.runLevel, this.runTier)) {
      this.runLevel = this.runTier = 0;
      if (this.world) this.leaveRun('menu');
      else if (this.fsm.state !== 'menu') this.fsm.go('menu');
      this.openLevel();
      return;
    }
    this.levelUp.reset();
    // v1.7.8：本关专用图已直接请求；通用图仍等标题就绪后分批预载，不阻塞开局。
    afterTitleFrame(COMBAT_PRELOADS);
    // 切局释放上一局的白剪影与武器着色离屏画布，防止 iOS Safari 显存阶梯上涨
    clearBossWhiteCache();
    clearEnemyWhiteCache();
    clearHeroWhiteCache();
    clearWeaponTintCache();
    clearEffectTintCache();
    const world = new World(this.audio, this.runMutations, this.records.base, this.runContract, this.runCharacter, { levelIndex: this.runLevel, difficultyTier: this.runTier });
    // v1.0.8：出发前选的流派偏好（只加权新武器候选）
    world.buildPref = this.runBuildPref;
    world.camera.snap(world.player.x, world.player.y);
    this.syncView(world);
    this.world = world;
    this.resetFpsSampling();
    this.applyPerfLevel(0);
    this.hud.reset();
    // 新开一局：章节背景从第 1 章直接显示，不要从上一局的章节交叉淡入
    this.renderer.resetBiome();
    this.audio.play('select');
    this.fsm.go('playing');
  }

  /** 把渲染器的可见世界尺寸（已计入镜头缩放）同步给世界：刷怪圈、粒子剔除、HUD 方位标记都依赖它 */
  private syncView(world: World): void {
    // 异变「黑潮」：视野收缩 15%（刷怪圈与粒子剔除随之收窄，玩家看到的范围变小）
    const k = world.darkNight ? 1 / 1.15 : 1;
    world.viewW = this.renderer.worldW * k;
    world.viewH = this.renderer.worldH * k;
    world.viewZoom = this.renderer.zoom * (world.darkNight ? 1.15 : 1);
  }

  private endRun(world: World): void {
    this.levelUp.reset();
    // v1.0.8：成就统计（武器数不含 F7 试用武器；满级数同样排除）
    const owned = world.weapons.filter((wpn) => !(world.trialWeapon && world.weapons.length > 1 && wpn.id === world.trialWeapon.id));
    const levelCleared = world.bossesKilled >= world.level.bosses.length;
    const levelClear = levelCleared ? { levelId: world.level.id, tier: world.difficultyTier } : undefined;
    const submit = submitRun(
      world.time, world.kills, world.weapons.map((wpn) => wpn.id), world.runCredits, world.evacuated, world.bossesKilled,
      { weaponCount: owned.length, maxedWeapons: owned.filter((wpn) => wpn.isMaxed).length, evolvedThisRun: world.evolvedThisRun, damageTaken: world.damageTaken, characterId: this.runCharacter,
        clearedThisRun: levelCleared || world.evacuated,
        // v1.1.0 通关：打掉本关全部 Boss
        levelClear }, this.records,
    );
    // v1.8.0：保留本局统计和结算结果，读不到存档时暂不计算进度。
    this.records = submit.records;
    this.gameOver.open({
      time: world.time,
      kills: world.kills,
      level: world.player.level,
      submit,
      mutations: world.mutations,
      creditMul: world.creditMul,
      evacuated: world.evacuated,
      levelCleared,
      firstClear: submit.firstClear,
      levelName: world.level?.name,
      clearLine: world.level?.story?.clearLine,
      evacMul: world.evacMul,
      contract: { id: world.contract.id, done: world.contract.done, bonus: world.contract.bonus },
      // 结算页把倍率拆开写：「难度 ×」= 难度档，「异变 ×」= 本局异变加成
      difficultyMul: difficultyOf(world.difficultyTier).creditMul,
      mutationMul: creditMultiplier(world.mutations),
      characterId: this.runCharacter,
      lastStandKills: world.lastStandKills,
      difficultyTier: world.difficultyTier,
      damageTaken: world.damageTaken,
      bossesTotal: world.level.bosses.length,
      lastLevel: isLastLevel(world.levelIndex),
      lastHurt: world.lastHurt,
    });
    this.fsm.go('gameover');
  }

  private openPause(): void {
    this.pause.open(this.input.isTouch);
    this.fsm.go('paused');
  }

  private openLevelUp(world: World): void {
    this.levelUp.onReroll = () => rollUpgrades(world);
    this.levelUp.open(rollUpgrades(world), world);
    // 手指可能还按在摇杆上：作废这个触点，抬起时不被当成选卡
    this.input.cancelPendingTouch();
    this.audio.play('levelup');
    this.fsm.go('levelup');
  }

  private leaveRun(next: 'menu' | 'base'): void {
    // 标题背景从当前镜头位置继续漂移，避免网格跳变
    if (this.world) {
      this.menuCamX = this.world.camera.x;
      this.menuCamY = this.world.camera.y;
    }
    this.levelUp.reset();
    this.world = null;
    clearBossWhiteCache();
    clearEnemyWhiteCache();
    clearHeroWhiteCache();
    clearWeaponTintCache();
    clearEffectTintCache();
    if (next === 'base') this.openBase();
    else {
      // v1.8.0：放弃保存后，标题只显示仍可读回的实际进度。
      this.records = loadRecords();
      this.fsm.go('menu');
    }
  }

  // ───────────────────────── 绘制 ─────────────────────────

  /**
   * 冻结界面的战场底图：首次调用时把当前战场画进主画布并复制到离屏画布，之后直接贴图。
   * 返回 false 表示本次没能提供底图（调用方应按普通方式绘制）。
   */
  private worldSnapshot(ctx: CanvasRenderingContext2D): boolean {
    const { renderer, world } = this;
    if (!world) return false;
    // v1.8.0：转屏后先更新画布分辨率，再判定能否复用冻结底图。
    renderer.syncResolution();
    const key = `${renderer.canvas.width}x${renderer.canvas.height}`;
    if (!this.snapshot || this.snapshotKey !== key) {
      renderer.beginFrame(0, world.camera.x, world.camera.y, renderer.zoom);
      renderer.drawWorld(world);
      renderer.drawAtmosphere();
      renderer.drawBloodMoon(world.events.bloodMoonIntensity);
      renderer.drawStormEdge(world.storm.warn);
      if (typeof document === 'undefined') return false;
      const snap = document.createElement('canvas');
      snap.width = renderer.canvas.width;
      snap.height = renderer.canvas.height;
      const g = snap.getContext('2d');
      if (!g) return false;
      g.drawImage(renderer.canvas, 0, 0);
      this.snapshot = snap;
      this.snapshotKey = key;
      return true;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(this.snapshot, 0, 0);
    ctx.setTransform(renderer.dprScale, 0, 0, renderer.dprScale, 0, 0);
    return true;
  }

  private draw(dt: number): void {
    const { renderer, world } = this;
    const { ctx, width: w, height: h } = renderer;
    const state = this.fsm.state;

    if (state === 'menu' || state === 'mutation' || state === 'base' || state === 'character' || state === 'save' || !world) {
      // v1.7.8：区分标题背后的公共背景和标题自身；标题实际用到的图不按目录误拦。
      if (state === 'menu') beginTitleBackdrop();
      renderer.beginFrame(dt, this.menuCamX, this.menuCamY);
      // 这些子页会用自己的不透明底图盖满全屏，背后的大气余烬粒子和（基地页的）标题页不必每帧重画
      const opaquePage = state === 'mutation' || state === 'character' || state === 'level' || state === 'save' || state === 'base';
      if (!opaquePage) renderer.drawAtmosphere();
      allowScreenImages();
      if (state === 'mutation') this.mutation.draw(ctx, w, h);
      else if (state === 'character') this.characterScreen.draw(ctx, w, h);
      else if (state === 'level') this.levelScreen.draw(ctx, w, h);
      else if (state === 'save') this.saveScreen.draw(ctx, w, h);
      else {
        // 基地改装页淡入完成后底图完全不透明，标题页就不必再画
        if (state === 'base' && this.base.settled) this.base.draw(ctx, w, h, this.records);
        else {
          this.title.draw(ctx, w, h, this.records, this.futureSave);
          if (state === 'menu') afterTitleFrame(COMBAT_PRELOADS);
          if (state === 'base') this.base.draw(ctx, w, h, this.records);
        }
      }
    } else if (state !== 'playing' && this.worldSnapshot(ctx)) {
      // 暂停 / 升级 / 结算：世界模拟已冻结，底图只在进入时画一次，之后每帧只贴这张图 + HUD + 菜单。
      // 手机上省掉的是一整帧战场绘制（地面、几百只虫、粒子、大气层），这是静止界面最大的一笔开销。
      this.hud.draw(ctx, world, w, h, 0, true, this.input);
      if (state === 'levelup') this.levelUp.draw(ctx, w, h, world.player.level);
      else if (state === 'paused') {
        this.pause.muted = this.audio.muted;
        this.pause.perf = DEBUG_URL ? { fps: this.fps, minFps: this.minFps === 999 ? this.fps : this.minFps, perfLevel: this.renderer.perfLevel } : null;
        this.pause.draw(ctx, world, w, h);
      }
      else if (state === 'gameover') this.gameOver.draw(ctx, w, h);
    } else {
      this.snapshot = null;
      renderer.beginFrame(dt, world.camera.x, world.camera.y, renderer.zoom);
      renderer.drawWorld(world);
      renderer.drawAtmosphere();
      renderer.drawBloodMoon(world.events.bloodMoonIntensity);
      renderer.drawStormEdge(world.storm.warn);
      // 暂停/升级时 HUD 的血条动画也随之冻结
      this.hud.draw(ctx, world, w, h, state === 'playing' ? dt : 0, state !== 'playing', this.input, renderer.zoom);

      if (state === 'levelup') this.levelUp.draw(ctx, w, h, world.player.level);
      else if (state === 'paused') {
        this.pause.muted = this.audio.muted;
        this.pause.perf = DEBUG_URL ? { fps: this.fps, minFps: this.minFps === 999 ? this.fps : this.minFps, perfLevel: this.renderer.perfLevel } : null;
        this.pause.draw(ctx, world, w, h);
      }
      else if (state === 'gameover') this.gameOver.draw(ctx, w, h);
    }

    if (state === 'menu' && this.pendingVersion) {
      dimScreen(ctx, w, h, 0.88);
      const prompt = this.applyingUpdate ? '正在准备更新…' : this.updateError || '有新版本，要现在更新吗？';
      drawText(ctx, prompt, w / 2, h / 2 - 62, { size: 17, weight: 700, align: 'center', color: TOKENS.bone });
      this.updateMenu.draw(ctx, this.fsm.timeInState, 1);
    }
    if (this.audio.muted) {
      drawTag(ctx, '静音', w - 18, h - 20, { size: 11, bg: TOKENS.steel, variant: 'outline', h: TAG_H, align: 'right' });
    }
    if (this.showDebug) this.drawDebug(ctx);
  }

  /** 把当前性能档位的粒子上限同步给 World（0: 满载 / 1: 600 / 2: 300） */
  private syncPerfToWorld(): void {
    if (!this.world) return;
    const cap = [CONFIG.render.maxParticles, 600, 300][this.renderer.perfLevel] ?? CONFIG.render.maxParticles;
    this.world.particles.setMax(cap);
  }

  private applyPerfLevel(level: number): void {
    this.renderer.setPerfLevel(level);
    this.syncPerfToWorld();
  }

  private resetFpsSampling(): void {
    this.fps = 0;
    this.minFps = 999;
    this.lowFpsStreak = this.highFpsStreak = 0;
    this.fpsTimer = this.fpsFrames = 0;
  }

  private updateFps(dt: number): void {
    this.fpsFrames++;
    this.fpsTimer += dt;
    if (this.fpsTimer >= 0.5) {
      const sampledFps = this.fpsFrames / this.fpsTimer;
      this.fps = Math.round(sampledFps);
      // 只统计 playing 状态的帧率（升级/暂停/结算界面本来就不跑模拟，不算卡顿）
      if (this.fsm.state === 'playing') {
        this.minFps = Math.min(this.minFps, this.fps);
        this.lowFpsStreak = sampledFps < 45 && this.renderer.perfLevel < 2 ? this.lowFpsStreak + 1 : 0;
        this.highFpsStreak = sampledFps >= 57 && this.renderer.perfLevel > 0 ? this.highFpsStreak + 1 : 0;
        if (this.lowFpsStreak >= 4) {
          this.lowFpsStreak = 0;
          this.applyPerfLevel(this.renderer.perfLevel + 1);
          this.perfDrops++;
        } else if (this.highFpsStreak >= 20) {
          this.highFpsStreak = 0;
          this.applyPerfLevel(this.renderer.perfLevel - 1);
        }
      } else {
        this.lowFpsStreak = this.highFpsStreak = 0;
      }
      this.fpsFrames = 0;
      this.fpsTimer = 0;
    }
  }

  private drawDebug(ctx: CanvasRenderingContext2D): void {
    const lines = [`FPS ${this.fps}`, `状态 ${this.fsm.state}`];
    const world = this.world;
    if (world) {
      lines.push(
        `敌人 ${world.enemies.length}`,
        `弹体 ${world.projectiles.length}`,
        `宝石 ${world.gems.length}`,
        `粒子 ${world.particles.count}`,
        `飘字 ${world.texts.count}`,
        `子步 ${this.lastSteps}`,
        `模拟 ${this.simMs.toFixed(2)}ms`,
      );
    }
    lines.push(`渲染 ${this.drawMs.toFixed(2)}ms`, `贴图层 ${layerCacheSize()}`);
    // 基地树自检（原来没有任何调用方，是死代码）：有问题的节点直接显示在调试面板上
    const treeProblems = baseTreeCheck();
    if (treeProblems.length > 0) lines.push(`基地树异常 ${treeProblems.length}`, ...treeProblems.slice(0, 4));
    const y0 = this.renderer.height - 20 - (lines.length - 1) * 16;
    lines.forEach((line, i) => {
      drawText(ctx, line, 18, y0 + i * 16, { size: 11, mono: true, align: 'left', color: TOKENS.steel });
    });
  }
}

const canvas = document.getElementById('game');
if (!(canvas instanceof HTMLCanvasElement)) throw new Error('找不到 #game 画布');
new Game(canvas).start();
