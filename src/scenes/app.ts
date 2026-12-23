import { SoundEngine } from "../audio/soundEngine.ts";
import { getDiscipline } from "../content/disciplines/index.ts";
import { getLevel } from "../content/levels/index.ts";
import { InputManager } from "../input/inputManager.ts";
import { FlightRenderer } from "../render/flightRenderer.ts";
import { AssetCache } from "../render/preloader.ts";
import { loadSave, persistSave, recordLevelResult, type SaveDataV1 } from "../storage/save.ts";
import { itemImg, svgIcon } from "../ui/markup.ts";
import { OverworldScene } from "./overworldScene.ts";
import { StageScene } from "./stageScene.ts";

export class OverlabApp {
  private readonly overworldEl: HTMLElement;
  private readonly stageEl: HTMLElement;
  private readonly loadingEl: HTMLElement;
  private readonly loadingBarEl: HTMLElement;
  private readonly loadingTextEl: HTMLElement;

  private readonly cache = new AssetCache();
  private readonly input = new InputManager();
  private readonly sound: SoundEngine;
  private save: SaveDataV1;

  private flightRenderer?: FlightRenderer;
  private activeOverworld: OverworldScene | null = null;
  private activeStage: StageScene | null = null;
  private lastTime = performance.now();

  constructor() {
    this.save = loadSave();
    this.sound = new SoundEngine(this.save.muted);

    this.overworldEl = document.getElementById("overworld")!;
    this.stageEl = document.getElementById("game")!;
    this.loadingEl = document.getElementById("loading")!;
    this.loadingBarEl = document.getElementById("loading-fill")!;
    this.loadingTextEl = document.getElementById("loading-text")!;

    this.initStaticChrome();
    this.initViewportScaling();
    this.initLifecycleHooks();
  }

  private initStaticChrome(): void {
    const titleHtml = Array.from("胡闹实验室")
      .map((ch) => `<b data-t="${ch}">${ch}</b>`)
      .join("");
    for (const selector of ["#logo h1", "#ow-logo h1"]) {
      const el = document.querySelector(selector);
      if (el) el.innerHTML = titleHtml;
    }
    const timeEl = document.getElementById("time");
    if (timeEl) {
      timeEl.innerHTML = `${svgIcon("clock")}<span id="timer">03:00</span>`;
    }
    const pointsEl = document.getElementById("points");
    if (pointsEl) {
      pointsEl.innerHTML = `${itemImg("star")}<span id="score">0</span><div id="rank"><i></i><i></i><i></i></div>`;
    }
  }

  private initViewportScaling(): void {
    const resize = (): void => {
      const zoom = Math.min(window.innerWidth / 1600, window.innerHeight / 1030);
      document.documentElement.style.setProperty("--zoom", String(zoom));
    };
    resize();
    window.addEventListener("resize", resize);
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

  async boot(): Promise<void> {
    this.loadingEl.hidden = false;
    await this.cache.preloadCore((loaded, total) => {
      const pct = Math.round((loaded / Math.max(1, total)) * 100);
      this.loadingBarEl.style.width = `${pct}%`;
      this.loadingTextEl.textContent = `正在整理实验器材... ${pct}%`;
    });

    this.loadingEl.hidden = true;
    this.showOverworld();

    this.lastTime = performance.now();
    const loop = (now: number): void => {
      const elapsedFrame = Math.max(0, (now - this.lastTime) / 1000);
      this.lastTime = now;
      const dt = Math.min(elapsedFrame, 0.15);

      if (this.activeStage) {
        this.activeStage.update(dt, elapsedFrame);
      } else if (this.activeOverworld) {
        this.activeOverworld.update(dt);
      }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  private showOverworld(returnedLevelId?: string): void {
    this.activeStage?.dispose();
    this.activeStage = null;
    this.stageEl.hidden = true;
    this.overworldEl.hidden = false;
    document.title = "胡闹实验室 · 群岛科研基地";

    if (!this.flightRenderer) {
      const canvas = this.overworldEl.querySelector<HTMLCanvasElement>("#ow-flight")!;
      const context = canvas.getContext("webgl2", { antialias: true, alpha: false, stencil: true });
      if (context) this.flightRenderer = new FlightRenderer(canvas, context);
    }
    this.activeOverworld = new OverworldScene(
      this.overworldEl,
      this.save,
      this.sound,
      this.input,
      this.flightRenderer,
      {
        onEnterLevel: (levelId) => {
          void this.enterLevel(levelId);
        },
        onSaveUpdated: (next) => {
          this.save = next;
          persistSave(next);
        },
      },
      returnedLevelId,
    );
  }

  private async enterLevel(levelId: string): Promise<void> {
    const level = getLevel(levelId);
    if (!level) return;
    const discipline = getDiscipline(level.disciplineId);
    if (!discipline) return;

    const useLab = level.lab && this.flightRenderer;
    if (!useLab && level.theme.kind === "illustrated") {
      this.loadingEl.hidden = false;
      this.loadingBarEl.style.width = "65%";
      this.loadingTextEl.textContent = `正在进入 ${level.code} ${level.title}...`;
      await this.cache.preloadRoom(level.theme.roomArtKey);
      this.loadingBarEl.style.width = "100%";
      this.loadingEl.hidden = true;
    }

    this.activeOverworld = null;
    this.overworldEl.hidden = true;
    this.stageEl.hidden = false;
    document.title = `胡闹实验室 · ${level.code} ${level.title}`;

    this.activeStage = new StageScene(
      this.stageEl,
      level,
      discipline,
      this.save,
      this.cache,
      this.sound,
      this.input,
      {
        onExitToOverworld: () => this.showOverworld(level.id),
        onSaveUpdated: (next) => {
          this.save = next;
          persistSave(next);
        },
        onLevelComplete: ({ levelId: id, score, stars, bestStreak, accidents }) => {
          this.save = recordLevelResult(this.save, id, score, stars, bestStreak, accidents);
          persistSave(this.save);
        },
      },
    );
  }
}
