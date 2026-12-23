import { LabRenderer } from "./labRenderer.ts";
import { CAMPUS_IMAGES, CHARACTER_SPRITES, ROOM_IMAGES } from "../content/assets.ts";
import { getCharacter } from "../content/characters/index.ts";
import { clamp, floorToStage } from "../engine/navigation.ts";
import type {
  DisciplineDefinition,
  LevelDefinition,
  PlayerId,
  PlayerState,
  SimEvent,
  WorldState,
} from "../engine/types.ts";
import { itemImg } from "../ui/markup.ts";
import type { AssetCache } from "./preloader.ts";

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  r?: number;
  c?: string;
  text?: string;
}

interface Flight {
  playerId: PlayerId;
  item: string;
  stationId: string;
  toHand: boolean;
  pouring: boolean;
  from: [number, number];
  to: [number, number];
  startTime: number;
  duration: number;
}

interface ConfettiPiece {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  spin: number;
  c: string;
}

interface PlayerDom {
  shadow: HTMLDivElement;
  hero: HTMLDivElement;
  badge: HTMLSpanElement;
  holding: HTMLDivElement;
  lastHand: string;
  lastCharacter: string;
}

export class StageRenderer {
  private lab?: LabRenderer;
  private readonly floorEl: HTMLElement;
  private readonly roomEl: HTMLElement;
  private readonly roomBgCanvas: HTMLCanvasElement;
  private readonly roomBgCtx: CanvasRenderingContext2D;
  private readonly islandEl: HTMLElement;
  private readonly frontEl: HTMLElement;
  private readonly playersLayerEl: HTMLElement;
  private readonly targetEl: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly cache: AssetCache;

  private playerDoms = new Map<PlayerId, PlayerDom>();
  private particles: Particle[] = [];
  private flights: Flight[] = [];
  private confetti: ConfettiPiece[] = [];
  private shakeIntensity = 0;
  private shakeRemaining = 0;
  private clock = 0;

  constructor(
    private readonly root: HTMLElement,
    cache: AssetCache,
  ) {
    this.cache = cache;
    this.floorEl = root.querySelector("#floor")!;
    this.roomEl = root.querySelector("#room")!;
    this.roomBgCanvas = root.querySelector("#room-bg")!;
    this.roomBgCtx = this.roomBgCanvas.getContext("2d")!;
    this.islandEl = root.querySelector("#island")!;
    this.frontEl = root.querySelector("#front")!;
    this.playersLayerEl = root.querySelector("#players")!;
    this.targetEl = root.querySelector("#target")!;
    this.canvas = root.querySelector("#fx")!;
    this.ctx = this.canvas.getContext("2d")!;
  }

  dispose() {
    this.lab?.dispose();
    this.lab = undefined;
  }

