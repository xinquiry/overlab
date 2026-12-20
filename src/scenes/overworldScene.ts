import type { SoundEngine } from "../audio/soundEngine.ts";
import { CHARACTER_SPRITES } from "../content/assets.ts";
import { CHARACTERS, getCharacter } from "../content/characters/index.ts";
import { DISCIPLINES } from "../content/disciplines/index.ts";
import { getLevel } from "../content/levels/index.ts";
import { OVERWORLD_NODES } from "../content/overworld.ts";
import { clamp, faceFromVector } from "../engine/navigation.ts";
import type { ControlMode, OverworldNode } from "../engine/types.ts";
import type { InputManager } from "../input/inputManager.ts";
import {
  exportSaveCode,
  importSaveCode,
  isUnlockAllEnabled,
  totalStars,
  type SaveDataV1,
} from "../storage/save.ts";
import { itemImg, svgIcon } from "../ui/markup.ts";

export interface OverworldHooks {
  onEnterLevel: (levelId: string) => void;
  onSaveUpdated: (save: SaveDataV1) => void;
}

const MODE_LABELS: Record<ControlMode, string> = {
  solo: "单人模式",
  "solo-dual": "单人双控 (Tab切人)",
  "coop-local": "本地双人同屏",
};

const MODE_ORDER: ControlMode[] = ["solo", "solo-dual", "coop-local"];

/**
 * Playable Overcooked-style Lab Campus Map.
 * Walk your researcher around campus with WASD/Arrows or click any lab door to approach & enter!
 */
export class OverworldScene {
  private readonly sound: SoundEngine;
  private readonly input: InputManager;
  private readonly hooks: OverworldHooks;
  private save: SaveDataV1;

  private playerX = 560;
  private playerY = 560;
  private playerFace = 0;
  private playerWalk = 0;
  private targetNode: OverworldNode | null = null;
  private targetPoint: { x: number; y: number } | null = null;
  private modal: "" | "wardrobe" | "codex" = "";
  private noticeText = "";
  private noticeUntil = 0;
  private clock = 0;

  private readonly campusEl: HTMLElement;
  private readonly avatarEl: HTMLElement;
  private readonly nodesEl: HTMLElement;
  private readonly starsEl: HTMLElement;
  private readonly modeBtn: HTMLButtonElement;
  private readonly soundBtn: HTMLButtonElement;
  private readonly promptEl: HTMLElement;
  private readonly shadeEl: HTMLElement;
  private readonly panelEl: HTMLElement;
  private nodeButtons = new Map<string, HTMLButtonElement>();

  constructor(
    root: HTMLElement,
    save: SaveDataV1,
    sound: SoundEngine,
    input: InputManager,
    hooks: OverworldHooks,
  ) {
    this.save = save;
    this.sound = sound;
    this.input = input;
    this.hooks = hooks;

    this.campusEl = root.querySelector("#ow-campus")!;
    this.avatarEl = root.querySelector("#ow-avatar")!;
    this.nodesEl = root.querySelector("#ow-nodes")!;
    this.starsEl = root.querySelector("#ow-stars")!;
    this.modeBtn = root.querySelector("#ow-mode")!;
    this.soundBtn = root.querySelector("#ow-sound")!;
    this.promptEl = root.querySelector("#ow-prompt")!;
    this.shadeEl = root.querySelector("#ow-shade")!;
    this.panelEl = root.querySelector("#ow-panel")!;

    // Spawn near the last played level
    const lastNode = OVERWORLD_NODES.find((n) => n.levelId === save.lastLevelId);
    if (lastNode) {
      this.playerX = lastNode.x;
      this.playerY = lastNode.y + 84;
    }

    this.mount();
  }

  private mount(): void {
    this.avatarEl.style.setProperty("--idle-sprite", `url("${CHARACTER_SPRITES.catIdle}")`);
    this.buildNodes();
    this.syncHeader();
    this.syncAvatar();

    this.modeBtn.onclick = () => {
      const idx = MODE_ORDER.indexOf(this.save.controlMode);
      const nextMode = MODE_ORDER[(idx + 1) % MODE_ORDER.length] ?? "solo";
      this.save = { ...this.save, controlMode: nextMode };
      this.hooks.onSaveUpdated(this.save);
      this.sound.play("pop");
      this.syncHeader();
    };

    this.soundBtn.onclick = () => {
      const muted = this.sound.toggleMuted();
      this.save = { ...this.save, muted };
      this.hooks.onSaveUpdated(this.save);
      this.syncHeader();
    };

    this.campusEl.onclick = (e) => {
      if (this.modal) return;
      if ((e.target as HTMLElement).closest("button")) return;
      const rect = this.campusEl.getBoundingClientRect();
      this.targetNode = null;
      this.targetPoint = {
        x: clamp(((e.clientX - rect.left) / rect.width) * 1600, 140, 1460),
        y: clamp(((e.clientY - rect.top) / rect.height) * 1030, 220, 860),
      };
    };

    this.shadeEl.onclick = (e) => {
      if (e.target === this.shadeEl) this.closeModal();
    };

    this.input.configure("solo", "p1", {
      onEscape: () => {
        if (this.modal) this.closeModal();
      },
    });
    this.input.setEnabled(true);
  }

