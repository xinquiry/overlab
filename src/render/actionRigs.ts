import * as T from "three";
import { group, LabModels, setSampleFill, sampleProfile } from "./labModels.ts";
import type { DecantState } from "../engine/types.ts";

const smooth = T.MathUtils.smoothstep;
export const stockBottleHeight = 0.24;
// Measured from the base to the uncapped glass rim in the 151 mm export.
const lipHeight = stockBottleHeight * (0.1368 / 0.151);

// Deform one reusable strip of rings along a quadratic centreline. Both the
// hose and the glossy falling jet change endpoints every frame.
function flexibleTube(m: LabModels, parent: T.Group, paint: T.Material) {
  const sides = 10,
    steps = 18;
  const geo = new T.PlaneGeometry(1, 1, sides, steps);
  const vertices = geo.getAttribute("position") as T.BufferAttribute;
  vertices.setUsage(T.DynamicDrawUsage);
  const mesh = m.surface(parent, paint, geo);
  mesh.frustumCulled = false;
  const tangent = new T.Vector3(),
    normal = new T.Vector3(),
    binormal = new T.Vector3(),
    center = new T.Vector3(),
    point = new T.Vector3();
  function bend(start: T.Vector3, control: T.Vector3, end: T.Vector3, radius: number, taper = 0) {
    for (let j = 0; j <= steps; j++) {
      const t = j / steps,
        s = 1 - t;
      center
        .copy(start)
        .multiplyScalar(s * s)
        .addScaledVector(control, 2 * s * t)
        .addScaledVector(end, t * t);
      tangent
        .copy(control)
        .sub(start)
        .multiplyScalar(s)
        .addScaledVector(end, t)
        .addScaledVector(control, -t)
        .normalize();
      normal.set(0, 0, 1).cross(tangent).normalize();
      binormal.crossVectors(normal, tangent);
      const r = radius * (1 - taper * t);
      for (let i = 0; i <= sides; i++) {
        const angle = (i * Math.PI * 2) / sides;
        point
          .copy(center)
          .addScaledVector(normal, r * Math.cos(angle))
          .addScaledVector(binormal, r * Math.sin(angle));
        vertices.setXYZ(j * (sides + 1) + i, point.x, point.y, point.z);
      }
    }
    vertices.needsUpdate = true;
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
  }
  return { mesh, bend };
}

export interface SourceBottle {
  slot: T.Group;
  model: T.Group;
  cap?: T.Object3D;
}

export function returnBottle({ slot, model, cap }: SourceBottle) {
  if (model.parent !== slot) slot.add(model);
  model.position.setScalar(0);
  model.scale.setScalar(1);
  model.quaternion.identity();
  if (cap) cap.visible = true;
}

