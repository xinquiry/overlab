import { SoundEngine } from "../audio/soundEngine.ts";
import { getDiscipline } from "../content/disciplines/index.ts";
import { getLevel, LEVELS } from "../content/levels/index.ts";
import { InputManager } from "../input/inputManager.ts";
import { AssetCache } from "../render/preloader.ts";
import { loadSave, persistSave, recordLevelResult, type SaveDataV1 } from "../storage/save.ts";
import { StageScene } from "./stageScene.ts";

const nextFrame = (): Promise<void> =>
  new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

export class OverlabApp {
  private readonly stageEl: HTMLElement;
  private readonly loadingEl: HTMLElement;
  private readonly loadingBarEl: HTMLElement;
  private readonly loadingTextEl: HTMLElement;
  private readonly loadingPctEl: HTMLElement;

  private readonly transitionEl: HTMLElement;
  private readonly transitionBayEl: HTMLElement;
  private readonly transitionBarEl: HTMLElement;
  private readonly transitionTextEl: HTMLElement;
  private readonly transitionPctEl: HTMLElement;

  private readonly cache = new AssetCache();
  private readonly input = new InputManager();
  private readonly sound: SoundEngine;
  private save: SaveDataV1;

  private activeStage: StageScene | null = null;
  private lastTime = performance.now();
  private enterSeq = 0;
  private switching = false;
  private loopStarted = false;
  private transitionHideTimer: number | null = null;

  constructor() {
    this.save = loadSave();
    this.sound = new SoundEngine(this.save.muted);
    this.input.setTransitionLocked(true);

    this.stageEl = document.getElementById("game")!;
    this.loadingEl = document.getElementById("loading")!;
    this.loadingBarEl = document.getElementById("loading-fill")!;
    this.loadingTextEl = document.getElementById("loading-text")!;
    this.loadingPctEl = document.getElementById("loading-pct")!;

    this.transitionEl = document.getElementById("bay-transition")!;
    this.transitionBayEl = document.getElementById("bt-bay")!;
    this.transitionBarEl = document.getElementById("bt-fill")!;
    this.transitionTextEl = document.getElementById("bt-text")!;
    this.transitionPctEl = document.getElementById("bt-pct")!;

    this.initLifecycleHooks();
  }