  configureLevel(level: LevelDefinition, world: WorldState): void {
    this.particles = [];
    this.flights = [];
    this.confetti = [];
    this.shakeIntensity = 0;
    this.shakeRemaining = 0;

    const canvas = this.root.querySelector<HTMLCanvasElement>("#lab-3d")!;
    if (!this.lab && level.lab) {
      const context = canvas.getContext("webgl2", { antialias: true, alpha: false });
      if (context)
        this.lab = new LabRenderer(
          canvas,
          context,
          level,
          world,
          this.cache.getImage(CAMPUS_IMAGES.sky),
        );
    }
    this.root.classList.toggle("lab-3d", !!this.lab);
    canvas.hidden = !this.lab;
    this.roomEl.hidden = !!this.lab;
    if (this.lab) {
      this.playersLayerEl.replaceChildren(this.islandEl);
      this.roomBgCanvas.hidden = this.frontEl.hidden = this.islandEl.hidden = true;
      this.floorEl.dataset.room = "";
      return;
    }
    // Configure illustrated vs procedural room background
    this.floorEl.dataset.room = level.theme.kind === "illustrated" ? level.theme.roomArtKey : "";
    this.islandEl.hidden = true;
    if (level.theme.kind === "illustrated") {
      const roomUrl = ROOM_IMAGES[level.theme.roomArtKey] ?? "";
      const bg = roomUrl ? `url("${roomUrl}") center / 2400px 1400px no-repeat` : "none";
      this.roomEl.style.background = bg;
      this.islandEl.style.background = bg;
      this.frontEl.style.background = bg;
      this.roomEl.classList.remove("procedural");
      this.roomBgCanvas.hidden = true;
      this.frontEl.hidden = false;
      if (level.theme.islandHideY !== undefined) {
        // Sort the cutout with the actors so a player behind a bench never hides a teammate in front.
        const depth = floorToStage({ x: 0, y: level.theme.islandHideY }).y;
        this.islandEl.style.zIndex = String(Math.round(depth) + 1);
        this.islandEl.hidden = false;
      }
    } else {
      this.roomEl.style.background = "none";
      this.islandEl.style.background = "none";
      this.frontEl.style.background = "none";
      this.roomEl.classList.add("procedural");
      this.roomBgCanvas.hidden = false;
      this.frontEl.hidden = true;
      this.drawProceduralRoom(level);
    }

    // Build player DOM layers for all players in the world
    this.playersLayerEl.replaceChildren(this.islandEl);
    this.playerDoms.clear();
    for (const p of world.players) {
      const shadow = document.createElement("div");
      shadow.className = "player-shadow";

      const hero = document.createElement("div");
      hero.className = `player-hero player-${p.id}`;
      hero.style.setProperty("--idle-sprite", `url("${CHARACTER_SPRITES.catIdle}")`);
      hero.style.setProperty("--lift-sprite", `url("${CHARACTER_SPRITES.catLifting}")`);

      const badge = document.createElement("span");
      badge.className = "player-badge";
      hero.append(badge);

      const holding = document.createElement("div");
      holding.className = "player-holding";
      holding.hidden = true;

      this.playersLayerEl.append(shadow, hero, holding);
      this.playerDoms.set(p.id, {
        shadow,
        hero,
        badge,
        holding,
        lastHand: "",
        lastCharacter: "",
      });
    }
  }

  consumeEvents(events: readonly SimEvent[], world: WorldState, level: LevelDefinition): void {
    for (const ev of events) {
      if (ev.type === "burst") {
        for (let i = 0; i < ev.count; i++) {
          this.particles.push({
            x: ev.x,
            y: ev.y,
            c: ev.color,
            vx: Math.random() * 300 - 150,
            vy: Math.random() * -215 - 38,
            life: 0.55 + Math.random() * 0.31,
            r: Math.random() * 6 + 3,
          });
        }
      } else if (ev.type === "floatText") {
        this.particles.push({
          x: ev.x,
          y: ev.y,
          text: ev.text,
          c: ev.color ?? "#ffdc32",
          vx: 0,
          vy: -115,
          life: 1.16,
        });
      } else if (ev.type === "confetti") {
        for (let i = 0; i < 80; i++) {
          const k = i % 2 ? 1 : -1;
          this.confetti.push({
            x: 800 + 705 * k,
            y: 854,
            vx: -k * (150 + Math.random() * 440),
            vy: -520 - Math.random() * 690,
            life: 2.4,
            spin: Math.random() * 12,
            c: ["#ffbe4c", "#fb8289", "#81cabb", "#fff1ac"][i % 4] ?? "#ffbe4c",
          });
        }
      } else if (ev.type === "shake") {
        this.shakeIntensity = Math.max(this.shakeIntensity, ev.intensity);
        this.shakeRemaining = Math.max(this.shakeRemaining, ev.duration);
      } else if (ev.type === "transfer") {
        const player = world.players.find((p) => p.id === ev.playerId);
        const spec = level.stations.find((s) => s.id === ev.stationId);
        if (!player || !spec) continue;
        const handPt = this.landingPoint(player);
        const [tx, ty] = spec.anchor;
        this.flights.push({
          playerId: ev.playerId,
          item: ev.item,
          stationId: ev.stationId,
          toHand: ev.picking,
          pouring: ev.pouring,
          from: ev.picking ? [tx, ty] : handPt,
          to: ev.picking ? handPt : [tx, ty],
          startTime: world.elapsed,
          duration: ev.duration,
        });
      }
    }
  }

