import { getPropManual, getStationManual, type InstrumentManual } from "../content/manuals.ts";
import type {
  DisciplineDefinition,
  LevelDefinition,
  LevelStationSpec,
  StationState,
  Vec2,
} from "../engine/types.ts";
import { escapeHtml, itemImg, svgIcon } from "./markup.ts";

export interface ManualCardCallbacks {
  onGoToStation: (stationId: string) => void;
  onRestockSource: (stationId: string) => void;
  onRinseSink: (anchor: Vec2 | null) => void;
  onClose?: () => void;
  onPlayPop?: () => void;
}

export interface OpenStationManualOptions {
  isRunning: boolean;
  playerPos?: Vec2 | null;
  anchor?: Vec2 | null;
  animate?: boolean;
}

export interface OpenPropManualOptions {
  fallbackLabel?: string;
  isRunning: boolean;
  playerPos?: Vec2 | null;
  anchor?: Vec2 | null;
  animate?: boolean;
}

/**
 * Self-contained controller for the HUD-native Quick-Spec instrument manual popover.
 * Owns DOM rendering, icon flow chips, collapsible details, stock pips, and auto-dismiss.
 */
export class InstrumentManualController {
  private openKey: string | null = null;
  private openStationId: string | null = null;
  private openStockSig = "";
  private openAnchor: Vec2 | null = null;
  private openStartPlayerPos: Vec2 | null = null;
  private openedNear = false;
  private moveAccum = 0;

  constructor(
    private readonly el: HTMLElement | null,
    private readonly callbacks: ManualCardCallbacks,
  ) {}

  isOpen(): boolean {
    return this.openKey !== null;
  }

  getOpenKey(): string | null {
    return this.openKey;
  }

  getOpenStationId(): string | null {
    return this.openStationId;
  }

  openStation(
    spec: LevelStationSpec,
    discipline: DisciplineDefinition,
    station: StationState | undefined,
    options: OpenStationManualOptions,
  ): void {
    const animate = options.animate ?? true;
    const manual = getStationManual(spec, discipline, station);
    this.openKey = manual.id;
    this.openStationId = spec.id;
    this.openStockSig = station ? `${station.stock}/${station.maxStock}` : "";
    if (animate) {
      this.recordOpenAnchor(options.anchor ?? null, options.playerPos ?? null);
    }
    this.render(manual, station?.kind, options.isRunning, animate);
    if (animate) this.callbacks.onPlayPop?.();
  }

  openProp(manualId: string, options: OpenPropManualOptions): void {
    const animate = options.animate ?? true;
    const manual = getPropManual(manualId, options.fallbackLabel);
    this.openKey = manual.id;
    this.openStationId = null;
    this.openStockSig = "";
    this.recordOpenAnchor(options.anchor ?? null, options.playerPos ?? null);
    this.render(manual, undefined, options.isRunning, animate);
    if (animate) this.callbacks.onPlayPop?.();
  }

  close(): void {
    this.openKey = null;
    this.openStationId = null;
    this.openStockSig = "";
    this.openAnchor = null;
    this.openStartPlayerPos = null;
    this.openedNear = false;
    this.moveAccum = 0;
    if (this.el) {
      this.el.hidden = true;
      this.el.classList.remove("pop-in");
      this.el.replaceChildren();
    }
  }

  syncStock(
    level: LevelDefinition,
    discipline: DisciplineDefinition,
    stations: Record<string, StationState>,
    isRunning: boolean,
  ): void {
    if (!this.openStationId) return;
    const openSt = stations[this.openStationId];
    if (
      !openSt ||
      (openSt.kind !== "source" && openSt.kind !== "extinguisher" && openSt.kind !== "sand_bucket")
    ) {
      return;
    }
    const stockSig = `${openSt.stock}/${openSt.maxStock}`;
    if (stockSig === this.openStockSig) return;
    const spec = level.stations.find((s) => s.id === this.openStationId);
    if (!spec) return;
    this.openStation(spec, discipline, openSt, { isRunning, animate: false });
  }

