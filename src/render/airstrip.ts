import * as T from "three";
import { RUNWAY, runwayNumber } from "../engine/runway.ts";
import type { OverworldNode } from "../engine/types.ts";

let asphalt: ImageData | undefined;
function createAsphalt(c: CanvasRenderingContext2D) {
  const pavement = c.createImageData(256, 2048);
  const rubber = (x: number) => Math.exp(-(((Math.abs(x - 128) - 19) / 10) ** 2));
  for (let y = 0; y < 2048; y++)
    for (let x = 0; x < 256; x++) {
      const i = (y * 256 + x) * 4;
      const v =
        66 +
        Math.random() * 32 -
        rubber(x) * (10 + 12 * Math.cos((y - 380) * 0.005)) +
        3 * Math.sin(2 * x);
      pavement.data.set([v - 4, v - 2, v, 255], i);
    }
  return pavement;
}
export function addAirstrip(group: T.Group, node: OverworldNode) {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 2048;
  const c = canvas.getContext("2d")!;
  asphalt ??= createAsphalt(c);
  c.putImageData(asphalt, 0, 0);
  c.fillStyle = "#0e171f30";
  for (let y = 0; y < 2048; y += 96) c.fillRect(0, y, 256, 1);
  c.fillStyle = "#f8f5e4e0";
  for (const x of [11, 242]) c.fillRect(x, 5, 3, 2038);
  for (let i = -6; i <= 6; i++) c.fillRect(125, 1002 + i * 113, 6, 44);
  for (const reverse of [false, true]) {
    c.fillRect(11, 2035, 234, 6);
    for (let j = 0; j < 10; j++) c.fillRect(21 + j * 22, 1926, 14, 94);
    c.font = "bold 102px monospace";
    c.textAlign = "center";
    c.fillText(runwayNumber(node, reverse), 128, 1902);
    for (const x of [44, 190]) c.fillRect(x, 1580, 22, 138);
    c.translate(256, 2048);
    c.rotate(Math.PI);
  }
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 8;
  const strip = new T.Mesh(
    new T.PlaneGeometry(RUNWAY.width, RUNWAY.length).rotateX(-Math.PI / 2),
    new T.MeshStandardMaterial({ map, roughness: 0.91 }),
  );
  strip.position.set(RUNWAY.offset, 0.4, 0);
  strip.receiveShadow = true;
  group.add(strip);
  const lamps = new T.InstancedMesh(
    new T.SphereGeometry(0.16, 8, 5),
    new T.MeshBasicMaterial(),
    46,
  );
  const m = new T.Matrix4();
  let i = 0;
  for (const side of [-1, 1])
    for (let j = -11; j <= 11; j++) {
      lamps.setMatrixAt(
        i,
        m.makeTranslation(RUNWAY.offset + side * (RUNWAY.width / 2 + 0.4), 0.56, j * 10),
      );
      lamps.setColorAt(i++, new T.Color(j === 11 ? 0x60ffba : j === -11 ? 0xff4415 : 0xffedb1));
    }
  group.add(lamps);
}