  private isNodeUnlocked(node: OverworldNode): boolean {
    if (node.kind === "locked-wing") return false;
    if (isUnlockAllEnabled()) return true;
    const req = node.requiredStars ?? 0;
    return totalStars(this.save) >= req;
  }

  private buildNodes(): void {
    this.nodesEl.replaceChildren();
    this.nodeButtons.clear();

    for (const node of OVERWORLD_NODES) {
      const btn = document.createElement("button");
      btn.className = `ow-node ow-${node.kind}`;
      btn.style.left = `${node.x}px`;
      btn.style.top = `${node.y}px`;
      btn.style.setProperty("--accent", node.accentColor);
      btn.onclick = () => {
        if (this.modal) return;
        const dist = Math.hypot(this.playerX - node.x, this.playerY - node.y);
        if (dist < 125) {
          this.activateNode(node);
        } else {
          this.targetNode = node;
          this.targetPoint = { x: node.x, y: node.y + 42 };
        }
      };
      this.nodesEl.append(btn);
      this.nodeButtons.set(node.id, btn);
    }
    this.refreshNodeCards();
  }

  private refreshNodeCards(): void {
    for (const node of OVERWORLD_NODES) {
      const btn = this.nodeButtons.get(node.id);
      if (!btn) continue;
      const unlocked = this.isNodeUnlocked(node);
      btn.classList.toggle("locked", !unlocked);

      if (node.kind === "level" && node.levelId) {
        const progress = this.save.levels[node.levelId];
        const stars = progress?.stars ?? 0;
        const starHtml = [0, 1, 2]
          .map((i) => itemImg(i < stars ? "star" : "gray", "ow-star"))
          .join("");
        btn.innerHTML =
          `<div class="ow-badge">${unlocked ? svgIcon("play") : svgIcon("lock")}</div>` +
          `<div class="ow-card"><strong>${node.label}</strong><small>${
            unlocked ? node.subtitle : `需要累计 ${node.requiredStars ?? 0} 颗星解锁`
          }</small><div class="ow-stars-row">${starHtml}</div></div>`;
      } else if (node.kind === "wardrobe") {
        const p1 = getCharacter(this.save.characters.p1);
        const p2 = getCharacter(this.save.characters.p2);
        btn.innerHTML =
          `<div class="ow-badge">${svgIcon("wardrobe")}</div>` +
          `<div class="ow-card"><strong>${node.label}</strong><small>P1 ${p1.name} · P2 ${p2.name}</small></div>`;
      } else if (node.kind === "codex") {
        const allHazards = Object.values(DISCIPLINES).flatMap((d) => d.hazards);
        const found = this.save.discoveredAccidents.length;
        const total = allHazards.length;
        btn.innerHTML =
          `<div class="ow-badge">${svgIcon("book")}</div>` +
          `<div class="ow-card"><strong>${node.label}</strong><small>配方百科 · 已记录事故 ${found}/${total}</small></div>`;
      } else {
        btn.innerHTML =
          `<div class="ow-badge">${svgIcon("lock")}</div>` +
          `<div class="ow-card"><strong>${node.label}</strong><small>${node.subtitle}</small></div>`;
      }
    }
  }

  private syncHeader(): void {
    const stars = totalStars(this.save);
    this.starsEl.innerHTML = `${itemImg("star")}<span>${stars}</span><small>星</small>`;
    this.modeBtn.innerHTML = `${svgIcon("users")}${MODE_LABELS[this.save.controlMode]}`;
    const muted = this.sound.isMuted();
    this.soundBtn.innerHTML = svgIcon(muted ? "mute" : "sound");
    this.soundBtn.title = muted ? "开启音效" : "关闭音效";
  }

