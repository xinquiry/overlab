import * as T from "three";
import { getCharacter } from "../content/characters/index.ts";
import type { PlayerState } from "../engine/types.ts";
import { group, LabModels, setSampleFill, sampleProfile, sampleRack } from "./labModels.ts";
import { decantRig, extinguisherRig, type SourceBottle } from "./actionRigs.ts";
import { elbowToPalm, elbowToWrist, forearm, vaultPulse } from "./researcher.ts";

const smooth = T.MathUtils.smoothstep;

// Same cuff, articulated wrist and finger geometry as the player rig. Scale
// about the lens to keep the hands clear of counters at close range.
export function viewmodel(m: LabModels, camera: T.PerspectiveCamera, items: string[]) {
  const root = group(camera);
  root.rotation.y = Math.PI;
  root.visible = false;
  const hands = group(root);
  const accent = m.finish("sterile cuff", { color: "#137eac", roughness: 0.39 });
  const arms = [-1, 1].map((s) => forearm(m, hands, s, accent, "#217993"));
  for (const { elbow } of arms) {
    // Continue the sleeve beyond the elbow during a high reach.
    m.lathe(elbow, "#e9eeed", [
      [0.061, -0.022],
      [0.067, -0.009],
      [0.069, 0.016],
      [0.065, 0.035],
      [0.074, 0.066],
      [0.081, 0.344],
    ]);
  }
  const tool = extinguisherRig(m, hands, true);
  const decanter = decantRig(m, hands, true);
  const load = group(hands);
  const samples = sampleRack(
    m,
    load,
    items.filter((id) => id !== "extinguisher"),
  );
  const down = new T.Vector3(0, -1, 0),
    grip = new T.Vector3(),
    dir = new T.Vector3();
  const nozzle = new T.Vector3();
  let turn = 0,
    phase = 0,
    walk = 0,
    rest = 1,
    freeHand = 0,
    characterId = "";
  let activeSample: T.Group | undefined;
  function reset() {
    turn = phase = walk = freeHand = 0;
    root.position.y = 0;
    rest = 1;
    root.visible = false;
  }
  function update(
    p: PlayerState,
    t: number,
    dt: number,
    yawRate: number,
    spraying: boolean,
    bottle: SourceBottle | null,
  ) {
    root.visible = true;
    if (characterId !== p.characterId) {
      characterId = p.characterId;
      accent.color.set(getCharacter(characterId).accentColor);
      accent.emissive.copy(accent.color);
      accent.emissiveIntensity = 0.28;
    }
    const scalar = 0.36 * Math.min(1, camera.aspect / 0.91);
    root.scale.set(scalar, 0.36, 0.36);
    // Apply lag in camera space so the hand rig's scale doesn't shrink it.
    const lag = T.MathUtils.clamp(-p.vz * 0.007, -0.035, 0.035);
    root.position.y = T.MathUtils.damp(
      root.position.y,
      lag + 0.024 * vaultPulse(p.climbing, p.climbDuration || 0.22),
      22,
      dt,
    );
    turn = T.MathUtils.damp(turn, T.MathUtils.clamp(yawRate, -4, 4), 9, dt);
    walk = T.MathUtils.damp(
      walk,
      p.slipTimer ? 0 : Math.min(1, Math.hypot(p.vx, p.vy) / 3.2),
      13,
      dt,
    );
    phase = (phase + dt * walk * (p.dash ? 20 : 13)) % (2 * Math.PI);
    const sway = walk * Math.sin(phase);
    const breath = 0.006 * Math.sin(t * 2.65);
    const kick = spraying ? 0.012 + 0.008 * Math.sin(t * 52) : 0;
    // Move the load and both wrists together throughout the reach. Start
    // lifting during the pickup flight, before showHandAt reveals the sample.
    const reaching = p.hand || p.decanting || spraying || p.slipTimer;
    rest = T.MathUtils.damp(rest, reaching ? 0 : 1, reaching ? 16 : 10, dt);
    hands.position.set(
      0.01 * sway - 0.004 * turn,
      breath * 0.5 - 0.2 * rest + 0.007 * walk * Math.cos(phase * 2) + kick,
      -kick,
    );
    hands.rotation.z = 0.015 * sway + 0.008 * turn;
    const fall = p.slipTimer > 0;
    const u = 1 - p.slipTimer / 1.05;
    const flail = fall ? smooth(u, 0, 0.21) * (1 - smooth(u, 0.41, 0.75)) : 0;
    const brace = fall ? smooth(u, 0.45, 0.76) * (1 - smooth(u, 0.86, 1)) : 0;
    const pouring = !fall && p.decanting && bottle;
    const holding = !fall && !pouring && p.hand && t >= p.showHandAt;
    tool.root.visible = decanter.root.visible = false;
    if (activeSample) activeSample.visible = false;
    activeSample = undefined;
    const sample = holding ? samples.get(p.hand) : undefined;
    const profile = sampleProfile(p.hand);
    const scoop = profile.style === "scoop";
    const support = profile.twoHanded;
    // A single vial only needs the right hand. Relax the free wrist while
    // keeping both hands ready for a catch or a two-handed grip.
    freeHand = T.MathUtils.damp(freeHand, sample && !support ? 1 : 0, 14, dt);
    if (pouring && p.decanting) {
      activeSample = sampleProfile(p.decanting.item).flask
        ? undefined
        : samples.get(p.decanting.item);
      decanter.pose(p.decanting, pouring, activeSample);
    } else if (holding && p.hand === "extinguisher") {
      tool.pose(t, spraying);
    } else if (sample) {
      activeSample = sample;
      if (sample.parent !== load) {
        load.add(sample);
        setSampleFill(sample, 1, true);
      }
      sample.visible = true;
      const low = profile.style === "plate" || profile.style === "block" || scoop;
      // Keep both sides of a dish, plate or hot billet supported.
      load.position.set(
        support ? 0 : scoop ? -0.116 : -0.182,
        low ? -0.208 : -0.287,
        scoop ? 0.664 : 0.6,
      );
      load.rotation.set(
        (low ? -0.17 : -0.064) + 0.043 * sway,
        profile.carryYaw ?? (p.hand === "solvent_org" ? -0.22 : 0),
        0.055 * turn + 0.047 * sway,
      );
      const fluid = sample.userData.solution as ReturnType<LabModels["fluid"]> | undefined;
      if (fluid) {
        fluid.mesh.quaternion.copy(load.quaternion).invert();
        fluid.mesh.rotateZ(-0.037 * turn + 0.055 * sway);
        fluid.mesh.rotateX(0.035 * walk * Math.cos(phase));
      }
    }
    for (const { elbow, palm, fingers, s, hold, relax } of arms) {
      let closed = 0.17;
      const right = s < 0;
      const action = pouring ? decanter : tool;
      const toolGrip = right ? action.handR : action.handL;
      const frame = action.root.visible ? toolGrip.frame : load;
      const pose = action.root.visible
        ? toolGrip.pose
        : sample && (right || support)
          ? right
            ? profile.right
            : profile.left
          : undefined;
      if (pose) {
        hands.worldToLocal(frame.localToWorld(grip.copy(pose.wrist)));
      } else {
        relax();
        grip.set(
          s * (0.251 + 0.089 * rest + 0.077 * flail - 0.08 * brace),
          -0.219 + 0.37 * flail - 0.067 * brace + s * (0.029 * sway - 0.018 * rest),
          0.446 + 0.05 * s * sway + 0.097 * brace,
        );
        if (!right) {
          grip.x += 0.065 * freeHand;
          grip.y -= 0.124 * freeHand;
          closed += 0.32 * freeHand;
        }
        if (fall) grip.y += 0.055 * Math.sin(t * 19 + s) * flail;
      }
      // Anchor the palm to the grip and solve back to the cuff, keeping the
      // elbow below and outside the picture even during the upward flail.
      dir.set(grip.x - s * 0.39, grip.y + 0.404, grip.z - 0.109).normalize();
      elbow.quaternion.setFromUnitVectors(down, dir);
      elbow.position.copy(grip).addScaledVector(dir, pose ? -elbowToWrist : -elbowToPalm);
      if (pose) {
        hold(frame, pose);
        continue;
      }
      palm.rotation.set(
        0.18 + 0.51 * brace + 0.36 * rest,
        s * (0.43 + 0.37 * flail),
        -s * (0.109 + rest * 0.27),
      );
      fingers.rotation.z = -s * (closed - 0.23 * flail);
    }
    if (tool.root.visible && spraying) return tool.hornTip.getWorldPosition(nozzle);
  }
  return { root, update, reset };
}
