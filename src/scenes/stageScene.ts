import type { SoundEngine } from "../audio/soundEngine.ts";
import { ITEM_IMAGES } from "../content/assets.ts";
import {
  assistStation,
  beginHoldSkill,
  canAssistStation,
  commandGoToStation,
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
import { boundedPosition, floorToStage, stageToFloor } from "../engine/navigation.ts";
import type {
  DisciplineDefinition,
  LevelDefinition,
  LevelStationSpec,
  SimEvent,
  SkillConfig,
  StationState,
  WorldState,
} from "../engine/types.ts";
import type { InputManager } from "../input/inputManager.ts";
import type { AssetCache } from "../render/preloader.ts";
import { StageRenderer } from "../render/stageRenderer.ts";
import { recordLevelResult, type SaveDataV1 } from "../storage/save.ts";
import { formatTime, itemImg, svgIcon } from "../ui/markup.ts";

interface SpotDom {
  spec: LevelStationSpec;
  el: HTMLButtonElement;
  label: HTMLElement;
  baseHtml: string;
  lastFlag: string;
}

export interface StageSceneHooks {
  onExitToOverworld: () => void;
  onSaveUpdated: (next: SaveDataV1) => void;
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
  private save: SaveDataV1;

  private world: WorldState;
  private modal: "" | "help" | "pause" | "end" = "";
  private spots = new Map<string, SpotDom>();
  private orderEls = new Map<number, { el: HTMLButtonElement; bar: HTMLElement }>();
  private pointerHoldId: number | null = null;

  private readonly floorEl: HTMLElement;
  private readonly interactionsEl: HTMLElement;
  private readonly ticketsEl: HTMLElement;
  private readonly timerEl: HTMLElement;
  private readonly timeStatEl: HTMLElement;
  private readonly scoreEl: HTMLElement;
  private readonly rankEl: HTMLElement;
  private readonly pauseBtn: HTMLButtonElement;
  private readonly soundBtn: HTMLButtonElement;
  private readonly backBtn: HTMLButtonElement;
  private readonly startBtn: HTMLButtonElement;
  private readonly helpBtn: HTMLButtonElement;
  private readonly tipEl: HTMLElement;
  private readonly clickHintEl: HTMLElement;
  private readonly keysEl: HTMLElement;
  private readonly comboEl: HTMLElement;
  private readonly challengeEl: HTMLElement;
  private readonly shadeEl: HTMLElement;
  private readonly panelEl: HTMLElement;
  private readonly stageBadgeEl: HTMLElement;

  constructor(
    root: HTMLElement,
    level: LevelDefinition,
    discipline: DisciplineDefinition,
    save: SaveDataV1,
    cache: AssetCache,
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
    this.renderer = new StageRenderer(root, cache);

    this.floorEl = root.querySelector("#floor")!;
    this.interactionsEl = root.querySelector("#interactions")!;
    this.ticketsEl = root.querySelector("#tickets")!;
    this.timerEl = root.querySelector("#timer")!;
    this.timeStatEl = root.querySelector("#time")!;
    this.scoreEl = root.querySelector("#score")!;
    this.rankEl = root.querySelector("#rank")!;
    this.pauseBtn = root.querySelector("#pause")!;
    this.soundBtn = root.querySelector("#sound")!;
    this.backBtn = root.querySelector("#back-campus")!;
    this.startBtn = root.querySelector("#start")!;
    this.helpBtn = root.querySelector("#help")!;
    this.tipEl = root.querySelector("#tip")!;
    this.clickHintEl = root.querySelector("#clickhint")!;
    this.keysEl = root.querySelector("#keys")!;
    this.comboEl = root.querySelector("#combo")!;
    this.challengeEl = root.querySelector("#challenge")!;
    this.shadeEl = root.querySelector("#shade")!;
    this.panelEl = root.querySelector("#panel")!;
    this.stageBadgeEl = root.querySelector("#stage")!;

    this.world = createWorld(level, discipline, {
      controlMode: save.controlMode,
      characters: save.characters,
    });

    this.mountStaticUi();
    this.buildStationButtons();
    this.resetRound();
    this.bindInput();
  }

  private mountStaticUi(): void {
    this.root.querySelector<HTMLElement>("#logo")!.dataset.discipline =
      this.discipline.id.toUpperCase();
    this.stageBadgeEl.innerHTML = `<strong>${this.level.code}</strong>${this.level.title}`;
    this.startBtn.innerHTML = `${svgIcon("play")}开始实验`;
    this.helpBtn.innerHTML = `${svgIcon("book")}实验手册`;
    this.backBtn.innerHTML = `${svgIcon("map")}返回群岛`;
    this.clickHintEl.innerHTML = `${svgIcon("mouse")}点击工位自动前往`;
    this.pauseBtn.innerHTML = svgIcon("pause");
    this.updateSoundButton();
    this.updateKeyHints();

    this.startBtn.onclick = () => this.beginPlaying();
    this.pauseBtn.onclick = () => this.showPanel("pause");
    this.helpBtn.onclick = () => this.showPanel("help");
    this.backBtn.onclick = () => this.hooks.onExitToOverworld();
    this.soundBtn.onclick = () => {
      const muted = this.sound.toggleMuted();
      this.save = { ...this.save, muted };
      this.hooks.onSaveUpdated(this.save);
      this.updateSoundButton();
    };
    this.shadeEl.onclick = (e) => {
      if (e.target === this.shadeEl && this.modal !== "end") {
        this.closePanel();
      }
    };
    this.floorEl.onclick = (e) => {
      if (this.modal || this.world.mode !== "running") return;
      if ((e.target as HTMLElement).closest("button")) return;
      const rect = this.floorEl.getBoundingClientRect();
      const stageX = ((e.clientX - rect.left) / rect.width) * 1600;
      const stageY = ((e.clientY - rect.top) / rect.height) * 1000;
      const rawFloor = stageToFloor(stageX, stageY);
      const floorPos = boundedPosition(
        rawFloor.x,
        rawFloor.y,
        this.level.bounds,
        this.level.obstacles,
      );
      commandWalkToFloor(this.world, this.level, this.world.activePlayerId, floorPos);
    };
  }

  private updateKeyHints(): void {
    if (this.save.controlMode === "coop-local") {
      this.keysEl.innerHTML = "<kbd>P1</kbd>WASD+空格+LShift · <kbd>P2</kbd>方向键+回车+RShift";
    } else if (this.save.controlMode === "solo-dual") {
      this.keysEl.innerHTML =
        "<kbd>WASD</kbd>移动<kbd>空格</kbd>互动<kbd>Shift</kbd>冲刺<kbd>Tab</kbd>切换研究员";
    } else {
      this.keysEl.innerHTML = "<kbd>WASD</kbd>移动<kbd>空格</kbd>互动<kbd>Shift</kbd>冲刺";
    }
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
      const [x, y, w, h] = spec.hitbox;
      const el = document.createElement("button");
      el.id = `spot-${spec.id}`;
      el.dataset.stationId = spec.id;
      el.className = `spot${spec.sign ? " tools" : ""}`;
      el.style.cssText = `left:${x - w / 2}px;top:${y}px;width:${w}px;height:${h}px;--dot:${spec.tint ?? "transparent"}`;
      const baseHtml = `${spec.sign ? svgIcon(spec.sign) : ""}${spec.label}`;
      el.innerHTML = `<span class="pin">${svgIcon("pin")}</span><span class="label">${baseHtml}</span>`;
      el.title = spec.label;

      let caughtPointer: number | null = null;
      if (spec.kind === "processor") {
        el.addEventListener("pointerdown", (e) => {
          if (!e.isPrimary || e.button !== 0 || this.modal) return;
          caughtPointer = null;
          const player = this.world.players.find((p) => p.id === this.world.activePlayerId);
          if (!player || !canAssistStation(this.world, player, spec.id)) return;
          const skill = spec.stationType
            ? this.discipline.stationSkills[spec.stationType]
            : undefined;
          const events: SimEvent[] = [];
          if (skill?.kind === "hold") {
            if (!beginHoldSkill(this.world, this.discipline, player, spec.id, events)) return;
            this.pointerHoldId = e.pointerId;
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
          this.pointerHoldId = null;
          const player = this.world.players.find((p) => p.id === this.world.activePlayerId);
          if (!player) return;
          const events: SimEvent[] = [];
          releaseHoldSkill(this.world, this.level, this.discipline, player, events);
          this.handleEvents(events);
        });
        el.addEventListener("pointercancel", (e) => {
          if (this.pointerHoldId === e.pointerId) {
            this.pointerHoldId = null;
            const player = this.world.players.find((p) => p.id === this.world.activePlayerId);
            if (player) player.holdingHeatStation = null;
          }
          caughtPointer = null;
        });
      }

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
        label: el.lastElementChild as HTMLElement,
        baseHtml,
        lastFlag: "",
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
      onSwitchPlayer: () => {
        if (this.modal || this.world.mode !== "running") return;
        const events: SimEvent[] = [];
        switchActivePlayer(this.world, events);
        this.input.setActivePlayer(this.world.activePlayerId);
        this.handleEvents(events);
      },
      onAnyStartKey: () => {
        if (!this.modal && this.world.mode === "ready") {
          this.beginPlaying();
          return true;
        }
        return false;
      },
    });
    this.input.setEnabled(!this.modal);
  }

  dispose() {
    this.renderer.dispose();
  }

  private resetRound(): void {
    this.closePanel();
    this.root.classList.remove("playing", "sunset");
    this.world = createWorld(this.level, this.discipline, {
      controlMode: this.save.controlMode,
      characters: this.save.characters,
    });
    this.input.setActivePlayer(this.world.activePlayerId);
    this.renderer.configureLevel(this.level, this.world);
    this.sound.resetMusic();

    this.orderEls.clear();
    this.ticketsEl.replaceChildren();
    this.challengeEl.hidden = true;
    this.tipEl.hidden = true;
    this.clickHintEl.hidden = false;
    this.startBtn.hidden = false;
    this.pauseBtn.disabled = true;
    this.pauseBtn.style.opacity = "0.65";
    this.syncOrders();
    this.syncHud();
    this.syncStations();
    this.renderer.render(this.world, this.level, this.discipline, 0);
  }

  private beginPlaying(): void {
    if (this.world.mode !== "ready") return;
    const events: SimEvent[] = [];
    startWorld(this.world, events);
    this.sound.resetMusic();
    this.handleEvents(events);
    this.syncStartVisibility();
  }

  private syncStartVisibility(): void {
    if (this.world.mode === "running") {
      this.root.classList.add("playing");
      this.startBtn.hidden = true;
      this.tipEl.hidden = false;
      this.clickHintEl.hidden = true;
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

  update(dt: number, elapsedFrame: number): void {
    if (this.modal) return;

    if (this.world.mode === "running") {
      const inputs = this.input.sample();
      // Step simulation in fixed 1/60s increments; consume one-shot presses on first substep only
      let firstSubstep = true;
      for (let left = elapsedFrame; left > 0 && !this.modal; left -= 1 / 60) {
        const stepDt = Math.min(1 / 60, left);
        const frameInputs = firstSubstep
          ? inputs
          : {
              p1: {
                ...inputs.p1,
                interactPressed: false,
                interactReleased: false,
                dashPressed: false,
              },
              p2: {
                ...inputs.p2,
                interactPressed: false,
                interactReleased: false,
                dashPressed: false,
              },
            };
        firstSubstep = false;
        const events = stepWorld(this.world, this.level, this.discipline, frameInputs, stepDt);
        this.handleEvents(events);
      }

      if (!this.modal) {
        this.syncOrders();
        this.syncStations();
        this.syncHud();
        const anyFire = Object.values(this.world.stations).some((s) => s.onFire);
        this.sound.tickMusic(this.world.remaining, anyFire);
      }
    }

    this.renderer.render(this.world, this.level, this.discipline, dt);
  }

  private handleEvents(events: readonly SimEvent[]): void {
    this.renderer.consumeEvents(events, this.world, this.level);
    for (const ev of events) {
      if (ev.type === "sound") {
        this.sound.play(ev.sfx);
      } else if (ev.type === "finaleStart") {
        this.root.classList.add("sunset");
        this.challengeEl.hidden = false;
        this.drawChallenge();
      } else if (ev.type === "roundEnd") {
        const result = {
          levelId: this.level.id,
          score: ev.score,
          stars: ev.stars,
          bestStreak: this.world.bestStreak,
          accidents: [...this.world.discoveredAccidents],
        };
        this.save = recordLevelResult(
          this.save,
          result.levelId,
          result.score,
          result.stars,
          result.bestStreak,
          result.accidents,
        );
        this.hooks.onLevelComplete(result);
        this.syncHud();
        this.showPanel("end");
      }
    }
    if (this.world.finale.active) {
      this.drawChallenge();
    }
  }

  private drawChallenge(): void {
    const n = this.world.finale.delivered.length;
    const total = this.world.finale.products.length;
    this.challengeEl.classList.toggle("won", n === total);
    this.challengeEl.innerHTML =
      `<div><strong>${n === total ? "全套完成！" : `下课挑战　${n}/${total}`}</strong><small>${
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
        el.style.setProperty("--tint", recipe?.color ?? "#fff");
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
      entry.bar.style.transform = `scaleX(${ratio})`;
      entry.bar.style.background = ratio < 0.22 ? "#ff5744" : ratio < 0.48 ? "#ffb425" : "";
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
    const activePlayer =
      this.world.players.find((p) => p.id === this.world.activePlayerId) ?? this.world.players[0];

    const load = this.world.breakerId
      ? Object.values(this.world.stations).filter((st) => st.left > 0 && !st.queued).length
      : 0;
    this.root.classList.toggle("power-cut", this.world.powerTripped);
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
      let status = "";
      if (st.kind === "breaker")
        status = this.world.powerTripped ? "跳闸 · 点击合闸" : `总电闸 · ${load}/2`;
      else if (st.left > 0 && this.world.powerTripped) status = "断电";
      else if (st.queued) status = "排队中";
      else if (st.pickupSeconds !== undefined) status = `取件 · 剩 ${Math.ceil(st.pickupSeconds)}s`;
      else if (st.freshness !== undefined) status = `冷藏 · 余 ${Math.ceil(st.freshness)}s`;
      if (status) {
        if (spot.lastFlag !== status) {
          label.textContent = status;
          spot.lastFlag = status;
        }
        label.classList.remove("green");
        el.classList.toggle("burn-warning", !!st.pickupSeconds && st.pickupSeconds <= 3);
        continue;
      }

      if (activePlayer) {
        const playerStage = floorToStage(activePlayer);
        const nearX = Math.abs(playerStage.x - spec.hitbox[0]);
        const [x, y, , height] = spec.hitbox;
        const overlaps =
          this.root.classList.contains("lab-3d") &&
          this.world.players.some((p) => {
            const feet = floorToStage(p);
            return (
              Math.abs(feet.x - x) < 105 && feet.y > y + height - 43 && feet.y < y + height + 178
            );
          });
        el.classList.toggle(
          "away",
          this.world.mode === "running" &&
            (overlaps ||
              (spec.hitbox[1] < 120 && nearX < 130 && activePlayer.y < -1.1) ||
              (spec.centralDockRangeX !== undefined && nearX < 146 && activePlayer.y > 1)),
        );
      }

      const safetySeconds =
        st.ready && this.level.burnoutSeconds && this.discipline.recipes[st.out]?.volatile
          ? Math.ceil(this.level.burnoutSeconds - st.burnTimer)
          : 0;
      el.classList.toggle("burn-warning", safetySeconds > 0 && safetySeconds <= 5);
      const flag = st.onFire
        ? "fire"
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
        } else if (showSkill && skill) {
          label.innerHTML = `${this.skillMarkup(skill)}<small></small>`;
          label.dataset.step = "";
        } else if (st.left > 0) {
          label.innerHTML = '<span class="meter"><i></i></span><span></span>';
        } else if (st.ready) {
          label.innerHTML = `${itemImg(st.out, "mini")}${safetySeconds ? `干烧前 ${safetySeconds}s · 取走` : "完成 · 取走"}`;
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
        if (fill) fill.style.width = `${(1 - st.left / st.duration) * 100}%`;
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
      if (bar)
        bar.classList.toggle("earned", this.world.score >= (this.level.goals[j] ?? Infinity));
    }

    const activePlayer =
      this.world.players.find((p) => p.id === this.world.activePlayerId) ?? this.world.players[0];
    this.keysEl.classList.toggle("burst", (activePlayer?.dashCd ?? 0) > 0);
    this.comboEl.hidden = this.world.streak < 2;
    if (this.world.streak >= 2) {
      const txt = `${this.world.streak} 连单！`;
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

  private showPanel(type: "help" | "pause" | "end"): void {
    if (type === "pause" && this.world.mode !== "running") return;
    this.modal = type;
    this.input.setEnabled(false);
    this.pointerHoldId = null;
    for (const p of this.world.players) p.holdingHeatStation = null;

    this.panelEl.classList.toggle("manual", type === "help");
    this.shadeEl.hidden = false;

    const goalText = this.level.goals.map((g, i) => `${"一二三"[i]}星 ${g} 分`).join(" · ");
    const closeBtn = `<button class="round close" aria-label="关闭" id="close">${svgIcon("close")}</button>`;
    let html = "";

    if (type === "help") {
      html =
        `${closeBtn}<h2>${this.level.code} 实验手册</h2>` +
        `<p>${Math.round(this.level.duration / 60)} 分钟内按订单制作样品送到提交传送带。点击工位自动互动，点击订单优先追踪。</p>` +
        this.level.products
          .map((p) => {
            const r = this.discipline.recipes[p];
            const name = this.discipline.items[p]?.name ?? p;
            return `<div class="entry" style="background:${r?.color ?? "#fff"}">${itemImg(p)}<div><h3>${name}</h3><p>${
              r?.how ?? ""
            }</p><small>${r?.why ?? ""}</small></div><b>+${r?.value ?? 60}</b></div>`;
          })
          .join("") +
        `<p class="lesson">${
          this.level.lab?.layout === "workshop"
            ? this.level.subtitle
            : this.level.hazardsEnabled
              ? "⚠️ 本关启用实验室危害：放错试剂会引发爆沸起火，控温过头或结晶干烧也会着火！请第一时间拿起红色灭火器扑救。"
              : "投料后可离开备料，也可留在机器旁按空格或鼠标加速。过滤架看准绿区点一下，混合器连点三下，蒸发台按住进绿区松开。"
        }</p><p>${goalText}</p><button class="primary" id="return">${svgIcon("check")}明白了</button>`;
    } else if (type === "pause") {
      html =
        `${closeBtn}<h2>实验暂停</h2><h3>${this.level.code} ${this.level.title}　${this.world.score} 分</h3>` +
        `<p>${goalText}</p>` +
        `<div class="panel-actions">` +
        `<button class="primary" id="return">${svgIcon("play")}继续实验</button>` +
        `<button class="secondary" id="replay">${svgIcon("redo")}重新开始</button>` +
        `<button class="secondary" id="to-campus">${svgIcon("map")}返回群岛</button>` +
        `</div>`;
    } else {
      const stars = computeStars(this.world.score, this.level.goals);
      const best = Math.max(this.save.levels[this.level.id]?.bestScore ?? 0, this.world.score);
      html =
        `<h2>${["再试一次！", "任务达成！", "出色的研究员！", "三星实验大师！"][stars]}</h2>` +
        `<div class="stars">${this.level.goals.map((g) => itemImg(this.world.score >= g ? "star" : "gray")).join("")}</div>` +
        `<div id="scoreEnd">${this.world.score} 分</div>` +
        `<p>本关最高 ${best} 分　·　${
          stars === 3
            ? "已集齐全部星星"
            : `距离下一颗星还差 ${(this.level.goals[stars] ?? 0) - this.world.score} 分`
        }</p>` +
        `<div class="resultrow"><div>完成订单<b>${this.world.completed}</b></div><div>最长连单<b>${this.world.bestStreak}</b></div><div>触发事故<b>${this.world.hazardsTriggered}</b></div></div>` +
        `<p class="summary">手动加速 ${this.world.boosts} 次　·　下课挑战 ${this.world.finale.delivered.length}/${this.world.finale.products.length}</p>` +
        `<div class="panel-actions">` +
        `<button class="primary" id="replay">${svgIcon("redo")}再来一局</button>` +
        `<button class="secondary" id="to-campus">${svgIcon("map")}返回群岛</button>` +
        `</div>`;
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
    this.panelEl.querySelector<HTMLButtonElement>("#to-campus")?.addEventListener("click", () => {
      this.closePanel();
      this.hooks.onExitToOverworld();
    });
  }

  private closePanel(): void {
    this.modal = "";
    this.shadeEl.hidden = true;
    this.panelEl.replaceChildren();
    this.input.setEnabled(true);
  }
}