  private landingPoint(player: PlayerState): [number, number] {
    const base = floorToStage(player);
    const a = (player.face * Math.PI) / 4;
    const side = Math.sin(a);
    const back = Math.cos(a) < -0.2;
    if (this.lab) return [base.x + side * 54, base.y - 74 + Math.cos(a) * 43];
    const x = base.x + (back && Math.abs(side) < 0.1 ? 55 : 57 * side);
    const y = base.y - (back ? 87 : Math.abs(side) > 0.9 ? 64 : 32);
    return [x, y + Math.sin(this.clock * (player.walk ? 18 : 4)) * 2];
  }

  render(
    world: WorldState,
    level: LevelDefinition,
    discipline: DisciplineDefinition,
    dt: number,
  ): void {
    // resetRound draws the ready scene once with dt=0. Its world clock is frozen.
    if (this.lab && world.mode === "ready" && dt > 0) return;
    this.clock += dt;

    // Camera shake
    if (this.shakeRemaining > 0) {
      this.shakeRemaining = Math.max(0, this.shakeRemaining - dt);
      const mag = this.shakeIntensity * (this.shakeRemaining / 0.42);
      const sx = (Math.random() - 0.5) * 2 * mag;
      const sy = (Math.random() - 0.5) * 2 * mag;
      this.floorEl.style.translate = `${sx.toFixed(1)}px ${sy.toFixed(1)}px`;
    } else if (this.floorEl.style.translate) {
      this.floorEl.style.translate = "";
    }

    if (this.lab) this.lab.render(world, dt);
    else this.renderPlayers(world);
    this.renderDestination(world);
    this.renderCanvas(world, level, discipline, dt);
  }

  private renderPlayers(world: WorldState): void {
    for (const p of world.players) {
      const dom = this.playerDoms.get(p.id);
      if (!dom) continue;

      const perspective = 1 / (1 - p.y * 0.0151);
      const { x, y } = floorToStage(p);
      const frame = p.walk ? 1 + Math.floor(p.walk) : 0;
      const bump = p.bump > 0 ? Math.sin((Math.PI * p.bump) / 0.24) * 13 : 0;
      const idle = p.walk ? 0 : Math.sin(this.clock * 3) * 0.014;
      const reaching = world.elapsed < p.reach;
      const pose = reaching ? (p.reach - world.elapsed > 0.11 ? 5 : 6) : frame;

      const charDef = getCharacter(p.characterId);
      if (dom.lastCharacter !== p.characterId) {
        dom.lastCharacter = p.characterId;
        dom.hero.style.filter = charDef.cssFilter;
        dom.badge.style.background = charDef.accentColor;
      }

      const showMultiBadge = world.players.length > 1;
      dom.badge.hidden = !showMultiBadge;
      if (showMultiBadge) {
        dom.badge.textContent = p.id === "p1" ? "P1" : "P2";
        dom.badge.classList.toggle(
          "active-control",
          world.controlMode === "solo-dual" && world.activePlayerId === p.id,
        );
      }

      const zLayer = Math.max(10, Math.round(y));
      dom.hero.style.zIndex = String(zLayer);
      dom.holding.style.zIndex = String(zLayer + 1);
      dom.shadow.style.zIndex = String(Math.max(1, zLayer - 5));

      dom.hero.classList.toggle("lifting", Boolean(p.hand) || reaching);
      dom.hero.classList.toggle("stunned", p.stun > 0);
      dom.hero.style.backgroundPosition = `${-184 * pose}px ${-184 * p.face}px`;
      dom.hero.style.transform = `translate(${x - 92}px, ${y - 155 - bump}px) scale(${1.12 * perspective}, ${1.12 * perspective * (1 + idle)})`;

      dom.shadow.style.transform = `translate(${x - 51}px, ${y - 22}px)`;
      dom.shadow.classList.toggle(
        "ring-active",
        showMultiBadge && (world.controlMode === "coop-local" || world.activePlayerId === p.id),
      );
      dom.shadow.style.setProperty("--ring-color", charDef.accentColor);

      if (dom.lastHand !== p.hand) {
        dom.lastHand = p.hand;
        dom.holding.hidden = !p.hand;
        dom.holding.innerHTML = p.hand ? itemImg(p.hand) : "";
        if (!p.hand) {
          this.flights = this.flights.filter((f) => !(f.playerId === p.id && f.toHand));
        }
      }

      const [hx, hy] = this.landingPoint(p);
      dom.holding.style.visibility = world.elapsed < p.showHandAt ? "hidden" : "visible";
      dom.holding.style.transform = `translate(${hx - 28.5}px, ${hy - 28.5 - bump}px) rotate(${p.walk ? 4 * Math.sin(this.clock * 15) : 0}deg)`;
    }
  }