  tickAutoDismiss(dt: number, playerPos: Vec2 | null, moveMagnitude: number): void {
    if (!this.isOpen() || !playerPos) return;

    if (moveMagnitude > 0.05) {
      this.moveAccum += dt;
      if (this.moveAccum > 0.35) {
        this.close();
        return;
      }
    } else {
      this.moveAccum = Math.max(0, this.moveAccum - dt * 2);
    }

    if (this.openAnchor && this.openedNear) {
      const dist = Math.hypot(playerPos.x - this.openAnchor.x, playerPos.y - this.openAnchor.y);
      if (dist > 2.8) {
        this.close();
      }
    } else if (this.openStartPlayerPos) {
      const movedDist = Math.hypot(
        playerPos.x - this.openStartPlayerPos.x,
        playerPos.y - this.openStartPlayerPos.y,
      );
      if (movedDist > 1.4) {
        this.close();
      }
    }
  }

  private recordOpenAnchor(anchor: Vec2 | null, playerPos: Vec2 | null): void {
    this.openAnchor = anchor ? { x: anchor.x, y: anchor.y } : null;
    this.openStartPlayerPos = playerPos ? { x: playerPos.x, y: playerPos.y } : null;
    this.openedNear = Boolean(
      anchor && playerPos && Math.hypot(playerPos.x - anchor.x, playerPos.y - anchor.y) <= 2.8,
    );
    this.moveAccum = 0;
  }

