import type { SoundEngine } from "../audio/soundEngine.ts";
import { CAMPUS_IMAGES, CHARACTER_SPRITES } from "../content/assets.ts";
import { CHARACTERS } from "../content/characters/index.ts";
import { DISCIPLINES } from "../content/disciplines/index.ts";
import { getLevel, LEVELS } from "../content/levels/index.ts";
import { ENERGY_RINGS, OVERWORLD_NODES } from "../content/overworld.ts";
import {
  navigateTo,
  takeOff,
  createFlight,
  crossesRing,
  holdFlight,
  nearbyIsland,
  stepFlight,
  type FlightState,
} from "../engine/flight.ts";
import type { ControlMode, OverworldNode } from "../engine/types.ts";
import type { InputManager } from "../input/inputManager.ts";
import { RUNWAY, runwayNumber } from "../engine/runway.ts";
import { FlightChart } from "../render/flightChart.ts";
import type { FlightRenderer } from "../render/flightRenderer.ts";
import {
  exportSaveCode,
  importSaveCode,
  isUnlockAllEnabled,
  totalStars,
  type SaveDataV1,
} from "../storage/save.ts";
import { itemImg, svgIcon, formatTime } from "../ui/markup.ts";

export interface OverworldHooks {
  onEnterLevel: (levelId: string) => void;
  onSaveUpdated: (save: SaveDataV1) => void;
}

const MODE_LABELS: Record<ControlMode, string> = {
  solo: "单人模式",
  "solo-dual": "单人双控",
  "coop-local": "本地双人",
};
const MODE_ORDER: ControlMode[] = ["solo", "solo-dual", "coop-local"];

export class OverworldScene {
  private readonly ship: FlightState;
  private readonly heading: HTMLElement;
  private readonly meters: HTMLElement;
  private readonly routeButtons = new Map<string, HTMLButtonElement>();
  private readonly chart?: FlightChart;
  private readonly rings = new Set<number>();
  private readonly nodeButtons = new Map<string, HTMLButtonElement>();
  private readonly shadeEl: HTMLElement;
  private readonly panelEl: HTMLElement;
  private readonly promptEl: HTMLElement;
  private modal: "" | "wardrobe" | "codex" = "";
  private current?: OverworldNode;
  private entering = false;

  constructor(
    private readonly root: HTMLElement,
    private save: SaveDataV1,
    private readonly sound: SoundEngine,
    private readonly input: InputManager,
    private readonly renderer: FlightRenderer | undefined,
    private readonly hooks: OverworldHooks,
    returnedLevelId?: string,
  ) {
    this.promptEl = root.querySelector("#ow-prompt")!;
    this.shadeEl = root.querySelector("#ow-shade")!;
    this.panelEl = root.querySelector("#ow-panel")!;
    const origin =
      OVERWORLD_NODES.find((n) => n.levelId === (returnedLevelId ?? save.lastLevelId)) ??
      OVERWORLD_NODES[0]!;
    this.ship = createFlight(origin, !!returnedLevelId && !!renderer);
    this.heading = root.querySelector("#ow-compass output")!;
    this.meters = root.querySelector("#ow-meters")!;
    if (renderer)
      this.chart = new FlightChart(
        root.querySelector<HTMLElement>("#ow-chart")!,
        renderer.coast.image.data,
        (node) => this.choose(node),
      );
    this.mount();
  }

