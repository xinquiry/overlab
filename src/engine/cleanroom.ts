import { distance, floorToStage } from "./navigation.ts";
import type { PlayerInputFrame, PlayerState, SimEvent, Vec2, WorldState } from "./types.ts";

function spillDew(world: WorldState, player: PlayerState, events: SimEvent[]): void {
  player.hand = "";
  world.hazardsTriggered++;
  world.streak = 0;
  // Target the dew dispenser to reuse the extinguisher's route to a spill.
  const color = "#f562a0";
  world.spills.push({
    id: ++world.spillSeq,
    stationId: "drop",
    x: player.x,
    y: player.y,
    radius: 0.95,
    color,
    remaining: 18,
  });
  const { x, y } = floorToStage(player);
  const text = "彩露打翻，地面湿滑！拿灭火器后点彩露清理";
  world.message = { text, tone: "warn", until: world.elapsed + 3 };
  events.push(
    { type: "sound", sfx: "drop" },
    { type: "burst", x, y, color, count: 18 },
    { type: "message", text, tone: "warn", duration: 3 },
  );
}

export function updateCleanroomPlayer(
  world: WorldState,
  player: PlayerState,
  input: PlayerInputFrame,
  dt: number,
  events: SimEvent[],
): boolean {
  if (player.shower) {
    player.shower -= dt;
    if (player.shower < 1e-8) player.shower = 0;
    player.walk = 0;
    return true;
  }
  const startingDash = input.dashPressed && player.dashCd <= 0;
  if (startingDash && player.hand === "drop") spillDew(world, player, events);

  // Inertia only affects manual control. Click routes need to stop at their docks.
  if (
    startingDash ||
    player.dash > 0 ||
    player.route.length > 0 ||
    !world.spills.some((spill) => distance(player, spill) <= spill.radius)
  ) {
    player.slip = undefined;
  } else {
    const carry = Math.exp(-7 * dt);
    const x = input.moveX + carry * ((player.slip?.x ?? input.moveX) - input.moveX);
    const y = input.moveY + carry * ((player.slip?.y ?? input.moveY) - input.moveY);
    player.slip = Math.hypot(x, y) > 0.01 ? { x, y } : undefined;
  }
  return false;
}

export function crossAirShower(player: PlayerState, prev: Vec2, events: SimEvent[]): void {
  // The opening is the only route across x = 0. Starting on the line means
  // the shower has already run, even if the player changes direction.
  if (prev.x === 0 || prev.x * player.x > 0) return;
  player.y = prev.y + (player.y - prev.y) * (prev.x / (prev.x - player.x));
  player.x = 0;
  player.shower = 0.8;
  player.dash = 0;
  player.slip = undefined;
  const { x, y } = floorToStage(player);
  events.push(
    { type: "burst", x, y: y - 35, color: "#cefcff", count: 18 },
    { type: "floatText", x, y: y - 80, text: "风淋 0.8 秒", color: "#cefcff" },
    { type: "sound", sfx: "extinguish" },
  );
}