  private syncAvatar(): void {
    const charDef = getCharacter(this.save.characters.p1);
    const frame = this.playerWalk ? 1 + Math.floor(this.playerWalk) : 0;
    const idle = this.playerWalk ? 0 : Math.sin(this.clock * 3) * 0.02;
    this.avatarEl.style.filter = charDef.cssFilter;
    this.avatarEl.style.backgroundPosition = `${-184 * frame}px ${-184 * this.playerFace}px`;
    this.avatarEl.style.transform = `translate(${this.playerX - 92}px, ${this.playerY - 140}px) scale(0.82, ${
      0.82 * (1 + idle)
    })`;
  }

  private activateNode(node: OverworldNode): void {
    if (!this.isNodeUnlocked(node)) {
      this.sound.play("bad");
      this.noticeText =
        node.kind === "locked-wing"
          ? `${node.label}正在筹备施工中，敬请期待！`
          : `还差 ${Math.max(0, (node.requiredStars ?? 0) - totalStars(this.save))} 颗星即可解锁 ${node.label}`;
      this.noticeUntil = this.clock + 2.4;
      this.promptEl.textContent = this.noticeText;
      return;
    }

    if (node.kind === "level" && node.levelId) {
      this.sound.play("begin");
      this.hooks.onEnterLevel(node.levelId);
    } else if (node.kind === "wardrobe") {
      this.sound.play("pop");
      this.openWardrobeModal();
    } else if (node.kind === "codex") {
      this.sound.play("pop");
      this.openCodexModal();
    }
  }

  update(dt: number): void {
    this.clock += dt;
    if (this.modal) return;

    const sampled = this.input.sample().p1;
    let vx = sampled.moveX;
    let vy = sampled.moveY;
    const speed = 380;

    if (Math.abs(vx) > 0.01 || Math.abs(vy) > 0.01) {
      this.targetNode = null;
      this.targetPoint = null;
      const mag = Math.hypot(vx, vy) || 1;
      vx /= mag;
      vy /= mag;
      this.playerX = clamp(this.playerX + vx * speed * dt, 140, 1460);
      this.playerY = clamp(this.playerY + vy * speed * dt, 220, 860);
      this.playerFace = faceFromVector(vx, vy);
      this.playerWalk = (this.playerWalk + dt * 13) % 4;
    } else if (this.targetPoint) {
      const dx = this.targetPoint.x - this.playerX;
      const dy = this.targetPoint.y - this.playerY;
      const d = Math.hypot(dx, dy);
      if (d <= speed * dt + 4) {
        this.playerX = this.targetPoint.x;
        this.playerY = this.targetPoint.y;
        this.targetPoint = null;
        this.playerWalk = 0;
        if (this.targetNode) {
          const node = this.targetNode;
          this.targetNode = null;
          this.activateNode(node);
        }
      } else {
        this.playerX += (dx / d) * speed * dt;
        this.playerY += (dy / d) * speed * dt;
        this.playerFace = faceFromVector(dx, dy);
        this.playerWalk = (this.playerWalk + dt * 13) % 4;
      }
    } else {
      this.playerWalk = 0;
    }

    // Find closest interactive node
    let closest: OverworldNode | null = null;
    let bestDist = 140;
    for (const node of OVERWORLD_NODES) {
      const d = Math.hypot(this.playerX - node.x, this.playerY - node.y);
      if (d < bestDist) {
        bestDist = d;
        closest = node;
      }
    }
    for (const [id, btn] of this.nodeButtons) {
      btn.classList.toggle("near", closest?.id === id);
    }

    if (this.clock < this.noticeUntil && this.noticeText) {
      this.promptEl.textContent = this.noticeText;
    } else if (closest) {
      const level = closest.levelId ? getLevel(closest.levelId) : undefined;
      const bestScore = closest.levelId ? (this.save.levels[closest.levelId]?.bestScore ?? 0) : 0;
      const extra = level && bestScore > 0 ? ` · 最高 ${bestScore} 分` : "";
      this.promptEl.innerHTML = `按 <kbd>空格</kbd> 或点击进入 <strong>${closest.label}</strong>${extra}`;
    } else {
      this.promptEl.innerHTML =
        "使用 <kbd>WASD</kbd> / 方向键漫步科研园区，或直接点击任意实验室门牌进入";
    }
    if (closest && sampled.interactPressed) {
      this.activateNode(closest);
    }

    this.syncAvatar();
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
          this.syncAvatar();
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
        this.syncAvatar();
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