  private mount(): void {
    const nodes = this.root.querySelector<HTMLElement>("#ow-nodes")!;
    const routes = this.root.querySelector<HTMLElement>("#ow-routes")!;
    nodes.replaceChildren();
    routes.replaceChildren();
    this.root.classList.toggle("no-webgl", !this.renderer);
    this.root.style.setProperty("--sky", `url("${CAMPUS_IMAGES.sky}")`);
    this.renderer?.resetView();
    for (const [i, node] of OVERWORLD_NODES.entries()) {
      const marker = document.createElement("button");
      marker.className = "ow-node";
      marker.hidden = true;
      marker.onclick = () => this.choose(node);
      nodes.append(marker);
      this.nodeButtons.set(node.id, marker);
      const route = document.createElement("button");
      route.innerHTML = `<span>${String(i + 1).padStart(2, "0")}</span>${node.label}`;
      route.onclick = () => this.choose(node);
      routes.append(route);
      this.routeButtons.set(node.id, route);
    }
    this.root.querySelector<HTMLButtonElement>("#ow-mode")!.onclick = () => {
      const idx = MODE_ORDER.indexOf(this.save.controlMode);
      this.save = { ...this.save, controlMode: MODE_ORDER[(idx + 1) % MODE_ORDER.length]! };
      this.hooks.onSaveUpdated(this.save);
      this.sound.play("pop");
      this.syncHeader();
    };
    this.root.querySelector<HTMLButtonElement>("#ow-sound")!.onclick = () => {
      this.save = { ...this.save, muted: this.sound.toggleMuted() };
      this.hooks.onSaveUpdated(this.save);
      this.syncHeader();
    };
    const wardrobe = this.root.querySelector<HTMLButtonElement>("#ow-wardrobe")!;
    wardrobe.innerHTML = svgIcon("wardrobe") + "换装";
    wardrobe.onclick = () => {
      this.sound.play("pop");
      this.openWardrobeModal();
    };
    const codex = this.root.querySelector<HTMLButtonElement>("#ow-codex")!;
    codex.innerHTML = svgIcon("book") + "图鉴与存档";
    codex.onclick = () => {
      this.sound.play("pop");
      this.openCodexModal();
    };
    this.shadeEl.onclick = (e) => {
      if (e.target === this.shadeEl) this.closeModal();
    };
    this.input.configure("solo", "p1", {
      flight: true,
      onChart: () => this.chart?.toggle(),
      onEscape: () => {
        if (this.modal) this.closeModal();
        else if (this.chart?.expanded) this.chart.toggle();
        else if (this.renderer) {
          if (this.runwayBusy && !this.ship.cruising) this.ship.cruising = true;
          else holdFlight(this.ship);
          this.renderer?.resetView();
          this.showIsland(this.focusNode());
        }
      },
    });
    this.input.setEnabled(true);

    this.syncHeader();
    this.refreshNodeCards();

    this.renderer?.render(this.ship, this.rings, 0, this.nodeButtons);
  }

  private isNodeUnlocked(node: OverworldNode): boolean {
    return (
      node.kind === "level" &&
      (isUnlockAllEnabled() || totalStars(this.save) >= (node.requiredStars ?? 0))
    );
  }

  private refreshNodeCards(): void {
    for (const node of OVERWORLD_NODES) {
      const btn = this.nodeButtons.get(node.id)!;
      const level = node.levelId ? getLevel(node.levelId) : undefined;
      const stars = level ? (this.save.levels[level.id]?.stars ?? 0) : 0;
      const unlocked = this.isNodeUnlocked(node);
      const lock = level ? `${node.requiredStars} 星解锁` : "筹备中";
      btn.classList.toggle("locked", !unlocked);
      btn.setAttribute(
        "aria-label",
        `${level?.code ?? ""} ${node.label} · ${unlocked ? stars + " 星" : lock}`.trim(),
      );
      btn.innerHTML = `<b>${level?.code ?? svgIcon("lock")}</b>${node.label}<small>${unlocked ? "★".repeat(stars) + "☆".repeat(3 - stars) : lock}</small>`;
    }
    this.showIsland(this.renderer ? this.focusNode() : (this.current ?? this.focusNode()));
  }

  private syncHeader(): void {
    this.root.querySelector("#ow-stars")!.innerHTML =
      `★ ${totalStars(this.save)}<small>/ ${LEVELS.length * 3}</small>`;
    const mode = this.root.querySelector<HTMLButtonElement>("#ow-mode")!;
    mode.innerHTML = svgIcon("users") + MODE_LABELS[this.save.controlMode] + svgIcon("switch");
    mode.title = "切换单人、双控或本地双人模式";
    const sound = this.root.querySelector<HTMLButtonElement>("#ow-sound")!;
    sound.innerHTML = svgIcon(this.sound.isMuted() ? "mute" : "sound");
    sound.title = this.sound.isMuted() ? "开启音效" : "关闭音效";
    sound.setAttribute("aria-label", sound.title);
  }

  private enter(node: OverworldNode): void {
    if (
      (this.renderer && (this.ship.phase !== "parked" || this.ship.airfield !== node)) ||
      this.entering ||
      !node.levelId ||
      !this.isNodeUnlocked(node)
    )
      return;
    this.entering = true;
    this.input.setEnabled(false);
    this.sound.play("begin");
    this.hooks.onEnterLevel(node.levelId);
  }