  private render(
    manual: InstrumentManual,
    stationKind: StationState["kind"] | undefined,
    isRunning: boolean,
    animate: boolean,
  ): void {
    if (!this.el) return;
    const isExtStation = stationKind === "extinguisher";
    const isSourceStation = stationKind === "source";
    const accent = manual.accentColor ?? "#38bdf8";

    const ioFlowsHtml =
      manual.ioFlows && manual.ioFlows.length > 0
        ? `<div class="im-flows">` +
          manual.ioFlows
            .map((flow) => {
              const inputsHtml = flow.inputs
                .map(
                  (inp) =>
                    `<span class="im-chip${inp.toxic ? " toxic" : ""}">` +
                    `${itemImg(inp.id, "im-chip-icon")}` +
                    `<span>${escapeHtml(inp.name)}</span>` +
                    `${inp.toxic ? `<em class="im-toxic-mark" title="有毒试剂">☣</em>` : ""}` +
                    `</span>`,
                )
                .join(`<span class="im-op">+</span>`);
              return (
                `<div class="im-flow-row">` +
                `${inputsHtml}` +
                `<span class="im-arrow">→</span>` +
                `<span class="im-chip out">${itemImg(flow.output.id, "im-chip-icon")}<span>${escapeHtml(flow.output.name)}</span></span>` +
                `</div>`
              );
            })
            .join("") +
          `</div>`
        : "";

    const controlStripHtml =
      `<div class="im-control-strip">` +
      `<kbd>${escapeHtml(manual.actionBadge.key)}</kbd>` +
      `<span>${escapeHtml(manual.actionBadge.text)}</span>` +
      `</div>`;

    const stockBarHtml = manual.stockInfo
      ? (() => {
          const { stock, maxStock } = manual.stockInfo;
          const cls = stock <= 0 ? " empty" : stock <= 1 && maxStock > 1 ? " low" : "";
          const pips = Array.from(
            { length: Math.min(maxStock, 8) },
            (_, i) => `<i class="${i < stock ? "on" : ""}"></i>`,
          ).join("");
          const label = isExtStation
            ? stock > 0
              ? `在柜 ${stock}/${maxStock}`
              : `已取出 ${stock}/${maxStock}`
            : `余 ${stock}/${maxStock}`;
          const canRestock =
            isSourceStation && stock < maxStock && isRunning && Boolean(manual.stationId);
          return (
            `<div class="im-stock-bar${cls}">` +
            `<div class="im-stock-left"><span class="im-pips">${pips}</span><b>${label}</b></div>` +
            (canRestock
              ? `<button type="button" class="im-btn im-btn-teal" id="im-restock">补领</button>`
              : "") +
            `</div>`
          );
        })()
      : "";

    const warningsHtml =
      manual.warnings && manual.warnings.length > 0
        ? `<div class="im-warnings">` +
          manual.warnings
            .slice(0, 2)
            .map((w) => {
              const icon = w.kind === "fire" ? "🔥" : w.kind === "toxic" ? "☣" : "⚠";
              return `<span class="im-warn-tag kind-${w.kind}">${icon} ${escapeHtml(w.text)}</span>`;
            })
            .join("") +
          `</div>`
        : "";

    const detailStepsHtml =
      manual.steps.length > 0
        ? `<ol class="im-steps">` +
          manual.steps
            .map(
              (step, idx) =>
                `<li><span class="im-step-num">${idx + 1}</span><span>${escapeHtml(step)}</span></li>`,
            )
            .join("") +
          `</ol>`
        : "";

    const detailHazardsHtml =
      manual.hazards && manual.hazards.length > 0
        ? `<div class="im-hazards">` +
          manual.hazards
            .map(
              (h) =>
                `<div class="im-hazard-card"><strong>${escapeHtml(h.name)}</strong><p>${escapeHtml(h.warning)}</p></div>`,
            )
            .join("") +
          `</div>`
        : "";

    const detailsHtml =
      `<details class="im-details">` +
      `<summary>原理详情</summary>` +
      `<div class="im-details-body">` +
      `<p class="im-summary">${escapeHtml(manual.summary)}</p>` +
      detailStepsHtml +
      detailHazardsHtml +
      `</div>` +
      `</details>`;

    const canRinseNow = Boolean(manual.canRinse && isRunning);
    const canGoTo = Boolean(!canRinseNow && manual.stationId && isRunning);

    this.el.innerHTML =
      `<div class="im-head" style="--im-accent:${accent}">` +
      `<div class="im-head-top">` +
      `<span class="im-dot"></span>` +
      `<h3 class="im-title">${escapeHtml(manual.title)}</h3>` +
      `<button type="button" class="im-close" id="im-close" aria-label="关闭速查卡">${svgIcon("close")}</button>` +
      `</div>` +
      `<p class="im-brief">${escapeHtml(manual.brief)}</p>` +
      `</div>` +
      `<div class="im-body">` +
      ioFlowsHtml +
      controlStripHtml +
      stockBarHtml +
      warningsHtml +
      detailsHtml +
      `</div>` +
      `<div class="im-footer">` +
      (canRinseNow
        ? `<button type="button" class="im-btn im-btn-rinse" id="im-rinse">💧 立即冲洗解毒/回血</button>`
        : canGoTo
          ? `<button type="button" class="im-btn im-btn-primary" id="im-goto">前往操作</button>`
          : "") +
      `<span class="im-dismiss-hint">移动、按 I 或点空白处关闭</span>` +
      `</div>`;

    this.el.hidden = false;
    if (animate) {
      this.el.classList.remove("pop-in");
      void this.el.offsetWidth;
      this.el.classList.add("pop-in");
    }

    this.el.querySelector<HTMLButtonElement>("#im-close")?.addEventListener("click", () => {
      this.callbacks.onPlayPop?.();
      this.close();
      this.callbacks.onClose?.();
    });

    this.el.querySelector<HTMLButtonElement>("#im-goto")?.addEventListener("click", () => {
      if (!manual.stationId || !isRunning) return;
      const stationId = manual.stationId;
      this.close();
      this.callbacks.onGoToStation(stationId);
    });

    this.el.querySelector<HTMLButtonElement>("#im-rinse")?.addEventListener("click", () => {
      if (!isRunning) return;
      const anchor = this.openAnchor ? { x: this.openAnchor.x, y: this.openAnchor.y } : null;
      this.close();
      this.callbacks.onRinseSink(anchor);
    });

    this.el.querySelector<HTMLButtonElement>("#im-restock")?.addEventListener("click", () => {
      if (!manual.stationId || !isRunning) return;
      this.callbacks.onRestockSource(manual.stationId);
    });
  }
}