  private initLifecycleHooks(): void {
    const autoPause = (): void => {
      this.activeStage?.autoPause();
    };
    window.addEventListener("blur", autoPause);
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) autoPause();
    });
    const unlockAudio = (): void => {
      this.sound.unlock();
    };
    window.addEventListener("pointerdown", unlockAudio, { passive: true });
    window.addEventListener("keydown", unlockAudio, { passive: true });
  }

  private resolveInitialLevelId(): string {
    if (typeof location !== "undefined") {
      const params = new URLSearchParams(location.search);
      const requested = params.get("bay") ?? params.get("level");
      if (requested && getLevel(requested)) return requested;
    }
    if (this.save.lastLevelId && getLevel(this.save.lastLevelId)) {
      return this.save.lastLevelId;
    }
    return LEVELS[0]!.id;
  }

  private setInitialLoadingProgress(pct: number, text: string): void {
    const clamped = Math.max(0, Math.min(100, Math.round(pct)));
    this.loadingBarEl.style.width = `${clamped}%`;
    this.loadingPctEl.textContent = `${clamped}%`;
    this.loadingTextEl.textContent = text;
  }

  private setBayTransitionProgress(pct: number, text: string): void {
    const clamped = Math.max(0, Math.min(100, Math.round(pct)));
    this.transitionBarEl.style.width = `${clamped}%`;
    this.transitionPctEl.textContent = `${clamped}%`;
    this.transitionTextEl.textContent = text;
  }

  private hideInitialLoading(): void {
    this.loadingEl.classList.add("fade-out");
    window.setTimeout(() => {
      this.loadingEl.hidden = true;
      this.loadingEl.classList.remove("fade-out");
    }, 360);
  }

  private hideBayTransition(): void {
    if (this.transitionHideTimer !== null) {
      window.clearTimeout(this.transitionHideTimer);
    }
    this.transitionEl.classList.add("fade-out");
    this.transitionHideTimer = window.setTimeout(() => {
      this.transitionEl.hidden = true;
      this.transitionEl.classList.remove("fade-out");
      this.transitionHideTimer = null;
    }, 280);
  }

  private startRenderLoop(): void {
    if (this.loopStarted) return;
    this.loopStarted = true;
    this.lastTime = performance.now();
    const loop = (now: number): void => {
      const dt = Math.min(Math.max(0, (now - this.lastTime) / 1000), 0.15);
      this.lastTime = now;
      if (!this.switching) {
        this.activeStage?.update(dt);
      }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  private clearBootError(): void {
    this.loadingEl.classList.remove("boot-error");
    this.loadingEl.querySelector("#loading-retry")?.remove();
  }

  private showBootError(message: string): void {
    this.loadingEl.hidden = false;
    this.loadingEl.classList.remove("fade-out");
    this.loadingEl.classList.add("boot-error");
    this.loadingPctEl.textContent = "ERROR";
    this.loadingTextEl.textContent = message;
    const card = this.loadingEl.querySelector<HTMLElement>(".loading-card");
    if (!card) return;
    let retryBtn = card.querySelector<HTMLButtonElement>("#loading-retry");
    if (!retryBtn) {
      retryBtn = document.createElement("button");
      retryBtn.id = "loading-retry";
      retryBtn.className = "loading-retry";
      retryBtn.type = "button";
      retryBtn.textContent = "重新加载实验室";
      retryBtn.addEventListener("click", () => {
        void this.boot();
      });
      card.append(retryBtn);
    }
    retryBtn.disabled = false;
  }

  async boot(): Promise<void> {
    const initialId = this.resolveInitialLevelId();
    const initialLevel = getLevel(initialId) ?? LEVELS[0]!;

    this.input.setTransitionLocked(true);
    this.clearBootError();
    this.loadingEl.hidden = false;
    this.loadingEl.classList.remove("fade-out");
    this.setInitialLoadingProgress(0, "加载实验物料图标...");

    try {
      await this.cache.preloadCore((loaded, total) => {
        const ratio = loaded / Math.max(1, total);
        this.setInitialLoadingProgress(ratio * 14, "加载实验物料图标...");
      });

      this.setInitialLoadingProgress(14, "加载 3D 精密仪器...");
      await this.cache.preloadBay(initialLevel, (progress, statusText) => {
        const clamped = Math.max(0, Math.min(1, progress));
        this.setInitialLoadingProgress(14 + clamped * 48, statusText || "加载 3D 精密仪器...");
      });

      await nextFrame();

      this.setInitialLoadingProgress(62, "装配实验台与光影...");
      const mounted = this.mountStage(initialLevel.id, false, (progress, statusText) => {
        const clamped = Math.max(0, Math.min(1, progress));
        this.setInitialLoadingProgress(62 + clamped * 34, statusText || "装配实验台与光影...");
      });
      if (!mounted) {
        throw new Error(`无法挂载实验舱: ${initialLevel.id}`);
      }

      const fontsReady =
        typeof document !== "undefined" && document.fonts?.ready
          ? Promise.race([
              document.fonts.ready.then(() => undefined),
              new Promise<void>((resolve) => window.setTimeout(resolve, 1500)),
            ])
          : Promise.resolve();

      await Promise.all([this.activeStage?.whenReady() ?? Promise.resolve(), fontsReady]);

      this.startRenderLoop();
      await nextFrame();
      await nextFrame();

      this.setInitialLoadingProgress(100, "实验室已就绪");
      this.hideInitialLoading();
      this.input.setTransitionLocked(false);
      this.cache.warmOtherBaysInBackground(
        LEVELS,
        initialLevel.id,
        () => !this.switching && Boolean(this.activeStage?.isShowcaseIdle()),
      );
    } catch (error) {
      console.error("实验室启动失败", error);
      this.input.setTransitionLocked(true);
      this.showBootError("实验舱资源加载失败，请检查网络或浏览器 WebGL 后重试");
    }
  }

  private mountStage(
    levelId: string,
    autoStart: boolean,
    onLoadProgress?: (progress: number, statusText: string) => void,
  ): boolean {
    const level = getLevel(levelId);
    if (!level) return false;
    const discipline = getDiscipline(level.disciplineId);
    if (!discipline) return false;

    if (this.save.lastLevelId !== level.id) {
      this.save = { ...this.save, lastLevelId: level.id };
      persistSave(this.save);
    }

    this.activeStage?.dispose();
    this.stageEl.hidden = false;
    document.title = `OVERLAB · ${level.code} ${level.title}`;

    this.activeStage = new StageScene(
      this.stageEl,
      level,
      discipline,
      this.save,
      this.sound,
      this.input,
      {
        autoStart,
        onLoadProgress,
        onSaveUpdated: (next) => {
          this.save = next;
          persistSave(next);
        },
        onSelectLevel: (nextLevelId, startImmediately) => {
          void this.enterLevel(nextLevelId, Boolean(startImmediately));
        },
        onLevelComplete: ({
          levelId: id,
          score,
          stars,
          bestStreak,
          accidents,
          damageCost,
          alertLevel,
          researchCompleted,
        }) => {
          this.save = recordLevelResult(this.save, id, score, stars, bestStreak, accidents, {
            damageCost,
            alertLevel,
            researchCompleted,
          });
          persistSave(this.save);
        },
      },
    );
    return true;
  }

  async enterLevel(levelId: string, autoStart = false): Promise<void> {
    const level = getLevel(levelId);
    if (!level) return;

    const seq = ++this.enterSeq;
    if (this.transitionHideTimer !== null) {
      window.clearTimeout(this.transitionHideTimer);
      this.transitionHideTimer = null;
    }

    this.switching = true;
    this.input.setTransitionLocked(true);
    this.activeStage?.setBaySwitchDisabled(true);

    this.transitionBayEl.textContent = `BAY ${level.code} · ${level.title}`;
    this.transitionEl.classList.remove("fade-out");
    this.transitionEl.hidden = false;
    this.setBayTransitionProgress(8, "准备实验舱...");

    // Let the browser paint the opaque transition curtain before any scene work begins.
    await nextFrame();
    if (seq !== this.enterSeq) return;

    try {
      await this.cache.preloadBay(level, (progress, statusText) => {
        if (seq !== this.enterSeq) return;
        const clamped = Math.max(0, Math.min(1, progress));
        this.setBayTransitionProgress(8 + clamped * 50, statusText || "加载 3D 精密仪器...");
      });
      if (seq !== this.enterSeq) return;

      await nextFrame();
      if (seq !== this.enterSeq) return;

      this.setBayTransitionProgress(58, "装配实验台与光影...");
      const mounted = this.mountStage(level.id, autoStart, (progress, statusText) => {
        if (seq !== this.enterSeq) return;
        const clamped = Math.max(0, Math.min(1, progress));
        this.setBayTransitionProgress(58 + clamped * 37, statusText || "装配实验台与光影...");
      });
      if (!mounted) {
        this.switching = false;
        this.activeStage?.setBaySwitchDisabled(false);
        this.hideBayTransition();
        this.input.setTransitionLocked(false);
        return;
      }

      this.activeStage?.setBaySwitchDisabled(true);
      await this.activeStage?.whenReady();
      if (seq !== this.enterSeq) return;

      this.switching = false;

      // Wait two settled frames so the fully compiled bay renders on canvas under the curtain.
      await nextFrame();
      await nextFrame();
      if (seq !== this.enterSeq) return;

      this.activeStage?.setBaySwitchDisabled(false);
      this.setBayTransitionProgress(100, "实验室已就绪");
      this.hideBayTransition();
      this.input.setTransitionLocked(false);
      this.cache.warmOtherBaysInBackground(
        LEVELS,
        level.id,
        () => !this.switching && Boolean(this.activeStage?.isShowcaseIdle()),
      );
    } catch (error) {
      console.error("切换实验舱失败", error);
      if (seq === this.enterSeq) {
        this.switching = false;
        this.activeStage?.setBaySwitchDisabled(false);
        this.hideBayTransition();
        this.input.setTransitionLocked(false);
      }
    }
  }
}