// Both rigs look down local +Z. The right hand is on local -X. Move a real
// station bottle between its tray and this socket, preserving the tray pose
// at both ends of the action.
export function decantRig(m: LabModels, parent: T.Group, firstPerson = false) {
  const root = group(parent);
  root.visible = false;
  const receiver = group(root);
  const glass = group(receiver);
  const height = firstPerson ? 0.252 : 0.28;
  glass.scale.setScalar(height / 0.159);
  m.flask(glass);
  const fluid = m.fluid(glass, "#83cbea", (y) =>
    Math.sqrt(Math.max(0, 0.049 ** 2 - (y - 0.052) ** 2)),
  );
  const paint = m.finish("pour" + root.id, {
    transparent: true,
    opacity: 0.93,
    roughness: 0.06,
    clearcoat: 1,
    emissiveIntensity: 0.36,
    depthWrite: false,
    side: T.DoubleSide,
  });
  const stream = flexibleTube(m, root, paint);
  stream.mesh.renderOrder = 1;
  const start = new T.Vector3(),
    end = new T.Vector3(),
    control = new T.Vector3();
  const handR = new T.Vector3(),
    handL = new T.Vector3();
  const rotation = new T.Quaternion(),
    axis = new T.Vector3(0, 0, 1);
  const vessel = group(receiver);
  function pose(decant: DecantState, bottle: SourceBottle, sample?: T.Group) {
    const { slot, model, cap } = bottle;
    const u = decant.elapsed / decant.duration;
    const lift = smooth(u, 0.035, 0.32) * (1 - smooth(u, 0.73, 0.99));
    const tilt = smooth(u, 0.14, 0.36) * (1 - smooth(u, 0.68, 0.875));
    const fill = smooth(u, 0.33, 0.76);
    const flow = smooth(u, 0.305, 0.38) * (1 - smooth(u, 0.69, 0.755));
    glass.visible = !sample;
    if (sample) {
      // Reuse the carried object, aligning its own mouth to the end of the jet.
      if (sample.parent !== vessel) vessel.add(sample);
      const mouth = sampleProfile(decant.item).mouth;
      const size = Math.min(0.9, height / mouth);
      vessel.scale.setScalar(size);
      vessel.position.y = height - size * mouth;
      sample.visible = true;
      setSampleFill(sample, fill, false);
    }
    root.visible = true;
    if (model.parent !== root) root.add(model);
    if (cap) cap.visible = tilt < 0.05;
    receiver.position.set(
      firstPerson ? 0.103 : 0.137,
      firstPerson ? -0.3 + 0.028 * lift : 0.035 + 0.036 * lift,
      firstPerson ? 0.57 : 0.464,
    );
    end.copy(receiver.position);
    end.y += height - 0.012;
    const scale = firstPerson ? 0.9 : 1;
    const angle = -1.99 * tilt;
    model.scale.setScalar(scale);
    rotation.setFromAxisAngle(axis, angle);
    // Position the lip just short of the flask centre. The stream leaves
    // with horizontal velocity and steepens under gravity.
    start.copy(end);
    start.x -= firstPerson ? 0.068 : 0.086;
    start.y += firstPerson ? 0.145 : 0.159;
    control.set(0, lipHeight * scale, 0).applyQuaternion(rotation);
    start.sub(control);
    if (firstPerson) {
      model.position.set(-0.26, -0.35, 0.535);
      model.quaternion.identity();
    } else {
      root.worldToLocal(slot.getWorldPosition(model.position));
      root
        .getWorldQuaternion(model.quaternion)
        .invert()
        .multiply(slot.getWorldQuaternion(rotation));
      rotation.setFromAxisAngle(axis, angle);
    }
    model.position.lerp(start, lift);
    model.position.y += Math.sin(lift * Math.PI) * 0.112;
    model.quaternion.slerp(rotation, lift);
    handR
      .set(0.032, 0.113, -0.053)
      .multiplyScalar(scale)
      .applyQuaternion(model.quaternion)
      .add(model.position);
    handL.copy(receiver.position);
    if (sample) {
      const profile = sampleProfile(decant.item);
      handL.x -= profile.grip[0] * vessel.scale.x;
      handL.y += vessel.position.y + profile.grip[1] * vessel.scale.y;
    } else {
      handL.x += height * 0.23;
      handL.y += height * 0.69;
    }
    fluid.tint(decant.color);
    fluid.fill(0.003, 0.003 + 0.066 * fill);
    stream.mesh.visible = flow > 0;
    if (flow > 0) {
      paint.color.set(decant.color);
      paint.emissive.copy(paint.color);
      start
        .set(0, lipHeight * scale, 0)
        .applyQuaternion(model.quaternion)
        .add(model.position);
      control.lerpVectors(start, end, 0.68);
      control.y = start.y - 0.012;
      stream.bend(start, control, end, flow * (firstPerson ? 0.005 : 0.006), 0.39);
    }
  }
  return { root, pose, handR, handL };
}