  private get runwayBusy() {
    return this.ship.phase !== "airborne" && this.ship.phase !== "parked";
  }
  private focusNode() {
    return this.ship.target ?? this.ship.airfield ?? nearbyIsland(this.ship, OVERWORLD_NODES);
  }
  private choose(node: OverworldNode): void {
    if (this.modal || this.entering || this.runwayBusy || this.chart?.expanded) return;
    if (!this.renderer) {
      if (this.current === node) this.enter(node);
      else this.showIsland(node);
      return;
    }
    if (this.ship.phase === "parked" && node === this.ship.airfield) {
      if (this.isNodeUnlocked(node)) this.enter(node);
      else this.sound.play("bad");
      return;
    }
    this.renderer.resetView();
    navigateTo(this.ship, node);
    this.showIsland(node);
    this.sound.play("dash");
  }

  private showIsland(node?: OverworldNode): void {
    this.current = node;
    const ship = this.ship;
    const parked = ship.phase === "parked";
    const busy = this.runwayBusy;
    for (const [id, btn] of this.nodeButtons) {
      const selected = id === node?.id;
      btn.classList.toggle("near", selected);
      const route = this.routeButtons.get(id)!;
      route.classList.toggle("selected", selected);
      route.disabled = busy;
    }
    this.root.querySelector<HTMLElement>("#ow-flying")!.hidden = busy || parked;
    this.root.querySelector<HTMLElement>("#ow-help")!.innerHTML = busy
      ? "拖动环视　<kbd>Esc</kbd> 暂停 / 继续"
      : parked
        ? "<kbd>W</kbd> 起飞　拖动环视"
        : "<kbd>Shift</kbd> 加速　拖动环视　<kbd>Esc</kbd> 停留";
    if (!node) {
      this.promptEl.innerHTML =
        "<small>自由飞行</small><h2>群岛巡航</h2><p>在航图或下方任务栏选择科研站</p>";
      return;
    }
    const field = ship.airfield ?? node;
    const runway = runwayNumber(field);
    if (busy || ship.target) {
      const phase = {
        airborne: "飞往进近点",
        align: "对准跑道",
        descent: "下降进近",
        rollout: "着陆滑行",
        departure: "起飞爬升",
        parked: "停稳",
      }[ship.phase];
      const hint = busy ? (ship.cruising ? "自动驾驶中" : "飞行已暂停") : "方向键可接管飞行";
      this.promptEl.innerHTML = `<small>${field.site}　/　跑道 ${runway}</small><h2>${phase}</h2>
      <p>${ship.target?.label ?? "自由飞行"}　·　${hint}</p>
      ${busy ? '<div class="progress"><i></i></div>' : ""}
      ${busy && !ship.cruising ? '<button id="ow-enter">继续飞行 <kbd>空格</kbd></button>' : ""}`;
      this.promptEl.querySelector("button")?.addEventListener("click", () => {
        ship.cruising = true;
        this.showIsland(node);
      });
      return;
    }
    const level = node.levelId ? getLevel(node.levelId) : undefined;
    const best = level ? this.save.levels[level.id]?.bestScore : 0;
    const open = this.isNodeUnlocked(node);
    const available = parked || !this.renderer;
    const status = level
      ? `还差 ${Math.max(0, (node.requiredStars ?? 0) - totalStars(this.save))} 颗星解锁`
      : "科研任务筹备中";
    const action = available ? "开始任务" : open ? "接受任务并降落" : "降落参观";
    const brief = level
      ? `<div class="brief"><span>限时 <b>${formatTime(level.duration)}</b></span><span>一星目标 <b>${level.goals[0]} 分</b></span>${best ? "<span>最高 <b>" + best + " 分</b></span>" : ""}</div>`
      : "";
    this.promptEl.innerHTML = `<small>${parked ? "已降落" : level ? "任务 " + level.code : "科研站预览"}　/　${node.site}　·　${runway} 号跑道</small>
    <h2>${node.label}</h2><p>${node.subtitle}</p>${brief}
    ${open ? "" : '<div class="ow-status">' + svgIcon("lock") + status + "</div>"}
    <div class="actions">
    ${open || !available ? `<button id="ow-enter">${svgIcon("play")}${action}<kbd>空格</kbd></button>` : ""}
    ${parked ? '<button class="again">再次起飞 <kbd>W</kbd></button>' : ""}
    </div>`;
    this.promptEl.querySelector("#ow-enter")?.addEventListener("click", () => this.choose(node));
    this.promptEl.querySelector(".again")?.addEventListener("click", () => {
      this.renderer?.resetView();
      takeOff(ship);
      this.showIsland(node);
    });
  }

