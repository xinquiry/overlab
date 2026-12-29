import * as T from "three";

// Radiance is linear. Capture from instrument height so the windows, worktops
// and ceiling strips form distinct bands on convex glass and brushed steel.
export function buildArchitecturalEnvironment(renderer: T.WebGLRenderer) {
  const studio = new T.Scene();
  studio.background = new T.Color("#374356");
  const generator = new T.PMREMGenerator(renderer);
  const box = new T.BoxGeometry();
  const finishes: T.MeshBasicMaterial[] = [];
  function panel(
    color: string,
    strength: number,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
  ) {
    const material = new T.MeshBasicMaterial({
      color: new T.Color(color).multiplyScalar(strength),
    });
    finishes.push(material);
    const mesh = new T.Mesh(box, material);
    mesh.position.set(x, y, z);
    mesh.scale.set(w, h, d);
    studio.add(mesh);
  }
  panel("#fff2d2", 0.21, 0, -1.65, 0, 16, 0.1, 11);
  panel("#e1e9f1", 0.23, 0, 2.6, 0, 16, 0.1, 11);
  panel("#a2b2bf", 0.23, 0, 0.5, 5.4, 16, 5, 0.1);
  for (const side of [-1, 1]) {
    panel("#cbd7de", 0.28, side * 7.6, 0.5, 0, 0.1, 5, 11);
    panel("#23313d", 0.65, side * 5.6, -1, 0, 2, 0.85, 9);
    panel("#232c38", 0.6, 0, -1, side * 3.7, 14, 0.88, 1.6);
  }
  for (let i = -4; i <= 4; i++) {
    panel("#d6edff", i === -2 ? 6 : 2.75, i * 1.69, 0.91, -5.3, 1.59, 2.07, 0.1);
  }
  for (const x of [-3.6, 0, 3.6])
    for (const z of [-2.2, 1.6])
      for (const offset of [-0.19, 0.19])
        panel("#f2faff", 4.7, x, 2.46, z + offset, 1.5, 0.04, 0.27);
  try {
    return generator.fromScene(studio, 0, 0.05, 30);
  } finally {
    generator.dispose();
    box.dispose();
    for (const finish of finishes) finish.dispose();
  }
}

// Keep the light layout stable without evaluating the full physical BRDF
// for every idle fire, flash and beacon. Branch on uniform colour before
// the expensive attenuation/shadow work, leaving Three's unrolling intact.
const directLights = T.ShaderChunk.lights_fragment_begin.replace(
  /((pointLight|spotLight) = \w+\[ i \];)([\s\S]*?RE_Direct\( directLight,[^;]+;)/g,
  "$1\nif ($2.color != vec3(0.0)) {\n$3\n}",
);
const authored = new WeakMap<T.Material, boolean>();
export function hasAuthoredShader(mat: T.Material) {
  return authored.get(mat) ?? Object.prototype.hasOwnProperty.call(mat, "onBeforeCompile");
}
function skipDormantLights(mat: T.MeshStandardMaterial) {
  if (authored.has(mat)) return;
  authored.set(mat, hasAuthoredShader(mat));
  const compile = mat.onBeforeCompile.bind(mat);
  const key = mat.customProgramCacheKey();
  mat.customProgramCacheKey = () => "active-lights:" + key;
  mat.onBeforeCompile = function (shader, renderer) {
    compile(shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <lights_fragment_begin>",
      directLights,
    );
  };
}

// Three r180 substitutes scene.environmentIntensity when envMap is absent.
// Bind only boosted finishes, leaving ordinary surfaces on the scene probe.
export function bindReflections(root: T.Object3D, environment: T.Texture | null) {
  root.traverse((obj) => {
    if (!(obj instanceof T.Mesh)) return;
    const materials = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of materials) {
      if (!(mat instanceof T.MeshStandardMaterial)) continue;
      if (environment) skipDormantLights(mat);
      if (mat.metalness >= 0.7 && mat.envMapIntensity === 1) mat.envMapIntensity = 1.45;
      if (mat.envMapIntensity !== 1 && (!mat.envMap || mat.envMap.isRenderTargetTexture))
        mat.envMap = environment;
    }
  });
}