// The imported extinguisher is a single rigid shell. The carried version
// separates valve, squeeze lever, hose and horn so each grip can move freely.
export function extinguisherRig(m: LabModels, parent: T.Group, firstPerson = false) {
  const root = group(parent);
  root.visible = false;
  const red = m.finish("CO2 enamel", {
    color: "#ce241d",
    metalness: 0.26,
    roughness: 0.27,
    clearcoat: 0.9,
  });
  const rubber = m.finish("CO2 rubber", { color: "#18202a", roughness: 0.53 });
  const brass = m.finish("CO2 valve", { color: "#dfaa58", roughness: 0.28, metalness: 0.76 });
  const tank = group(root);
  m.lathe(tank, red, [
    [0, -0.52],
    [0.085, -0.52],
    [0.098, -0.504],
    [0.102, -0.487],
    [0.102, -0.162],
    [0.098, -0.141],
    [0.084, -0.119],
    [0.062, -0.101],
    [0.033, -0.092],
    [0.029, -0.071],
    [0, -0.071],
  ]);
  m.tube(tank, rubber, 0, -0.509, 0, 0.103, 0.034);
  m.tube(tank, rubber, 0, -0.196, 0, 0.103, 0.054);
  m.tube(tank, "#eeede3", 0, -0.317, 0, 0.1026, 0.141);
  m.tube(tank, "#152433", 0, -0.272, 0, 0.103, 0.024);
  for (let i = 0; i < 5; i++) m.tube(tank, "#6d777c", 0, -0.306 - i * 0.012, 0, 0.103, 0.004);
  m.tube(tank, brass, 0, -0.065, 0, 0.034, 0.059);
  m.tube(tank, m.steel, 0, -0.088, 0, 0.041, 0.012);
  m.box(tank, rubber, 0, -0.02, -0.05, 0.037, 0.026, 0.19, 0.009);
  m.box(tank, brass, 0, -0.012, 0.019, 0.05, 0.079, 0.054, 0.006);
  const gauge = group(tank, -0.039, -0.055, -0.02);
  gauge.rotation.set(-1.02, 0, -0.64);
  m.tube(gauge, m.steel, 0, 0, 0, 0.034, 0.023);
  m.tube(gauge, "#f8f5df", 0, 0.012, 0, 0.03, 0.004);
  m.ring(gauge, "#27aa62", 0, 0.015, 0, 0.024, 0.003);
  m.box(gauge, "#bd171a", 0, 0.017, -0.008, 0.003, 0.002, 0.03).rotation.y = -0.52;
  m.bake(tank);
  const lever = group(tank, 0, 0.007, 0.035);
  m.box(lever, red, 0, 0, -0.085, 0.039, 0.017, 0.196, 0.007);
  m.tube(lever, m.steel, 0, 0, 0, 0.008, 0.048).rotation.z = Math.PI / 2;
  const horn = group(root);
  const barrel = group(horn);
  barrel.rotation.x = Math.PI / 2;
  m.tube(barrel, rubber, 0, 0, 0, 0.024, 0.146);
  for (let i = 0; i < 8; i++) m.tube(barrel, "#313841", 0, -0.052 + i * 0.014, 0, 0.025, 0.005);
  m.tube(barrel, brass, 0, 0.085, 0, 0.019, 0.043);
  m.lathe(barrel, rubber, [
    [0, 0.094],
    [0.03, 0.094],
    [0.043, 0.114],
    [0.081, 0.293],
    [0.083, 0.321],
    [0.083, 0.334],
    [0.075, 0.334],
    [0.07, 0.299],
    [0.026, 0.115],
    [0, 0.115],
  ]);
  m.ring(barrel, "#36424b", 0, 0.331, 0, 0.08, 0.004);
  m.bake(horn);
  const hornTip = group(horn, 0, 0, 0.334);
  const hose = flexibleTube(m, root, rubber);
  const start = new T.Vector3(),
    end = new T.Vector3(),
    control = new T.Vector3(),
    axis = new T.Vector3(0, 0, 1);
  const handL = new T.Vector3(),
    handR = new T.Vector3();
  function pose(t: number, spraying: boolean, target?: T.Vector3) {
    root.visible = true;
    const kick = spraying ? 0.018 + 0.009 * Math.sin(t * 53) : 0;
    tank.position.set(
      firstPerson ? 0.194 : 0.214,
      firstPerson ? -0.113 : 0.196,
      firstPerson ? 0.49 : 0.374,
    );
    tank.rotation.z = 0.086 + kick;
    lever.rotation.x = spraying ? 0.047 : 0.269;
    horn.position.set(
      firstPerson ? -0.185 : -0.217,
      (firstPerson ? -0.171 : 0.306) + kick,
      (firstPerson ? 0.43 : 0.487) - kick,
    );
    if (target) root.worldToLocal(end.copy(target));
    else if (firstPerson) end.set(0, 0, 2.48);
    else end.set(-0.204, 0.054, 2);
    horn.quaternion.setFromUnitVectors(axis, end.sub(horn.position).normalize());
    handL.set(0.024, 0, -0.081).applyQuaternion(tank.quaternion).add(tank.position);
    handR.copy(horn.position);
    handR.x -= 0.028;
    start.set(-0.031, -0.067, 0.021).add(tank.position);
    end.set(0, 0, -0.07).applyQuaternion(horn.quaternion).add(horn.position);
    control.lerpVectors(start, end, 0.54);
    control.y -= firstPerson ? 0.34 : 0.72;
    control.z += 0.124;
    hose.bend(start, control, end, 0.013);
  }
  return { root, pose, handL, handR, hornTip };
}