  update(dt: number): void {
    if (this.modal || this.entering) return;
    const input = this.input.sample().p1;
    if (this.chart?.expanded) {
      this.chart.draw(this.ship, this.current);
      return;
    }
    const ship = this.ship;
    if (input.interactPressed) {
      if (this.runwayBusy) {
        if (!ship.cruising) {
          ship.cruising = true;
          this.showIsland(this.current);
        }
      } else if (this.current) this.choose(this.current);
      if (this.entering) return;
    }
    if (!this.renderer) return;
    const from = { x: ship.x, y: ship.y, altitude: ship.altitude };
    const phase = ship.phase,
      target = ship.target,
      moving = ship.cruising;
    stepFlight(ship, input, dt, this.input.flightLift());
    if (input.dashPressed && ship.phase === "airborne") this.sound.play("dash");
    if (ship.cruising && ship.phase === "airborne") {
      ENERGY_RINGS.forEach((ring, i) => {
        if (this.rings.has(i) || !crossesRing(from, ship, ring)) return;
        this.rings.add(i);
        this.sound.play(this.rings.size === ENERGY_RINGS.length ? "unlock" : "ding");
      });
    }
    const focus = this.focusNode();
    if (
      phase !== ship.phase ||
      target !== ship.target ||
      focus !== this.current ||
      moving !== ship.cruising
    ) {
      if (ship.phase === "parked") this.sound.play("ok");
      if (ship.phase === "departure" && phase === "parked") this.renderer.resetView();
      this.showIsland(focus);
    }
    this.renderer.render(ship, this.rings, dt, this.nodeButtons);
    this.chart?.draw(ship, focus);
    this.syncInstruments();
  }

  private syncInstruments(): void {
    const ship = this.ship;
    const degrees = ((Math.round((ship.heading * 180) / Math.PI) % 360) + 360) % 360;
    const heading = String(degrees).padStart(3, "0") + "°";
    if (this.heading.textContent !== heading) this.heading.textContent = heading;
    const meters = `航速　${Math.round(ship.speed * 3.6)} km/h　　海拔　${Math.round(ship.altitude)} m`;
    const readout =
      ship.cruising && ship.phase === "airborne" && !ship.target
        ? meters + `　　穿环 ${this.rings.size}/${ENERGY_RINGS.length}`
        : meters;
    if (this.meters.textContent !== readout) this.meters.textContent = readout;
    const bar = this.promptEl.querySelector<HTMLElement>(".progress i");
    if (bar) {
      const progress =
        ship.phase === "departure"
          ? ship.along / RUNWAY.departure
          : 1 - ship.along / RUNWAY.approach;
      bar.style.transform = "scaleX(" + progress + ")";
    }
  }

  private openWardrobeModal(): void {
    this.modal = "wardrobe";
    this.input.setEnabled(false);
    this.shadeEl.hidden = false;

    const render = (): void => {
      this.panelEl.innerHTML =
        `<button class="round close" id="ow-close" aria-label="关闭">${svgIcon("close")}</button>` +
        `<h2>研究员更衣柜</h2>` +
        `<p>选择 P1 与 P2 的实验员形象（在“单人双控”或“本地双人”中将同时登场）</p>` +
        `<div class="char-grid">${CHARACTERS.map((c) => {
          const isP1 = this.save.characters.p1 === c.id;
          const isP2 = this.save.characters.p2 === c.id;
          return (
            `<div class="char-card" style="--accent:${c.accentColor}">` +
            `<div class="char-avatar" style="background-image:url('${CHARACTER_SPRITES.catIdle}');filter:${c.cssFilter}"></div>` +
            `<strong>${c.name}</strong><small>${c.roleTitle}</small><p>${c.bio}</p>` +
            `<div class="char-picks">` +
            `<button class="pick-btn ${isP1 ? "on" : ""}" data-slot="p1" data-char="${c.id}">设为 P1</button>` +
            `<button class="pick-btn ${isP2 ? "on" : ""}" data-slot="p2" data-char="${c.id}">设为 P2</button>` +
            `</div></div>`
          );
        }).join("")}</div>` +
        `<button class="primary" id="ow-ok">${svgIcon("check")}换装完成</button>`;

      this.panelEl.querySelectorAll<HTMLElement>(".char-avatar").forEach((avatar, i) => {
        if (!this.renderer) return;
        avatar.removeAttribute("style");
        avatar.append(this.renderer.characterPortrait(CHARACTERS[i]!.id));
      });
      this.panelEl.querySelectorAll<HTMLButtonElement>(".pick-btn").forEach((btn) => {
        btn.onclick = () => {
          const slot = btn.dataset.slot as "p1" | "p2";
          const charId = btn.dataset.char ?? "cat";
          this.save = {
            ...this.save,
            characters: { ...this.save.characters, [slot]: charId },
          };
          this.hooks.onSaveUpdated(this.save);
          this.sound.play("pop");
          this.refreshNodeCards();

          render();
        };
      });
      this.panelEl.querySelector("#ow-close")?.addEventListener("click", () => this.closeModal());
      this.panelEl.querySelector("#ow-ok")?.addEventListener("click", () => this.closeModal());
    };
    render();
  }

