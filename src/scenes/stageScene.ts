import type { SoundEngine } from "../audio/soundEngine.ts";
import { ITEM_IMAGES } from "../content/assets.ts";
import { CHARACTERS, getCharacter } from "../content/characters/index.ts";
import { DISCIPLINES } from "../content/disciplines/index.ts";
import { LEVELS } from "../content/levels/index.ts";
import { boundedPosition } from "../engine/navigation.ts";
import {
  assistStation,
  beginHoldSkill,
  canAssistStation,
  commandGoToStation,
  commandThrowToStation,
  commandWalkToFloor,
  computeSkillValue,
  computeStars,
  createWorld,
  isInSkillZone,
  releaseHoldSkill,
  startWorld,
  stepWorld,
  switchActivePlayer,
  toggleFocusOrder,
} from "../engine/simulation.ts";
import type {
  ControlMode,
  DisciplineDefinition,
  LevelDefinition,
  LevelStationSpec,
  PlayerId,
  SimEvent,
  SkillConfig,
  StationState,
  WorldState,
} from "../engine/types.ts";
import type { InputManager } from "../input/inputManager.ts";
import { StageRenderer } from "../render/stageRenderer.ts";
import {
  exportSaveCode,
  importSaveCode,
  recordLevelResult,
  totalStars,
  type SaveDataV1,
} from "../storage/save.ts";
import { formatTime, itemImg, svgIcon } from "../ui/markup.ts";

interface SpotDom {
  spec: LevelStationSpec;
  el: HTMLButtonElement;
  label: HTMLElement;
  baseHtml: string;
  lastFlag: string;
  lastX: number;
  lastY: number;
  lastHidden: boolean;
}

export interface StageSceneHooks {
  autoStart?: boolean;
  onSaveUpdated: (next: SaveDataV1) => void;
  onSelectLevel: (levelId: string, autoStart?: boolean) => void;
  onLevelComplete: (result: {
    levelId: string;
    score: number;
    stars: number;
    bestStreak: number;
    accidents: string[];
  }) => void;
}

export class StageScene {
  private readonly root: HTMLElement;
  private readonly level: LevelDefinition;
  private readonly discipline: DisciplineDefinition;
  private readonly sound: SoundEngine;
  private readonly input: InputManager;
  private readonly renderer: StageRenderer;
  private readonly hooks: StageSceneHooks;
  private readonly listenerController = new AbortController();
  private save: SaveDataV1;

  private world: WorldState;
  private modal: "" | "help" | "pause" | "end" | "progress" = "";
  private spots = new Map<string, SpotDom>();
  private orderEls = new Map<number, { el: HTMLButtonElement; bar: HTMLElement }>();
  private pointerHoldId: number | null = null;
  private pointerHoldPlayerId: PlayerId | null = null;
  private selectedBayLive = true;
  private syncShowcaseUi?: () => void;
  private resetShowcaseBay?: () => void;

  private readonly interactionsEl: HTMLElement;
  private readonly ticketsEl: HTMLElement;
  private readonly timeStatEl: HTMLElement;
  private readonly timerEl: HTMLElement;
  private readonly scoreEl: HTMLElement;
  private readonly rankEl: HTMLElement;
  private readonly pauseBtn: HTMLButtonElement;
  private readonly soundBtn: HTMLButtonElement;
  private readonly backBtn: HTMLButtonElement;
  private readonly camToggleBtn: HTMLButtonElement;
  private readonly helpBtn: HTMLButtonElement;
  private readonly tipEl: HTMLElement;
  private readonly comboEl: HTMLElement;
  private readonly bayStatusEl: HTMLElement;
  private readonly challengeEl: HTMLElement;
  private readonly shadeEl: HTMLElement;
  private readonly panelEl: HTMLElement;
  private readonly showcaseEl: HTMLElement;

  constructor(
    root: HTMLElement,
    level: LevelDefinition,
    discipline: DisciplineDefinition,
    save: SaveDataV1,
    sound: SoundEngine,
    input: InputManager,
    hooks: StageSceneHooks,
  ) {
    this.root = root;
    this.level = level;
    this.discipline = discipline;
    this.save = save;
    this.sound = sound;
    this.input = input;
    this.hooks = hooks;
    this.renderer = new StageRenderer(root);

    this.interactionsEl = root.querySelector("#interactions")!;
    this.ticketsEl = root.querySelector("#tickets")!;
    this.timeStatEl = root.querySelector("#time")!;
    this.pauseBtn = root.querySelector("#pause")!;
    this.soundBtn = root.querySelector("#sound")!;
    this.backBtn = root.querySelector("#back-showcase")!;
    this.camToggleBtn = root.querySelector("#cam-toggle")!;
    this.helpBtn = root.querySelector("#help")!;
    this.tipEl = root.querySelector("#tip")!;
    this.comboEl = root.querySelector("#combo")!;
    this.bayStatusEl = root.querySelector("#bay-status")!;
    this.challengeEl = root.querySelector("#challenge")!;
    this.shadeEl = root.querySelector("#shade")!;
    this.panelEl = root.querySelector("#panel")!;
    this.showcaseEl = root.querySelector("#scifi-showcase")!;

    this.timeStatEl.innerHTML = `${svgIcon("clock")}<span id="timer">02:00</span>`;
    const pointsEl = root.querySelector<HTMLElement>("#points")!;
    pointsEl.innerHTML = `${svgIcon("star")}<span id="score">0</span><div id="rank"><i></i><i></i><i></i></div>`;
    pointsEl.querySelector("svg")?.classList.add("sf-star-icon");
    this.timerEl = this.timeStatEl.querySelector("#timer")!;
    this.scoreEl = pointsEl.querySelector("#score")!;
    this.rankEl = pointsEl.querySelector("#rank")!;

    this.world = createWorld(level, discipline, {
      controlMode: save.controlMode,
      characters: save.characters,
    });

    this.mountStaticUi();
    this.buildStationButtons();
    this.resetRound();

    if (
      hooks.autoStart ||
      (typeof location !== "undefined" &&
        new URLSearchParams(location.search).get("autostart") === "1")
    ) {
      this.beginPlaying();
    }
  }

