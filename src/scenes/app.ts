import { SoundEngine } from "../audio/soundEngine.ts";
import { getDiscipline } from "../content/disciplines/index.ts";
import { getLevel, LEVELS } from "../content/levels/index.ts";
import { InputManager } from "../input/inputManager.ts";
import { AssetCache } from "../render/preloader.ts";
import { loadSave, persistSave, recordLevelResult, type SaveDataV1 } from "../storage/save.ts";
import { StageScene } from "./stageScene.ts";

export class OverlabApp {
  private readonly stageEl: HTMLElement;
  private readonly loadingEl: HTMLElement;
  private readonly loadingBarEl: HTMLElement;
  private readonly loadingTextEl: HTMLElement;

  private readonly cache = new AssetCache();
  private readonly input = new InputManager();
  private readonly sound: SoundEngine;
  private save: SaveDataV1;

  private activeStage: StageScene | null = null;
  private lastTime = performance.now();

  constructor() {
    this.save = loadSave();
    this.sound = new SoundEngine(this.save.muted);

    this.stageEl = document.getElementById("game")!;
    this.loadingEl = document.getElementById("loading")!;
    this.loadingBarEl = document.getElementById("loading-fill")!;
    this.loadingTextEl = document.getElementById("loading-text")!;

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

  async boot(): Promise<void> {
    this.loadingEl.hidden = false;
    await this.cache.preloadCore((loaded, total) => {
      const pct = Math.round((loaded / Math.max(1, total)) * 100);
      this.loadingBarEl.style.width = `${pct}%`;
      this.loadingTextEl.textContent = `正在初始化 3D 实验室... ${pct}%`;
    });

    this.loadingEl.hidden = true;
    this.enterLevel(this.resolveInitialLevelId());

    this.lastTime = performance.now();
    const loop = (now: number): void => {
      const dt = Math.min(Math.max(0, (now - this.lastTime) / 1000), 0.15);
      this.lastTime = now;
      this.activeStage?.update(dt);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  private enterLevel(levelId: string, autoStart = false): void {
    const level = getLevel(levelId);
    if (!level) return;
    const discipline = getDiscipline(level.disciplineId);
    if (!discipline) return;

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
        onSaveUpdated: (next) => {
          this.save = next;
          persistSave(next);
        },
        onSelectLevel: (nextLevelId, startImmediately) => {
          this.enterLevel(nextLevelId, Boolean(startImmediately));
        },
        onLevelComplete: ({ levelId: id, score, stars, bestStreak, accidents }) => {
          this.save = recordLevelResult(this.save, id, score, stars, bestStreak, accidents);
          persistSave(this.save);
        },
      },
    );
  }
}