  private openCodexModal(): void {
    this.modal = "codex";
    this.input.setEnabled(false);
    this.shadeEl.hidden = false;

    const allDisciplines = Object.values(DISCIPLINES);
    const recipesHtml = allDisciplines
      .flatMap((disc) =>
        Object.values(disc.recipes).map((r) => {
          const name = disc.items[r.output]?.name ?? r.output;
          return (
            `<div class="entry" style="background:${r.color}">` +
            `${itemImg(r.output)}<div><h3>${name}</h3><p>${r.how}</p><small>${r.why}</small></div><b>+${r.value}</b></div>`
          );
        }),
      )
      .join("");

    const hazardsHtml = allDisciplines
      .flatMap((disc) => disc.hazards)
      .map((h) => {
        const unlocked = this.save.discoveredAccidents.includes(h.id);
        return (
          `<div class="codex-item ${unlocked ? "unlocked" : "locked"}">` +
          `<div class="codex-icon">${svgIcon(unlocked ? "warning" : "lock")}</div>` +
          `<div><h3>${unlocked ? h.name : "？？？ 未知实验室事故"}</h3>` +
          `<p>${unlocked ? h.description : "在启用危害机制的关卡中探索危险实验反应即可解锁记录。"}</p>` +
          `${unlocked ? `<small>🔬 科学小贴士：${h.scienceNote}</small>` : ""}</div></div>`
        );
      })
      .join("");

    const saveCode = exportSaveCode(this.save);
    this.panelEl.innerHTML =
      `<button class="round close" id="ow-close" aria-label="关闭">${svgIcon("close")}</button>` +
      `<h2>实验图鉴 & 网页存档</h2>` +
      `<div class="codex-scroll">` +
      `<h3 class="codex-heading">实验配方与科学原理</h3>${recipesHtml}` +
      `<h3 class="codex-heading">实验室事故图鉴</h3><div class="codex-list">${hazardsHtml}</div>` +
      `<div class="save-box"><h3>本地进度导入 / 导出</h3>` +
      `<textarea id="save-code" rows="2" spellcheck="false">${saveCode}</textarea>` +
      `<div class="panel-actions"><button class="secondary" id="copy-save">复制存档码</button>` +
      `<button class="secondary" id="import-save">导入存档码</button></div><p id="save-msg"></p></div></div>`;

    this.panelEl.querySelector("#ow-close")?.addEventListener("click", () => this.closeModal());
    this.panelEl.querySelector("#copy-save")?.addEventListener("click", () => {
      const ta = this.panelEl.querySelector<HTMLTextAreaElement>("#save-code");
      const msg = this.panelEl.querySelector("#save-msg");
      if (ta && navigator.clipboard) {
        void navigator.clipboard.writeText(ta.value);
        if (msg) msg.textContent = "已复制存档码到剪贴板！";
      }
    });
    this.panelEl.querySelector("#import-save")?.addEventListener("click", () => {
      const ta = this.panelEl.querySelector<HTMLTextAreaElement>("#save-code");
      const msg = this.panelEl.querySelector("#save-msg");
      const imported = ta ? importSaveCode(ta.value) : null;
      if (imported) {
        this.save = imported;
        this.sound.setMuted(imported.muted);
        this.hooks.onSaveUpdated(imported);
        this.sound.play("unlock");
        this.refreshNodeCards();
        this.syncHeader();

        if (msg) msg.textContent = "导入成功！进度已更新。";
      } else if (msg) {
        msg.textContent = "存档码格式无效，请检查是否完整复制。";
      }
    });
  }

  private closeModal(): void {
    this.modal = "";
    this.shadeEl.hidden = true;
    this.panelEl.replaceChildren();
    this.input.setEnabled(true);
  }
}