  private mountStaticUi(): void {
    const signal = this.listenerController.signal;
    this.helpBtn.innerHTML = `${svgIcon("book")}实验手册`;
    this.backBtn.innerHTML = `${svgIcon("redo")}3D 展厅`;
    this.pauseBtn.innerHTML = svgIcon("pause");
    this.updateSoundButton();

    this.pauseBtn.onclick = () => this.showPanel("pause");
    this.helpBtn.onclick = () => this.showPanel("help");
    this.backBtn.onclick = () => this.resetRound();
    this.camToggleBtn.onclick = () => {
      if (this.world.mode !== "running") return;
      this.renderer.togglePlayCamera();
      this.syncCamToggleLabel();
      this.sound.play("pop");
    };
    this.syncCamToggleLabel();
    this.mountShowcase();

    this.soundBtn.onclick = () => {
      const muted = this.sound.toggleMuted();
      this.save = { ...this.save, muted };
      this.hooks.onSaveUpdated(this.save);
      this.updateSoundButton();
      this.syncShowcaseUi?.();
    };
    this.shadeEl.onclick = (e) => {
      if (e.target === this.shadeEl && this.modal !== "end") {
        this.closePanel();
      }
    };

    const labCanvas = this.root.querySelector<HTMLCanvasElement>("#lab-3d");
    if (labCanvas) {
      labCanvas.addEventListener(
        "click",
        (e) => {
          if (this.modal || this.world.mode !== "running") return;
          if (this.renderer.wasLastPointerDrag()) return;
          const pick = this.renderer.pickAtClientPoint(e.clientX, e.clientY);
          if (!pick) return;
          if (pick.kind === "station") {
            const events: SimEvent[] = [];
            commandGoToStation(
              this.world,
              this.level,
              this.discipline,
              this.world.activePlayerId,
              pick.stationId,
              events,
            );
            this.handleEvents(events);
          } else {
            const floorPos = boundedPosition(
              pick.x,
              pick.y,
              this.level.bounds,
              this.level.obstacles,
            );
            commandWalkToFloor(this.world, this.level, this.world.activePlayerId, floorPos);
          }
        },
        { signal },
      );
      labCanvas.addEventListener(
        "contextmenu",
        (e) => {
          e.preventDefault();
          if (this.modal || this.world.mode !== "running") return;
          const pick = this.renderer.pickAtClientPoint(e.clientX, e.clientY);
          if (pick?.kind === "station") {
            const events: SimEvent[] = [];
            commandThrowToStation(
              this.world,
              this.level,
              this.discipline,
              this.world.activePlayerId,
              pick.stationId,
              events,
            );
            this.handleEvents(events);
          }
        },
        { signal },
      );
    }
  }

  private mountShowcase(): void {
    const modeLabels: Record<ControlMode, string> = {
      solo: "单人模式",
      "solo-dual": "单人双控",
      "coop-local": "本地双人",
    };
    const modeOrder: ControlMode[] = ["solo", "solo-dual", "coop-local"];
    const starsBtn = this.showcaseEl.querySelector<HTMLButtonElement>("#sf-stars");
    const suitBtn = this.showcaseEl.querySelector<HTMLButtonElement>("#sf-suit")!;
    const modeBtn = this.showcaseEl.querySelector<HTMLButtonElement>("#sf-mode")!;
    const soundBtn = this.showcaseEl.querySelector<HTMLButtonElement>("#sf-sound")!;
    const launchBtn = this.showcaseEl.querySelector<HTMLButtonElement>("#sf-launch")!;
    const pillEl = this.showcaseEl.querySelector<HTMLElement>("#sf-hero-pill");
    const bestEl = this.showcaseEl.querySelector<HTMLElement>("#sf-hero-best");
    const titleEl = this.showcaseEl.querySelector<HTMLElement>("#sf-stage-title")!;
    const descEl = this.showcaseEl.querySelector<HTMLElement>("#sf-stage-desc")!;
    const keysEl = this.showcaseEl.querySelector<HTMLElement>(".sf-keys")!;
    const baysNav = this.showcaseEl.querySelector<HTMLElement>("#sf-bays")!;

    const renderBayCards = () => {
      const maxStars = LEVELS.length * 3;
      const earnedTotal = totalStars(this.save);
      if (starsBtn) {
        starsBtn.innerHTML = `${svgIcon("star")}${earnedTotal}/${maxStars} 星`;
      }
      const progress = this.save.levels[this.level.id];
      if (pillEl) {
        pillEl.textContent = `BAY ${this.level.code} · LIVE`;
        pillEl.style.background = this.level.theme.accentColor;
      }
      if (bestEl) {
        bestEl.textContent = progress?.bestScore
          ? `${this.level.duration}S · 最高 ${progress.bestScore} PTS`
          : `${this.level.duration}S · 第三人称 / 自由 3D`;
      }
      titleEl.textContent = this.level.title;
      descEl.textContent = this.level.showcaseDescription ?? this.level.subtitle;

      baysNav.innerHTML = LEVELS.map((lvl) => {
        const active = lvl.id === this.level.id;
        const p = this.save.levels[lvl.id];
        const earned = p?.stars ?? 0;
        const starsHtml = [0, 1, 2]
          .map((i) => svgIcon("star").replace("<svg ", `<svg class="${i < earned ? "on" : ""}" `))
          .join("");
        return (
          `<button class="sf-bay${active ? " active" : ""}" data-bay="${lvl.id}" style="--bay-accent:${lvl.theme.accentColor}">` +
          `<div class="sf-bay-head"><em>${lvl.code}</em><span class="sf-bay-stars" aria-label="${earned} 星">${starsHtml}</span></div>` +
          `<strong>${lvl.title}</strong>` +
          `<small>${lvl.showcaseTags ?? lvl.subtitle}</small>` +
          `<div class="sf-bay-meta"><span>${p?.bestScore ? `BEST ${p.bestScore}` : "READY"}</span><span>${lvl.goals[2]}★3</span></div>` +
          `</button>`
        );
      }).join("");

      for (const btn of Array.from(baysNav.querySelectorAll<HTMLButtonElement>(".sf-bay"))) {
        btn.onclick = () => {
          const bayId = btn.dataset.bay;
          if (!bayId || bayId === this.level.id) return;
          this.sound.play("pop");
          this.hooks.onSelectLevel(bayId, false);
        };
      }
    };

    const syncShowcaseButtons = () => {
      const char = getCharacter(this.save.characters.p1);
      suitBtn.innerHTML = `<i class="sf-swatch" style="background:${char.accentColor}"></i>${char.name}`;
      modeBtn.innerHTML = `${svgIcon("users")}${modeLabels[this.save.controlMode]}`;
      soundBtn.innerHTML = svgIcon(this.sound.isMuted() ? "mute" : "sound");
      this.selectedBayLive = true;
      launchBtn.disabled = false;
      launchBtn.innerHTML = `${svgIcon("play")}开始实验 <kbd>空格</kbd>`;
      if (this.save.controlMode === "coop-local") {
        keysEl.innerHTML =
          "<span><kbd>P1</kbd> WASD+空格+F抛物</span>" +
          "<span><kbd>P2</kbd> 方向键+回车+.抛物</span>" +
          "<span><kbd>Shift</kbd> 冲刺</span>" +
          "<span><kbd>V</kbd> 视角</span>";
      } else if (this.save.controlMode === "solo-dual") {
        keysEl.innerHTML =
          "<span><kbd>WASD</kbd> 移动</span>" +
          "<span><kbd>空格</kbd> 互动</span>" +
          "<span><kbd>F</kbd> 抛物</span>" +
          "<span><kbd>Tab</kbd> 切人</span>" +
          "<span><kbd>Shift</kbd> 冲刺</span>" +
          "<span><kbd>V</kbd> 视角</span>";
      } else {
        keysEl.innerHTML =
          "<span><kbd>WASD</kbd> 移动</span>" +
          "<span><kbd>空格</kbd> 互动</span>" +
          "<span><kbd>F</kbd> 抛物</span>" +
          "<span><kbd>Shift</kbd> 冲刺</span>" +
          "<span><kbd>V</kbd> 视角</span>";
      }
      renderBayCards();
    };
    this.syncShowcaseUi = syncShowcaseButtons;
    this.resetShowcaseBay = renderBayCards;
    syncShowcaseButtons();

    if (starsBtn) {
      starsBtn.onclick = () => {
        this.sound.play("pop");
        this.showPanel("progress");
      };
    }

    suitBtn.onclick = () => {
      const idx = CHARACTERS.findIndex((c) => c.id === this.save.characters.p1);
      const next = CHARACTERS[(idx + 1) % CHARACTERS.length]!;
      const p2Next = CHARACTERS[(idx + 2) % CHARACTERS.length]!;
      this.save = {
        ...this.save,
        characters: { p1: next.id, p2: p2Next.id },
      };
      this.hooks.onSaveUpdated(this.save);
      this.sound.play("pop");
      syncShowcaseButtons();
      this.resetRound();
    };

    modeBtn.onclick = () => {
      const idx = modeOrder.indexOf(this.save.controlMode);
      const nextMode = modeOrder[(idx + 1) % modeOrder.length]!;
      this.save = { ...this.save, controlMode: nextMode };
      this.hooks.onSaveUpdated(this.save);
      this.sound.play("pop");
      syncShowcaseButtons();
      this.resetRound();
    };

    soundBtn.onclick = () => {
      const muted = this.sound.toggleMuted();
      this.save = { ...this.save, muted };
      this.hooks.onSaveUpdated(this.save);
      this.updateSoundButton();
      syncShowcaseButtons();
    };

    launchBtn.onclick = () => {
      if (this.selectedBayLive) this.beginPlaying();
    };
  }