  private renderDestination(world: WorldState) {
    const activePlayer =
      world.players.find((p) => p.id === world.activePlayerId) ?? world.players[0];
    const route = activePlayer?.route ?? [];
    this.targetEl.hidden = route.length === 0;
    const endPt = route.length > 0 ? route[route.length - 1] : undefined;
    if (endPt) {
      const stagePt = floorToStage(endPt);
      this.targetEl.style.transform = `translate(${stagePt.x - 31}px, ${stagePt.y - 17}px)`;
    }
  }

  private ellipse(x: number, y: number, rx: number, ry: number, color: string): void {
    this.ctx.beginPath();
    this.ctx.ellipse(x, y, Math.max(0.5, rx), Math.max(0.5, ry), 0, 0, 2 * Math.PI);
    this.ctx.fillStyle = color;
    this.ctx.fill();
  }

  private glint(x: number, y: number, r: number, color: string): void {
    const ctx = this.ctx;
    ctx.fillStyle = color;
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      const d = i % 2 ? r * 0.24 : r;
      ctx.lineTo(x + Math.cos(a) * d * 0.83, y + Math.sin(a) * d);
    }
    ctx.closePath();
    ctx.fill();
  }

  private drawProceduralRoom(level: LevelDefinition): void {
    if (level.theme.kind !== "procedural") return;
    const ctx = this.roomBgCtx;
    ctx.clearRect(0, 0, 1600, 1000);
    const t = level.theme;

    // Room backdrop
    ctx.save();
    ctx.fillStyle = t.wallColor;
    ctx.fillRect(0, 0, 1600, 1000);

    // Tiled floor area
    const tl = floorToStage({ x: level.bounds.minX - 0.55, y: level.bounds.minY - 0.35 });
    const br = floorToStage({ x: level.bounds.maxX + 0.55, y: level.bounds.maxY + 0.45 });
    const fx = Math.max(120, tl.x);
    const fy = Math.max(185, tl.y);
    const fw = Math.min(1360, br.x - fx);
    const fh = Math.min(640, br.y - fy);

    ctx.fillStyle = t.floorPrimary;
    ctx.beginPath();
    ctx.roundRect(fx, fy, fw, fh, 28);
    ctx.fill();

    // Subtle checker tiles
    ctx.save();
    ctx.clip();
    const tile = 68;
    ctx.fillStyle = t.floorSecondary;
    for (let row = 0; row * tile < fh; row++) {
      for (let col = 0; col * tile < fw; col++) {
        if ((row + col) % 2 === 0) {
          ctx.fillRect(fx + col * tile, fy + row * tile, tile, tile);
        }
      }
    }
    ctx.restore();

    // Hazard stripe border around room if hazards are enabled
    ctx.lineWidth = 8;
    ctx.strokeStyle = level.hazardsEnabled ? t.accentColor : "#8e7e68";
    ctx.beginPath();
    ctx.roundRect(fx, fy, fw, fh, 28);
    ctx.stroke();

    // Draw obstacles (benches)
    for (const obs of level.obstacles) {
      const p1 = floorToStage({ x: obs.minX, y: obs.minY });
      const p2 = floorToStage({ x: obs.maxX, y: obs.maxY });
      const bx = p1.x;
      const by = p1.y;
      const bw = p2.x - p1.x;
      const bh = p2.y - p1.y;

      ctx.fillStyle = "#00000028";
      ctx.beginPath();
      ctx.roundRect(bx + 6, by + 12, bw, bh, 20);
      ctx.fill();

      ctx.fillStyle = obs.id.startsWith("shower-") ? "#168997" : t.benchColor;
      ctx.beginPath();
      ctx.roundRect(bx, by, bw, bh, 20);
      ctx.fill();

      ctx.fillStyle = "#f8efe0";
      ctx.beginPath();
      ctx.roundRect(bx + 10, by + 8, bw - 20, bh - 26, 14);
      ctx.fill();
    }

    // Draw station pads & icons on procedural rooms
    for (const spec of level.stations) {
      const [ax, ay] = spec.anchor;
      ctx.fillStyle = "#24313d22";
      ctx.beginPath();
      ctx.roundRect(ax - 62, ay - 52, 124, 104, 18);
      ctx.fill();

      ctx.fillStyle = spec.tint ?? "#fff9eb";
      ctx.strokeStyle = "#313a44";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.roundRect(ax - 58, ay - 56, 116, 98, 16);
      ctx.fill();
      ctx.stroke();

      const iconKey =
        spec.providesItem ??
        spec.stationType ??
        (spec.kind === "extinguisher" ? "extinguisher" : "");
      const iconImg = iconKey ? this.cache.getItemImage(iconKey) : undefined;
      if (iconImg && iconImg.complete && iconImg.naturalWidth > 0) {
        ctx.drawImage(iconImg, ax - 36, ay - 44, 72, 72);
      }
    }

    ctx.restore();
  }

  private drawSpills(world: WorldState): void {
    const ctx = this.ctx;
    for (const spill of world.spills) {
      const pt = floorToStage(spill);
      const rx = spill.radius * 92;
      const ry = spill.radius * 56;
      const pulse = 1 + Math.sin(this.clock * 4 + spill.id) * 0.04;
      ctx.save();
      ctx.globalAlpha = Math.min(0.82, spill.remaining * 0.4);
      this.ellipse(pt.x, pt.y, rx * pulse, ry * pulse, spill.color);
      this.ellipse(pt.x - rx * 0.25, pt.y - ry * 0.2, rx * 0.28, ry * 0.2, "#e2ff99");
      ctx.restore();
    }
  }

  private drawStationEffects(world: WorldState, level: LevelDefinition): void {
    const ctx = this.ctx;
    const saltImg = this.cache.getItemImage("salt");

    for (const spec of level.stations) {
      const st = world.stations[spec.id];
      if (!st) continue;
      const [ax, ay] = spec.anchor;

      if (!this.lab && st.stationType === "rail" && st.left > 0) {
        const icon = this.cache.getItemImage("module");
        if (icon?.naturalWidth)
          ctx.drawImage(icon, ax + (1 - st.left / st.duration) * 408 - 24, ay - 20, 48, 48);
      }
      // Active fire on station!
      if (st.onFire) {
        for (let i = 0; i < 8; i++) {
          const p = (this.clock * 2.4 + i / 8) % 1;
          const fx = ax + Math.sin(this.clock * 9 + i * 2.1) * 28 * (1 - p * 0.5);
          const fy = ay + 12 - p * 95;
          ctx.globalAlpha = 0.9 * (1 - p);
          this.ellipse(
            fx,
            fy,
            (22 - p * 14) * (i % 2 ? 1 : 0.72),
            (28 - p * 16) * (i % 2 ? 1 : 0.72),
            i % 3 === 0 ? "#fff06b" : i % 2 === 0 ? "#ff8b2b" : "#eb3d28",
          );
        }
        ctx.globalAlpha = 1;
        continue;
      }

      // Stashed item on tray
      if (
        !this.lab &&
        (st.kind === "tray" || st.kind === "receiver") &&
        st.stash &&
        !this.flights.some((f) => f.stationId === st.id && !f.toHand)
      ) {
        const img = this.cache.getItemImage(st.stash);
        if (img && img.complete) {
          ctx.drawImage(img, ax - 39, ay - 58, 78, 78);
        }
      }

      if (st.kind !== "processor") continue;

      if (!this.lab && st.stationType === "filter" && (st.left > 0 || st.ready)) {
        const p = st.duration > 0 ? 1 - st.left / st.duration : 1;
        this.ellipse(ax - 3, ay, 40 - 19 * p, 28 - 15 * p, "#a76535");
        for (let i = 0; i < 14; i++) {
          const a = i * 2.4;
          const r = Math.sqrt(i) * 4.7;
          this.ellipse(
            ax - 3 + Math.cos(a) * r,
            ay + Math.sin(a) * r * 0.59,
            3,
            2.5,
            i % 3 ? "#764329" : "#e9b370",
          );
        }
        if (st.left > 0) {
          const a = (this.clock * 2) % 1;
          this.ellipse(ax + 3 + a * 8, ay + 36 + a * 47, 5, 7, "#48ceee");
        }
      } else if (!this.lab && st.stationType === "mixer" && (st.input.length > 0 || st.ready)) {
        const p = st.ready ? 1 : st.left > 0 && st.duration > 0 ? 1 - st.left / st.duration : 0;
        const hue =
          st.input.length === 1 && st.input[0] === "lemon" ? 48 : 266 + 70 * Math.min(1, p * 1.35);
        ctx.save();
        ctx.globalAlpha = 0.84;
        this.ellipse(ax, ay + 52, 42, 22, `hsl(${hue},72%,56%)`);
        if (st.left > 0 && st.taps > 0) {
          ctx.strokeStyle = "#fff9";
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.ellipse(ax, ay + 52, 36, 11, 0, this.clock * 12, this.clock * 12 + 4);
          ctx.stroke();
        }
        for (let i = 0; i < 10; i++) {
          const v = (this.clock * (st.left > 0 ? 0.72 : 0.19) + i * 0.557) % 1;
          this.ellipse(
            ax + 30 * Math.cos(i * 7.2 + v * 3),
            ay + 64 - v * 36,
            1.8 + (i % 3),
            1.4 + (i % 3),
            "#fff9f6c0",
          );
        }
        ctx.restore();
      } else if (st.stationType === "stove" && (st.left > 0 || st.ready)) {
        if (!this.lab) {
          const p = st.duration > 0 ? 1 - st.left / st.duration : 1;
          if (st.heat > 0) {
            this.ellipse(ax, ay + 2, 59, 48, `rgba(255,108,15,${st.heat * 0.8})`);
          }
          this.ellipse(ax, ay + 1, 47, 37, `rgba(239,249,255,${p * 0.94})`);
          if (st.left > 0) {
            ctx.save();
            ctx.translate(ax, ay + 1);
            ctx.scale(1, 0.82);
            ctx.rotate(this.clock * 3);
            ctx.lineWidth = 3;
            ctx.strokeStyle = "#fff9";
            ctx.beginPath();
            ctx.arc(0, 0, 29, 0, 2.4);
            ctx.stroke();
            ctx.restore();
          }
          if (saltImg && saltImg.complete) {
            for (let i = 0; i < 6; i++) {
              const a = i * 2.4;
              const r = Math.sqrt(i) * 14;
              const t = clamp((p - 0.18 - 0.091 * i) * 4.2, 0, 1);
              const sx = ax + r * Math.cos(a);
              const sy = ay + 1 + r * 0.65 * Math.sin(a);
              if (t > 0.005) {
                const w = (i === 0 ? 54 : 29) * t;
                ctx.drawImage(saltImg, sx - w * 0.5, sy - w * 0.67, w, w);
              }
            }
          }
        }
        // Burnout warning ring when ready volatile crystal sits too long
        if (st.ready && level.hazardsEnabled && level.burnoutSeconds > 0 && st.burnTimer > 2) {
          const danger = clamp(st.burnTimer / level.burnoutSeconds, 0, 1);
          ctx.save();
          ctx.strokeStyle = danger > 0.7 ? "#ff3a28" : "#ffb830";
          ctx.lineWidth = 7;
          ctx.beginPath();
          ctx.arc(ax, ay - 24, 24, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * danger);
          ctx.stroke();
          ctx.restore();
        }
      }

      // Steam & ready sparkles
      if (st.left > 0 && st.stationType !== "filter") {
        for (let i = 0; i < 10; i++) {
          const p = (this.clock * 0.93 + i / 10) % 1;
          const u = ax + Math.sin(i * 71 + p * 3) * 34;
          const v = ay + 15 - 103 * p;
          ctx.globalAlpha = 0.65 * (1 - p);
          this.ellipse(
            u,
            v,
            3 + p * (st.stationType === "stove" ? 14 : 7),
            4 + p * (st.stationType === "stove" ? 15 : 7),
            st.stationType === "mixer" ? "#ffa8c3" : "#fff",
          );
        }
        ctx.globalAlpha = 1;
      } else if (st.ready) {
        for (let i = 0; i < 4; i++) {
          this.glint(
            ax + Math.cos(this.clock * 1.8 + i * 1.57) * 61,
            ay + 15 + Math.sin(this.clock * 1.8 + i * 1.57) * 43,
            10 + Math.sin(i + this.clock * 4) * 5,
            "#fff6a7",
          );
        }
      }
    }

    // Delivery chevron hint
    const activePlayer =
      world.players.find((p) => p.id === world.activePlayerId) ?? world.players[0];
    const deliverSpec = level.stations.find((s) => s.kind === "deliver");
    if (activePlayer?.hand && deliverSpec && world.guidance.targetStationId === deliverSpec.id) {
      const [dx, dy] = deliverSpec.anchor;
      ctx.strokeStyle = "#abff76";
      ctx.lineWidth = 8;
      ctx.lineJoin = "round";
      for (let j = 0; j < 2; j++) {
        const cy = dy - 23 + ((this.clock * 66 + j * 45) % 90);
        ctx.globalAlpha = Math.sin(((cy - (dy - 23)) / 90) * Math.PI);
        ctx.beginPath();
        ctx.moveTo(dx - 34, cy);
        ctx.lineTo(dx, cy + 18);
        ctx.lineTo(dx + 34, cy);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }

    for (const p of world.players) {
      if (p.shower) {
        const pt = floorToStage(p);
        ctx.save();
        ctx.strokeStyle = "#b4faff";
        ctx.lineCap = "round";
        ctx.lineWidth = 3;
        for (let i = 0; i < 18; i++) {
          const phase = (i * 0.618 + this.clock * 2.5) % 1;
          const x = pt.x + 41 * Math.sin(i * 2.4);
          const y = pt.y - 157 + 143 * phase;
          ctx.globalAlpha = Math.sin(Math.PI * phase);
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x, y + 14);
          ctx.stroke();
        }
        ctx.restore();
      }
      // Stunned dizzy stars over players
      if (p.stun <= 0) continue;
      const pt = floorToStage(p);
      for (let i = 0; i < 3; i++) {
        const a = this.clock * 6 + (i * Math.PI * 2) / 3;
        this.glint(pt.x + Math.cos(a) * 34, pt.y - 145 + Math.sin(a) * 12, 9, "#ffdf43");
      }
    }
  }

  private renderCanvas(
    world: WorldState,
    level: LevelDefinition,
    discipline: DisciplineDefinition,
    dt: number,
  ): void {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, 1600, 1000);

    this.drawSpills(world);
    this.drawStationEffects(world, level);

    if (this.lab)
      for (const p of world.players) {
        const pt = floorToStage(p);
        const multi = world.players.length > 1;
        const x = pt.x + p.x * 4.4;
        const y = pt.y - 182;
        if (multi) {
          ctx.fillStyle = p.id === "p1" ? "#ffbd43" : "#59f5ff";
          ctx.beginPath();
          ctx.roundRect(x - 21, y - 14, 42, 26, 7);
          ctx.fill();
          ctx.fillStyle = "#0b2233";
          ctx.font = "bold 18px Arial";
          ctx.textAlign = "center";
          ctx.fillText(p.id.toUpperCase(), x, y + 5);
        }
        if (p.hand && world.elapsed >= p.showHandAt) {
          const img = this.cache.getItemImage(p.hand);
          if (img?.complete) {
            const hx = x + (multi ? 47 : 0);
            ctx.fillStyle = "#0c2039cf";
            ctx.beginPath();
            ctx.arc(hx, y - 4, 24, 0, Math.PI * 2);
            ctx.fill();
            ctx.drawImage(img, hx - 21, y - 25, 42, 42);
          }
        }
      }

    for (const p of world.players) {
      if (p.freshness === undefined) continue;
      const pt = floorToStage(p);
      const x = pt.x + 90,
        y = pt.y - 176;
      ctx.fillStyle = p.freshness <= 3 ? "#a52819" : "#154c43";
      ctx.beginPath();
      ctx.roundRect(x - 23, y - 17, 46, 30, 8);
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 19px Arial";
      ctx.textAlign = "center";
      ctx.fillText(Math.ceil(p.freshness) + "s", x, y + 5);
    }
    // Flying / pouring items
    for (const f of this.flights) {
      const t = clamp((world.elapsed - f.startTime) / f.duration, 0, 1);
      const player = world.players.find((p) => p.id === f.playerId);
      const [sx, sy] = f.from;
      const [ex, ey] = f.toHand && player ? this.landingPoint(player) : f.to;
      const dir = ex < sx ? -1 : 1;
      const progress = f.pouring ? Math.min(1, t / 0.61) : t;
      let x = sx + (ex - sx) * progress;
      let y = sy + (ey - sy) * progress - 4 * progress * (1 - progress) * 56;
      let angle = 0.35 * dir * Math.sin(t * Math.PI);
      let size = 57;

      if (f.pouring) {
        const amount = Math.min(1, t / 0.58);
        x -= dir * amount * 32;
        y -= amount * 52;
        angle = dir * amount * 1.94;
        if (t > 0.53) {
          ctx.save();
          ctx.lineWidth = 6;
          ctx.lineCap = "round";
          ctx.strokeStyle = discipline.items[f.item]?.pourColor ?? "#48bdeb";
          ctx.beginPath();
          ctx.moveTo(x + dir * 21, y + 9);
          ctx.quadraticCurveTo(ex, y + 11, ex, ey);
          ctx.stroke();
          ctx.restore();
        }
      }
      if (!f.toHand) size *= Math.min(1, (1 - t) * 5);

      const img = this.cache.getItemImage(f.item);
      if (img && img.complete && size > 0) {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(angle);
        ctx.shadowBlur = 6;
        ctx.shadowColor = "#2b181959";
        ctx.shadowOffsetY = 4;
        ctx.drawImage(img, -size / 2, -size / 2, size, size);
        ctx.restore();
      }
    }
    this.flights = this.flights.filter((f) => world.elapsed - f.startTime < f.duration);

    // Confetti
    for (const c of this.confetti) {
      c.life -= dt;
      c.x += c.vx * dt;
      c.vy += 825 * dt;
      c.y += c.vy * dt;
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.rotate(c.life * c.spin);
      ctx.fillStyle = c.c;
      ctx.globalAlpha = Math.min(1, c.life * 3);
      ctx.fillRect(-5, -6, 10, 13 * Math.cos(c.life * 10));
      ctx.restore();
    }
    this.confetti = this.confetti.filter((c) => c.life > 0 && c.y < 1000);

    // Particles & floating texts
    for (const p of this.particles) {
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (!p.text) p.vy += dt * 490;
      ctx.globalAlpha = clamp(p.life * 3, 0, 1);
      if (p.text) {
        ctx.font = "1000 60px Arial";
        ctx.textAlign = "center";
        ctx.lineWidth = 10;
        ctx.strokeStyle = "#143754";
        ctx.fillStyle = p.c ?? "#ffdc32";
        ctx.strokeText(p.text, p.x, p.y);
        ctx.fillText(p.text, p.x, p.y);
      } else {
        this.glint(p.x, p.y, p.r ?? 5, p.c ?? "#fff");
      }
    }
    ctx.globalAlpha = 1;
    this.particles = this.particles.filter((p) => p.life > 0);
  }
}
