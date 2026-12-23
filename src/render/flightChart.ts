import { OVERWORLD_NODES } from "../content/overworld.ts";
import type { FlightState } from "../engine/flight.ts";
import { RUNWAY, runwayNumber, runwayPoint } from "../engine/runway.ts";
import type { OverworldNode, Vec2 } from "../engine/types.ts";
import { COAST_SIZE } from "./archipelago.ts";

const size = 768;
const coordinate = (v: number) => size * (0.5 + v / COAST_SIZE);

export class FlightChart {
  private readonly map: HTMLButtonElement;
  private readonly context: CanvasRenderingContext2D;
  private readonly base = document.createElement("canvas");
  private readonly pins = new Map<OverworldNode, HTMLButtonElement>();
  private readonly toggleButton: HTMLButtonElement;
  expanded = false;
  private lastDraw = "";

  constructor(
    private readonly root: HTMLElement,
    depth: ArrayLike<number>,
    choose: (node: OverworldNode) => void,
  ) {
    root.hidden = false;
    this.map = root.querySelector("#ow-map")!;
    this.context = this.map.querySelector("canvas")!.getContext("2d")!;
    this.toggleButton = root.querySelector("#ow-expand")!;
    this.toggleButton.onclick = this.map.onclick = () => this.toggle();
    root.onclick = (e) => {
      if (e.target === root && this.expanded) this.toggle();
    };
    const layer = root.querySelector("#ow-pins")!;
    layer.replaceChildren();
    for (const [i, node] of OVERWORLD_NODES.entries()) {
      const pin = document.createElement("button");
      pin.innerHTML = String(i + 1).padStart(2, "0") + "<span>" + node.label + "</span>";
      pin.style.setProperty("--shift", node.x > 0 ? "67%" : "-167%");
      pin.title = node.site + " · 跑道 " + runwayNumber(node);
      pin.setAttribute("aria-label", "飞往" + node.site);
      pin.style.left = (coordinate(node.x) / size) * 100 + "%";
      pin.style.top = (coordinate(node.y) / size) * 100 + "%";
      pin.onclick = () => {
        if (this.expanded) this.toggle();
        choose(node);
      };
      layer.append(pin);
      this.pins.set(node, pin);
    }
    this.base.width = this.base.height = size;
    const c = this.base.getContext("2d")!;
    const pixels = c.createImageData(size, size);
    const w = Math.sqrt(depth.length);
    for (let j = 0; j < size; j++)
      for (let i = 0; i < size; i++) {
        const h = depth[Math.floor((j * w) / size) * w + Math.floor((i * w) / size)]! / 255;
        const p = (j * size + i) * 4;
        pixels.data[p] = h === 1 ? 83 : 12 + h * 36;
        pixels.data[p + 1] = h === 1 ? 126 : 41 + h * 76;
        pixels.data[p + 2] = h === 1 ? 116 : 61 + h * 68;
        pixels.data[p + 3] = 247;
      }
    c.putImageData(pixels, 0, 0);
    c.translate(size / 2, size / 2);
    c.strokeStyle = "#c5e9ee38";
    c.lineWidth = 2;
    for (const r of [110, 220, 330, 376]) {
      c.beginPath();
      c.arc(0, 0, r, 0, Math.PI * 2);
      c.stroke();
    }
    for (let i = 0; i < 72; i++) {
      c.beginPath();
      c.moveTo(0, 377);
      c.lineTo(0, i % 9 === 0 ? 345 : 364);
      c.stroke();
      c.rotate(Math.PI / 36);
    }
    c.fillStyle = "#f8f6e6";
    c.font = "bold 39px monospace";
    c.textAlign = "center";
    c.fillText("N", 0, -295);
    c.resetTransform();
    c.lineWidth = 7;
    c.strokeStyle = "#fff6dc";
    for (const node of OVERWORLD_NODES) {
      const a = runwayPoint(node, -RUNWAY.length / 2),
        b = runwayPoint(node, RUNWAY.length / 2);
      c.beginPath();
      c.moveTo(coordinate(a.x), coordinate(a.y));
      c.lineTo(coordinate(b.x), coordinate(b.y));
      c.stroke();
    }
    this.setExpanded(false);
  }

  private setExpanded(open: boolean) {
    this.expanded = open;
    this.root.classList.toggle("expanded", open);
    const title = open ? "收起航图" : "展开航图";
    this.map.setAttribute("aria-label", title);
    this.toggleButton.innerHTML = "<kbd>M</kbd> " + title;
  }

  toggle() {
    this.setExpanded(!this.expanded);
  }

  draw(ship: FlightState, selected?: OverworldNode) {
    const key = [
      ship.x,
      ship.y,
      ship.heading,
      ship.phase,
      ship.target?.id,
      selected?.id,
      this.expanded,
    ].join("/");
    if (key === this.lastDraw) return;
    this.lastDraw = key;
    const c = this.context;
    c.drawImage(this.base, 0, 0);
    const x = coordinate(ship.x),
      y = coordinate(ship.y);
    for (const [node, pin] of this.pins) {
      pin.disabled = ship.phase !== "parked" && ship.phase !== "airborne";
      pin.classList.toggle("selected", node === selected);
      pin.classList.toggle("close", Math.hypot(node.x - ship.x, node.y - ship.y) < 140);
    }
    c.save();
    if (ship.target) {
      const line = (v: Vec2) => c.lineTo(coordinate(v.x), coordinate(v.y));
      c.beginPath();
      c.moveTo(x, y);
      if (ship.phase === "departure" && ship.airfield)
        line(runwayPoint(ship.airfield, RUNWAY.departure));
      if (ship.phase === "airborne" || ship.phase === "departure")
        line(runwayPoint(ship.target, RUNWAY.approach));
      line(runwayPoint(ship.target, RUNWAY.parking));
      c.setLineDash([15, 11]);
      c.strokeStyle = "#ffcf77";
      c.lineWidth = 7;
      c.stroke();
      c.setLineDash([]);
    }
    c.translate(x, y);
    c.rotate(ship.heading);
    if (this.expanded) c.scale(0.6, 0.6);
    c.beginPath();
    c.moveTo(0, -42);
    c.lineTo(27, 29);
    c.lineTo(0, 17);
    c.lineTo(-27, 29);
    c.closePath();
    c.lineWidth = 9;
    c.strokeStyle = "#102a38";
    c.stroke();
    c.fillStyle = "#ffffff";
    c.fill();
    c.restore();
  }
}