  private syncCamToggleLabel(): void {
    const mode = this.renderer.getViewMode();
    this.camToggleBtn.textContent =
      mode === "third-person" ? "视角：第三人称 [V]" : "视角：自由 3D [V]";
  }

  private updateSoundButton(): void {
    const muted = this.sound.isMuted();
    this.soundBtn.innerHTML = svgIcon(muted ? "mute" : "sound");
    this.soundBtn.title = muted ? "开启音效" : "关闭音效";
    this.soundBtn.setAttribute("aria-pressed", String(!muted));
  }

  private buildStationButtons(): void {
    this.interactionsEl.replaceChildren();
    this.spots.clear();

    for (const spec of this.level.stations) {
      const el = document.createElement("button");
      el.id = `spot-${spec.id}`;
      el.dataset.stationId = spec.id;
      el.className = `spot${spec.sign ? " tools" : ""}`;
      el.style.cssText = `left:0;top:0;--dot:${spec.tint ?? "transparent"}`;
      el.hidden = true;
      const baseHtml = `${spec.sign ? svgIcon(spec.sign) : ""}${spec.label}`;
      el.innerHTML = `<span class="label">${baseHtml}</span>`;
      el.title = spec.label;

      let caughtPointer: number | null = null;
      if (spec.kind === "processor") {
        el.addEventListener("pointerdown", (e) => {
          if (!e.isPrimary || e.button !== 0 || this.modal) return;
          caughtPointer = null;
          const player = this.world.players.find((p) => canAssistStation(this.world, p, spec.id));
          if (!player) return;
          const skill = spec.stationType
            ? this.discipline.stationSkills[spec.stationType]
            : undefined;
          const events: SimEvent[] = [];
          if (skill?.kind === "hold") {
            if (!beginHoldSkill(this.world, this.discipline, player, spec.id, events)) return;
            this.pointerHoldId = e.pointerId;
            this.pointerHoldPlayerId = player.id;
            el.setPointerCapture(e.pointerId);
          } else {
            player.bump = 0.2;
            this.world.message.until = 0;
            assistStation(this.world, this.level, this.discipline, player, spec.id, events);
          }
          player.route = [];
          player.destination = "";
          player.dash = 0;
          caughtPointer = e.pointerId;
          this.handleEvents(events);
        });
        el.addEventListener("pointerup", (e) => {
          if (this.pointerHoldId !== e.pointerId) return;
          const heldId = this.pointerHoldPlayerId;
          this.pointerHoldId = null;
          this.pointerHoldPlayerId = null;
          const player = this.world.players.find((p) => p.id === heldId);
          if (!player) return;
          const events: SimEvent[] = [];
          releaseHoldSkill(this.world, this.level, this.discipline, player, events);
          this.handleEvents(events);
        });
        el.addEventListener("pointercancel", (e) => {
          if (this.pointerHoldId === e.pointerId) {
            const heldId = this.pointerHoldPlayerId;
            this.pointerHoldId = null;
            this.pointerHoldPlayerId = null;
            const player = this.world.players.find((p) => p.id === heldId);
            if (player) player.holdingHeatStation = null;
          }
          caughtPointer = null;
        });
      }

      el.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        if (this.modal || this.world.mode !== "running") return;
        const events: SimEvent[] = [];
        commandThrowToStation(
          this.world,
          this.level,
          this.discipline,
          this.world.activePlayerId,
          spec.id,
          events,
        );
        this.handleEvents(events);
      });

      el.onclick = (e) => {
        if (caughtPointer !== null && e.detail !== 0) {
          caughtPointer = null;
          return;
        }
        caughtPointer = null;
        if (this.modal) return;
        const events: SimEvent[] = [];
        commandGoToStation(
          this.world,
          this.level,
          this.discipline,
          this.world.activePlayerId,
          spec.id,
          events,
        );
        this.handleEvents(events);
        this.syncStartVisibility();
      };

      this.interactionsEl.append(el);
      this.spots.set(spec.id, {
        spec,
        el,
        label: el.firstElementChild as HTMLElement,
        baseHtml,
        lastFlag: "",
        lastX: Number.NaN,
        lastY: Number.NaN,
        lastHidden: true,
      });
    }
  }

  private bindInput(): void {
    this.input.configure(this.save.controlMode, this.world.activePlayerId, {
      onEscape: () => {
        if (!this.modal) this.showPanel("pause");
        else if (this.modal !== "end") this.closePanel();
      },
      onHelp: () => {
        if (!this.modal) this.showPanel("help");
      },
      onToggleCamera: () => {
        if (this.modal || this.world.mode !== "running") return;
        this.renderer.togglePlayCamera();
        this.syncCamToggleLabel();
        this.sound.play("pop");
      },
      onSwitchPlayer: () => {
        if (this.modal || this.world.mode !== "running") return;
        const events: SimEvent[] = [];
        switchActivePlayer(this.world, events);
        this.input.setActivePlayer(this.world.activePlayerId);
        this.handleEvents(events);
      },
      onAnyStartKey: () => {
        if (!this.modal && this.world.mode === "ready" && this.selectedBayLive) {
          this.beginPlaying();
          return true;
        }
        return false;
      },
    });
    this.input.setEnabled(!this.modal);
  }

  dispose(): void {
    this.listenerController.abort();
    this.renderer.dispose();
  }

  private resetRound(): void {
    this.closePanel();
    this.root.classList.remove("playing", "sunset");
    this.world = createWorld(this.level, this.discipline, {
      controlMode: this.save.controlMode,
      characters: this.save.characters,
    });
    this.bindInput();
    this.resetShowcaseBay?.();

    const hasWebGL = this.renderer.configureLevel(this.level, this.world);
    if (!hasWebGL && !this.root.querySelector(".webgl-fallback")) {
      const notice = document.createElement("div");
      notice.className = "webgl-fallback";
      notice.textContent = "当前浏览器未开启 WebGL2，无法渲染 3D 实验室画面。";
      this.root.prepend(notice);
    }
    this.renderer.setCameraMode("showcase");
    this.syncCamToggleLabel();
    this.sound.resetMusic();

    this.orderEls.clear();
    this.ticketsEl.replaceChildren();
    this.challengeEl.hidden = true;
    this.tipEl.hidden = true;
    this.showcaseEl.hidden = false;
    this.root.classList.add("showcase-open");
    this.pauseBtn.disabled = true;
    this.pauseBtn.style.opacity = "0.55";
    this.syncOrders();
    this.syncHud();
    this.syncStations();
    this.renderer.render(this.world, 0);
  }

  private beginPlaying(): void {
    if (this.world.mode !== "ready") return;
    this.renderer.reset(this.world);
    const events: SimEvent[] = [];
    startWorld(this.world, events);
    const camParam =
      typeof location !== "undefined" ? new URLSearchParams(location.search).get("cam") : null;
    const defaultCam = this.save.controlMode === "coop-local" ? "orbit" : "third-person";
    const resolvedCam = camParam === "orbit" || camParam === "third-person" ? camParam : defaultCam;
    this.renderer.setCameraMode(resolvedCam);
    this.syncCamToggleLabel();
    this.showcaseEl.hidden = true;
    this.root.classList.remove("showcase-open");
    this.sound.resetMusic();
    this.handleEvents(events);
    this.syncStartVisibility();
  }

  private syncStartVisibility(): void {
    if (this.world.mode === "running") {
      this.root.classList.add("playing");
      this.tipEl.hidden = false;
      this.pauseBtn.disabled = false;
      this.pauseBtn.style.opacity = "1";
    }
  }

  autoPause(): void {
    this.input.clear();
    if (this.world.mode === "running" && !this.modal) {
      this.showPanel("pause");
    }
  }

  update(dt: number): void {
    if (this.modal) return;

    if (this.world.mode === "running") {
      const inputs = this.input.sample();
      const yaw = this.renderer.getCameraYaw();
      const cos = Math.cos(yaw);
      const sin = Math.sin(yaw);
      for (const id of ["p1", "p2"] as const) {
        const inp = inputs[id];
        if (Math.abs(inp.moveX) > 0.001 || Math.abs(inp.moveY) > 0.001) {
          const wx = inp.moveX * cos + inp.moveY * sin;
          const wy = -inp.moveX * sin + inp.moveY * cos;
          inp.moveX = wx;
          inp.moveY = wy;
        }
      }

      let firstSubstep = true;
      for (let left = dt; left > 0 && !this.modal; left -= 1 / 60) {
        const stepDt = Math.min(1 / 60, left);
        const frameInputs = firstSubstep
          ? inputs
          : {
              p1: {
                ...inputs.p1,
                interactPressed: false,
                interactReleased: false,
                dashPressed: false,
                throwPressed: false,
              },
              p2: {
                ...inputs.p2,
                interactPressed: false,
                interactReleased: false,
                dashPressed: false,
                throwPressed: false,
              },
            };
        firstSubstep = false;
        const events = stepWorld(this.world, this.level, this.discipline, frameInputs, stepDt);
        this.handleEvents(events);
      }

      const hasFire = Object.values(this.world.stations).some((s) => s.onFire);
      this.sound.tickMusic(this.world.remaining, hasFire);
    }

    this.renderer.render(this.world, dt);
    this.syncOrders();
    this.syncStations();
    this.syncHud();
    if (this.world.finale.active) this.drawChallenge();
  }

  private handleEvents(events: readonly SimEvent[]): void {
    if (events.length === 0) return;
    this.renderer.consumeEvents(events, this.level);

    for (const ev of events) {
      if (ev.type === "sound") {
        this.sound.play(ev.sfx);
      } else if (ev.type === "finaleStart") {
        this.root.classList.add("sunset");
        this.challengeEl.hidden = false;
        this.drawChallenge();
      } else if (ev.type === "starEarned") {
        this.sound.play("bell");
      } else if (ev.type === "roundEnd") {
        this.save = recordLevelResult(
          this.save,
          this.level.id,
          ev.score,
          ev.stars,
          this.world.bestStreak,
          this.world.discoveredAccidents,
        );
        this.hooks.onLevelComplete({
          levelId: this.level.id,
          score: ev.score,
          stars: ev.stars,
          bestStreak: this.world.bestStreak,
          accidents: [...this.world.discoveredAccidents],
        });
        this.showPanel("end");
      }
    }
  }

  private drawChallenge(): void {
    const n = this.world.finale.delivered.length;
    const total = this.world.finale.products.length;
    this.challengeEl.classList.toggle("won", n === total);
    this.challengeEl.innerHTML =
      `<div><strong>${n === total ? "全套收官达成！" : `终盘收官　${n}/${total}`}</strong><small>${
        n === total ? "已奖励 " : "每种各交一单　+"
      }${this.world.finale.bonus} 分</small></div>` +
      this.world.finale.products
        .map((p) => {
          const done = this.world.finale.delivered.includes(p);
          return `<span class="${done ? "checked" : ""}">${itemImg(p)}${done ? svgIcon("check") : ""}</span>`;
        })
        .join("");
  }

  private syncOrders(): void {
    const activeIds = new Set(this.world.orders.map((o) => o.id));
    for (const [id, entry] of this.orderEls) {
      if (!activeIds.has(id)) {
        entry.el.remove();
        this.orderEls.delete(id);
      }
    }

    for (const order of this.world.orders) {
      let entry = this.orderEls.get(order.id);
      if (!entry) {
        const recipe = this.discipline.recipes[order.product];
        const el = document.createElement("button");
        el.className = "ticket";
        el.setAttribute("aria-pressed", "false");
        el.style.setProperty("--tint", recipe?.color ?? "#157a6c");
        const name = this.discipline.items[order.product]?.name ?? order.product;
        el.title = `${recipe?.how ?? ""} · 点击追踪`;
        el.innerHTML = `<div class="head">${itemImg(order.product)}<span>${name}</span><strong>+${
          recipe?.value ?? 60
        }</strong></div><div class="chain">${(recipe?.chain ?? [])
          .map((x) => (ITEM_IMAGES[x] ? itemImg(x) : svgIcon(x)))
          .join("")}</div><div class="bar"><i></i></div>`;
        el.onclick = () => {
          if (this.modal) return;
          if (this.world.mode === "ready") this.beginPlaying();
          const events: SimEvent[] = [];
          toggleFocusOrder(this.world, order.id, events);
          this.handleEvents(events);
        };
        this.ticketsEl.append(el);
        entry = { el, bar: el.querySelector("i")! };
        this.orderEls.set(order.id, entry);
      }

      const ratio = Math.max(order.left / order.life, 0);
      entry.bar.style.transform = `scaleX(${ratio.toFixed(3)})`;
      entry.bar.style.background = ratio < 0.22 ? "#c4382f" : ratio < 0.48 ? "#c27e1c" : "";
      const picked = order.id === this.world.focusOrderId;
      entry.el.classList.toggle("picked", picked);
      entry.el.setAttribute("aria-pressed", String(picked));
      entry.el.classList.toggle("late", ratio < 0.16);
    }
  }

  private skillMarkup(skill: SkillConfig): string {
    if (skill.kind === "mash") {
      const dots = "<i></i>".repeat(skill.taps);
      return `<b>${skill.verb}</b><span class="taps">${dots}</span>`;
    }
    return `<b>${skill.verb}</b><span class="dial"><i style="left:${100 * skill.low}%;width:${
      100 * (skill.high - skill.low)
    }%"></i><u></u></span>`;
  }

  private updateSkillDom(st: StationState, skill: SkillConfig, label: HTMLElement): void {
    const t = `${Math.ceil(st.left)}s`;
    if (label.lastElementChild && label.lastElementChild.textContent !== t) {
      label.lastElementChild.textContent = t;
    }
    if (skill.kind === "mash") {
      if (label.dataset.step !== String(st.taps)) {
        label.querySelectorAll(".taps i").forEach((el, i) => {
          el.classList.toggle("on", i < st.taps);
        });
        label.dataset.step = String(st.taps);
      }
    } else {
      const value = computeSkillValue(st, skill);
      const needle = label.querySelector("u");
      if (needle) needle.style.left = `${100 * value}%`;
      label.classList.toggle("green", isInSkillZone(value, skill));
    }
  }

  private syncStations(): void {
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    for (const spot of this.spots.values()) {
      const { spec, el, label } = spot;
      const st = this.world.stations[spec.id];
      if (!st) continue;

      const isNearAny = this.world.players.some((p) => p.nearestStation === spec.id);
      const isGuide =
        this.world.mode === "running" && this.world.guidance.targetStationId === spec.id;
      const skill = st.stationType ? this.discipline.stationSkills[st.stationType] : undefined;
      const assistPlayer = this.world.players.find((p) => canAssistStation(this.world, p, spec.id));
      const showSkill = Boolean(skill && assistPlayer);

      el.classList.toggle("near", this.world.mode === "running" && isNearAny);
      el.classList.toggle("guide", isGuide);
      el.classList.toggle("skill", showSkill);
      el.classList.toggle("fire", st.onFire);
      el.classList.toggle("flash", st.flashUntil > this.world.elapsed);
      el.classList.toggle("busy", st.left > 0);
      el.classList.toggle(
        "partial",
        st.kind === "processor" && st.input.length > 0 && st.left <= 0 && !st.ready,
      );
      el.classList.toggle("ready", st.ready || Boolean(st.stash));

      const pos = this.level.lab?.positions[spec.id];
      const height = spec.kind === "processor" ? 2.15 : spec.kind === "extinguisher" ? 2.05 : 1.75;
      const projected = pos ? this.renderer.projectWorldToScreen(pos[0], height, pos[1]) : null;
      const inSafeFrame =
        projected !== null &&
        projected.visible &&
        projected.x >= 56 &&
        projected.x <= vw - 56 &&
        projected.y >= 92 &&
        projected.y <= vh - 72;

      if (projected && inSafeFrame && this.world.mode === "running") {
        const minTop = projected.x < 640 ? 140 : 96;
        const sx = Math.round(projected.x);
        const sy = Math.round(Math.max(projected.y, minTop));
        if (spot.lastHidden) {
          el.hidden = false;
          spot.lastHidden = false;
        }
        if (sx !== spot.lastX || sy !== spot.lastY) {
          el.style.transform = `translate3d(${sx}px,${sy}px,0) translate(-50%,-100%)`;
          spot.lastX = sx;
          spot.lastY = sy;
        }
      } else if (!spot.lastHidden) {
        el.hidden = true;
        spot.lastHidden = true;
      }

      const safetySeconds =
        st.ready && this.level.burnoutSeconds && this.discipline.recipes[st.out]?.volatile
          ? Math.ceil(this.level.burnoutSeconds - st.burnTimer)
          : 0;
      el.classList.toggle("burn-warning", safetySeconds > 0 && safetySeconds <= 5);

      const flag = st.onFire
        ? "fire"
        : st.kind === "breaker" && this.world.powerOverload
          ? "overload"
          : showSkill
            ? "skill"
            : st.left > 0
              ? "busy"
              : st.ready
                ? `ready:${st.out}:${safetySeconds}`
                : st.input.length > 0
                  ? `in:${st.input.join(",")}`
                  : st.kind === "tray" && st.stash
                    ? `stash:${st.stash}`
                    : "base";

      if (flag !== spot.lastFlag) {
        spot.lastFlag = flag;
        if (st.onFire) {
          label.innerHTML = `${svgIcon("flame")}着火！快灭火`;
        } else if (st.kind === "breaker" && this.world.powerOverload) {
          label.innerHTML = `${svgIcon("warning")}电网过载！点此复位`;
        } else if (showSkill && skill) {
          label.innerHTML = `${this.skillMarkup(skill)}<small></small>`;
          label.dataset.step = "";
        } else if (st.left > 0) {
          label.innerHTML = '<span class="meter"><i></i></span><span></span>';
        } else if (st.ready) {
          label.innerHTML = `${itemImg(st.out, "mini")}${safetySeconds ? `过热前 ${safetySeconds}s · 取走` : "完成 · 取走"}`;
        } else if (st.kind === "processor" && st.input.length > 0) {
          const first = st.input[0] ?? "";
          const rec = Object.values(this.discipline.recipes).find(
            (r) => r.stationType === st.stationType && r.inputs.includes(first),
          );
          const missing = rec?.inputs.find((i) => !st.input.includes(i));
          const missingName = missing ? (this.discipline.items[missing]?.name ?? missing) : "";
          label.innerHTML = `${itemImg(first, "mini")}＋${missingName}`;
        } else if (st.kind === "tray" && st.stash) {
          label.innerHTML = `${itemImg(st.stash, "mini")}暂存`;
        } else {
          label.innerHTML = spot.baseHtml;
        }
      }

      if (!showSkill) label.classList.remove("green");
      if (showSkill && skill) {
        this.updateSkillDom(st, skill, label);
      } else if (st.left > 0 && st.duration > 0) {
        const fill = label.querySelector("i");
        if (fill) {
          const pct = Math.max(0, Math.min(1, 1 - st.left / st.duration));
          fill.style.transform = `scaleX(${pct.toFixed(3)})`;
        }
        const txt = `${Math.ceil(st.left)}s`;
        if (label.lastElementChild && label.lastElementChild.textContent !== txt) {
          label.lastElementChild.textContent = txt;
        }
      }
    }
  }

  private syncHud(): void {
    const timeText = formatTime(this.world.remaining);
    if (this.timerEl.textContent !== timeText) this.timerEl.textContent = timeText;
    this.timeStatEl.classList.toggle("red", Math.ceil(this.world.remaining) <= 20);
    if (this.scoreEl.textContent !== String(this.world.score)) {
      this.scoreEl.textContent = String(this.world.score);
    }

    for (let j = 0; j < 3; j++) {
      const bar = this.rankEl.children[j];
      if (bar) {
        bar.classList.toggle("earned", this.world.score >= (this.level.goals[j] ?? Infinity));
      }
    }

    const activePlayer =
      this.world.players.find((p) => p.id === this.world.activePlayerId) ?? this.world.players[0];
    let statusText = "";
    let statusClass = "";
    if (this.world.mode === "running") {
      if (this.world.powerOverload) {
        statusText = "⚡ 电网过载 · 仪器降速 50% · 快按中控复位台";
        statusClass = "overload";
      } else if (this.world.overclockUntil > this.world.elapsed) {
        const left = Math.ceil(this.world.overclockUntil - this.world.elapsed);
        statusText = `⚡ 全舱超频 1.5x · ${left}s`;
        statusClass = "overclock";
      } else if (this.world.robotTransfer) {
        statusText = "🤖 中央机械臂正在协同传料...";
        statusClass = "overclock";
      } else if (
        activePlayer &&
        this.level.hotQuenchBonus &&
        activePlayer.hand === this.level.hotQuenchBonus.hotItem &&
        activePlayer.handFreshUntil > this.world.elapsed
      ) {
        const left = Math.ceil(activePlayer.handFreshUntil - this.world.elapsed);
        statusText = `🔥 陶瓷红温 ${left}s · 急冷入杜瓦 +${this.level.hotQuenchBonus.bonusScore}`;
        statusClass = "hot";
      } else if (activePlayer && activePlayer.hasteUntil > this.world.elapsed) {
        const left = Math.ceil(activePlayer.hasteUntil - this.world.elapsed);
        statusText = `💨 无菌风淋加速 · ${left}s`;
        statusClass = "haste";
      } else if (
        activePlayer &&
        this.level.freshnessBonus &&
        activePlayer.handFreshUntil > this.world.elapsed &&
        this.level.freshnessBonus.items.includes(activePlayer.hand)
      ) {
        const left = Math.ceil(activePlayer.handFreshUntil - this.world.elapsed);
        statusText = `🧬 活体保鲜 ${left}s · 交付 +${this.level.freshnessBonus.bonusScore}`;
        statusClass = "haste";
      } else if (activePlayer?.onIce) {
        statusText = "❄ 液氮冰面漂移区";
        statusClass = "ice";
      }
    }
    this.bayStatusEl.hidden = !statusText;
    if (statusText) {
      if (this.bayStatusEl.textContent !== statusText) this.bayStatusEl.textContent = statusText;
      this.bayStatusEl.className = statusClass;
    }

    this.comboEl.hidden = this.world.streak < 2;
    if (this.world.streak >= 2) {
      const txt = `${this.world.streak} 连单`;
      if (this.comboEl.textContent !== txt) this.comboEl.textContent = txt;
    }

    const showMsg = this.world.message.until > this.world.elapsed;
    const tipKey = showMsg
      ? `msg:${this.world.message.text}`
      : `guide:${this.world.guidance.iconKey}:${this.world.guidance.text}`;
    if (this.tipEl.dataset.info !== tipKey) {
      this.tipEl.dataset.info = tipKey;
      this.tipEl.innerHTML = showMsg
        ? this.world.message.text
        : `${this.world.guidance.iconKey ? itemImg(this.world.guidance.iconKey) : ""}${
            this.world.guidance.text
          }`;
    }
    this.tipEl.className = showMsg ? this.world.message.tone : "";
  }

  private showPanel(type: "help" | "pause" | "end" | "progress"): void {
    if (type === "pause" && this.world.mode !== "running") return;
    this.modal = type;
    this.input.setEnabled(false);
    this.pointerHoldId = null;
    this.pointerHoldPlayerId = null;
    for (const p of this.world.players) p.holdingHeatStation = null;

    this.panelEl.classList.toggle("manual", type === "help" || type === "progress");
    this.shadeEl.hidden = false;

    const goalText = this.level.goals.map((g, i) => `${"一二三"[i]}星 ${g} 分`).join(" · ");
    const closeBtn = `<button class="round close" aria-label="关闭" id="close">${svgIcon("close")}</button>`;
    let html = "";

    if (type === "progress") {
      const totalHazardCount = Object.values(DISCIPLINES).reduce(
        (sum, d) => sum + d.hazards.length,
        0,
      );
      const cards = LEVELS.map((lvl) => {
        const p = this.save.levels[lvl.id];
        const stars = p?.stars ?? 0;
        const starIcons = [0, 1, 2]
          .map((i) => svgIcon("star").replace("<svg ", `<svg class="${i < stars ? "on" : ""}" `))
          .join("");
        return (
          `<button class="sf-progress-card" data-jump-bay="${lvl.id}">` +
          `<div class="sf-bay-head"><em>BAY ${lvl.code}</em><span class="sf-bay-stars">${starIcons}</span></div>` +
          `<strong>${lvl.title}</strong>` +
          `<small>最高 ${p?.bestScore ?? 0} PTS · 游玩 ${p?.plays ?? 0} 次 · 连单 ${p?.bestStreak ?? 0}</small>` +
          `</button>`
        );
      }).join("");

      html =
        `${closeBtn}<div class="sf-verdict-eyebrow">CAMPAIGN ARCHIVE · 4 BAYS</div>` +
        `<h2>实验舱总览与存档</h2>` +
        `<p>累计获得 <b>${totalStars(this.save)} / ${LEVELS.length * 3}</b> 星 · 已记录实验事故 <b>${this.save.discoveredAccidents.length} / ${totalHazardCount}</b> 项。点击任意实验舱可立即切换。</p>` +
        `<div class="sf-progress-grid">${cards}</div>` +
        `<div class="sf-save-io">` +
        `<strong>存档迁移（导出 / 导入 Base64 存档码）</strong>` +
        `<textarea id="save-code-box" placeholder="点击「导出存档码」生成，或粘贴已有存档码后点击「导入存档」"></textarea>` +
        `<div class="sf-save-io-row">` +
        `<button class="secondary" id="export-save">导出存档码</button>` +
        `<button class="secondary" id="import-save">导入存档</button>` +
        `<span class="sf-save-status" id="save-io-status"></span>` +
        `</div></div>` +
        `<div class="panel-actions"><button class="primary" id="return">${svgIcon("check")}关闭</button></div>`;
    } else if (type === "help") {
      const discovered = new Set([
        ...this.save.discoveredAccidents,
        ...this.world.discoveredAccidents,
      ]);
      const safetyList = this.discipline.hazards
        .map((h) => {
          const seen = discovered.has(h.id);
          return `<span class="sf-hazard-pill${seen ? " seen" : ""}" title="${h.scienceNote}">${h.name}</span>`;
        })
        .join("");

      const safetyDesc =
        this.discipline.safetySummary ??
        "严格遵循配方顺序投入试剂并控制工位温压。起火时取 CO₂ 灭火器扑灭；地面残液请空手靠近按空格用吸附棉擦净。";

      html =
        `${closeBtn}<div class="sf-verdict-eyebrow">LAB MANUAL · BAY ${this.level.code}</div>` +
        `<h2>${this.level.title}操作手册</h2>` +
        `<p>在 2 分钟内按订单合成样品并送至机械臂交付台。支持点击工位自动前往、按 <kbd>F</kbd> 或右键隔台抛投、<kbd>Shift</kbd> 冲刺、按 <kbd>V</kbd> 切换第三人称/自由 3D 视角。</p>` +
        `<div class="sf-manual-list">` +
        this.level.products
          .map((p) => {
            const r = this.discipline.recipes[p];
            const name = this.discipline.items[p]?.name ?? p;
            return `<div class="entry" style="--tint:${r?.color ?? "#199a84"}">${itemImg(p)}<div><h3>${name}</h3><p>${
              r?.how ?? ""
            }</p><small>${r?.why ?? ""}</small></div><b>+${r?.value ?? 60}</b></div>`;
          })
          .join("") +
        `</div>` +
        `<div class="sf-safety-box"><strong>实验室安全规范与应急处理（悬停查看原理）</strong><p>${safetyDesc}</p><div class="sf-hazard-pills">${safetyList}</div></div>` +
        `<p class="sf-goal-line">${goalText}</p>` +
        `<div class="panel-actions"><button class="primary" id="return">${svgIcon("check")}知道了</button></div>`;
    } else if (type === "pause") {
      html =
        `${closeBtn}<div class="sf-verdict-eyebrow">SESSION PAUSED · BAY ${this.level.code}</div>` +
        `<h2>实验暂停</h2>` +
        `<p>${this.level.title} · 当前得分 <b>${this.world.score}</b> PTS · 剩余 ${formatTime(this.world.remaining)}</p>` +
        `<p class="sf-goal-line">${goalText}</p>` +
        `<div class="panel-actions">` +
        `<button class="primary" id="return">${svgIcon("play")}继续实验</button>` +
        `<button class="secondary" id="replay">${svgIcon("redo")}重新开始</button>` +
        `<button class="secondary" id="to-showcase">返回 3D 展厅</button>` +
        `</div>`;
    } else {
      const stars = computeStars(this.world.score, this.level.goals);
      const best = Math.max(this.save.levels[this.level.id]?.bestScore ?? 0, this.world.score);
      const badgeTitle =
        this.world.throwsLanded >= 4
          ? "精准烧杯投手"
          : this.world.hazardsTriggered >= 3
            ? "高危爆燃专家"
            : stars === 3 && this.world.hazardsTriggered === 0
              ? "零事故合成大师"
              : this.world.bestStreak >= 5
                ? "连单节奏大师"
                : this.world.boosts >= 5
                  ? "精密仪控专家"
                  : "机械臂最佳拍档";

      const verdictStars = `<div class="sf-verdict-stars">${this.level.goals
        .map((g) => `<span class="${this.world.score >= g ? "on" : ""}">${svgIcon("star")}</span>`)
        .join("")}</div>`;

      const currentIdx = LEVELS.findIndex((l) => l.id === this.level.id);
      const nextLevel = LEVELS[(currentIdx + 1) % LEVELS.length];
      const nextBtn =
        nextLevel && nextLevel.id !== this.level.id
          ? `<button class="secondary" id="next-bay">进入 ${nextLevel.code} ${nextLevel.title}</button>`
          : "";

      html =
        `<div class="sf-verdict-eyebrow">SESSION REPORT · BAY ${this.level.code}</div>` +
        `<div class="sf-verdict-badge">${badgeTitle}</div>` +
        `<h2>${["再试一次", "任务达成", "出色的研究员", "三星实验大师"][stars]}</h2>` +
        verdictStars +
        `<div id="scoreEnd">${this.world.score}<span>PTS</span></div>` +
        `<p>本关最高 ${best} 分　·　${
          stars === 3
            ? "已集齐全部星级"
            : `距下一星还差 ${(this.level.goals[stars] ?? 0) - this.world.score} 分`
        }</p>` +
        `<div class="resultrow"><div>完成订单<b>${this.world.completed}</b></div><div>精准抛物<b>${this.world.throwsLanded}</b></div><div>事故 / 扑救<b>${this.world.hazardsTriggered} / ${this.world.hazardsCleared}</b></div></div>` +
        `<p class="summary">手动加速 ${this.world.boosts} 次　·　最长连单 ${this.world.bestStreak}　·　终盘收官 ${this.world.finale.delivered.length}/${this.world.finale.products.length}</p>` +
        `<div class="panel-actions">` +
        `<button class="primary" id="replay">${svgIcon("redo")}再来一局</button>` +
        `${nextBtn}` +
        `<button class="secondary" id="to-showcase">返回 3D 展厅</button>` +
        `</div>` +
        `<div class="sf-verdict-credit">3D Instruments by LabReplica · ScienceOL</div>`;
    }

    this.panelEl.innerHTML = html;
    this.panelEl
      .querySelector<HTMLButtonElement>("#return")
      ?.addEventListener("click", () => this.closePanel());
    this.panelEl
      .querySelector<HTMLButtonElement>("#close")
      ?.addEventListener("click", () => this.closePanel());
    this.panelEl.querySelector<HTMLButtonElement>("#replay")?.addEventListener("click", () => {
      this.resetRound();
      this.beginPlaying();
    });
    this.panelEl.querySelector<HTMLButtonElement>("#to-showcase")?.addEventListener("click", () => {
      this.resetRound();
    });
    this.panelEl.querySelector<HTMLButtonElement>("#next-bay")?.addEventListener("click", () => {
      const currentIdx = LEVELS.findIndex((l) => l.id === this.level.id);
      const nextLevel = LEVELS[(currentIdx + 1) % LEVELS.length];
      if (nextLevel) {
        this.sound.play("pop");
        this.hooks.onSelectLevel(nextLevel.id, false);
      }
    });
    for (const card of Array.from(
      this.panelEl.querySelectorAll<HTMLButtonElement>("[data-jump-bay]"),
    )) {
      card.addEventListener("click", () => {
        const bayId = card.dataset.jumpBay;
        if (!bayId) return;
        this.sound.play("pop");
        if (bayId === this.level.id) {
          this.closePanel();
        } else {
          this.hooks.onSelectLevel(bayId, false);
        }
      });
    }
    const saveBox = this.panelEl.querySelector<HTMLTextAreaElement>("#save-code-box");
    const saveStatus = this.panelEl.querySelector<HTMLElement>("#save-io-status");
    this.panelEl.querySelector<HTMLButtonElement>("#export-save")?.addEventListener("click", () => {
      if (!saveBox) return;
      const code = exportSaveCode(this.save);
      saveBox.value = code;
      saveBox.select();
      void navigator.clipboard?.writeText(code).catch(() => {});
      if (saveStatus) saveStatus.textContent = "已生成存档码（已尝试复制到剪贴板）";
    });
    this.panelEl.querySelector<HTMLButtonElement>("#import-save")?.addEventListener("click", () => {
      if (!saveBox) return;
      const parsed = importSaveCode(saveBox.value);
      if (!parsed) {
        if (saveStatus) saveStatus.textContent = "存档码格式无效，请检查后重试";
        return;
      }
      this.save = parsed;
      this.hooks.onSaveUpdated(parsed);
      this.syncShowcaseUi?.();
      if (saveStatus) saveStatus.textContent = "存档已导入！";
      this.sound.play("ok");
    });
  }

  private closePanel(): void {
    this.modal = "";
    this.shadeEl.hidden = true;
    this.panelEl.replaceChildren();
    this.input.setEnabled(true);
  }
}
