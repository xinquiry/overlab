import * as T from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { borosilicate } from "./labModels.ts";
import { retain } from "./sharedResources.ts";

// Filter grain toward the mean below a pixel, especially in free orbit.
export function microFinish(mat: T.MeshStandardMaterial, brushed: boolean) {
  mat.userData.microFinish = brushed ? "brushed" : "satin";
  mat.customProgramCacheKey = () => mat.userData.microFinish;
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader =
      "varying vec3 finishPoint;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nfinishPoint=position;",
      );
    shader.fragmentShader =
      "varying vec3 finishPoint;\n" +
      shader.fragmentShader.replace(
        "#include <roughnessmap_fragment>",
        `
      #include <roughnessmap_fragment>
      vec3 grainPoint = finishPoint * ${brushed ? "vec3(32.,620.,37.)" : "vec3(430.)"};
      vec3 grainCell = floor(grainPoint);
      float grain = fract(sin(dot(grainCell,vec3(17.93,92.71,51.03)))*3765.63)-0.5;
      roughnessFactor += grain * ${brushed ? "0.16" : "0.095"} * (1.-smoothstep(.55,3.2,length(fwidth(grainPoint))));
    `,
      );
  };
}

const loader = new GLTFLoader();
const templates = new Map<string, Promise<T.Group>>();

// The pending promise is also the cache entry. Preloads, room mounts and
// nested sample racks all join the same decode, including across a switch.
export function loadGlbTemplate(file: string): Promise<T.Group> {
  const existing = templates.get(file);
  if (existing) return existing;
  const source = loader
    .loadAsync(`${import.meta.env.BASE_URL}models/${file}`)
    .then((gltf) => {
      const finishes = new Map<T.Material, T.Material>();
      gltf.scene.traverse((obj) => {
        if (!(obj instanceof T.Mesh)) return;
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        retain(obj.geometry);
        const upgraded = mats.map((mat) => {
          const cached = finishes.get(mat);
          if (cached) return cached;

          if (!(mat instanceof T.MeshStandardMaterial)) return mat;
          const name = mat.name.toLowerCase();
          // Even partially transmissive imported finishes opt the entire
          // frame into Three's refraction pass unless explicitly disabled.
          if (mat instanceof T.MeshPhysicalMaterial) {
            mat.transmission = 0;
            // The HEPA liner and worktop have no UVs or tangent basis. Three's
            // anisotropic BRDF would divide by zero and poison the HDR bloom.
            if (!obj.geometry.hasAttribute("tangent") && !obj.geometry.hasAttribute("uv"))
              mat.anisotropy = 0;
          }
          const isGlass =
            mat.transparent ||
            name.includes("glass") ||
            name.includes("boron") ||
            name.includes("borosilicate") ||
            name.includes("quartz");
          if (isGlass) {
            const glassMat = name.includes("amber")
              ? borosilicate("#b67243", 0.52, 0.11)
              : name.includes("smoked")
                ? borosilicate("#374551", 0.46)
                : name.includes("frosted")
                  ? borosilicate("#dae7e4", 0.46, 0.4)
                  : borosilicate();
            glassMat.vertexColors = mat.vertexColors;
            finishes.set(mat, glassMat);

            return glassMat;
          }
          finishes.set(mat, mat);
          if (name.includes("pressed cork")) {
            // Blender's procedural bark pattern is not carried through glTF.
            // Sample the fragment in model space to keep the grain continuous
            // over the rolled rim, cut faces and bore without UV seams.
            mat.color.set("#b78352");
            mat.roughness = 0.86;
            mat.onBeforeCompile = (shader) => {
              shader.vertexShader =
                "varying vec3 corkPoint;\n" +
                shader.vertexShader.replace(
                  "#include <begin_vertex>",
                  "#include <begin_vertex>\n corkPoint=position*890.0;",
                );
              shader.fragmentShader =
                "varying vec3 corkPoint;\n" +
                shader.fragmentShader.replace(
                  "#include <color_fragment>",
                  `
                  #include <color_fragment>
                  vec3 cell = floor(corkPoint);
                  float fleck = fract(sin(dot(cell,vec3(17.9,46.3,8.2)))*3245.73);
                  diffuseColor.rgb *= mix(0.54+0.85*fleck,1.0,smoothstep(0.4,1.8,length(fwidth(corkPoint))));
                `,
                );
            };
          } else if (name.startsWith("prism")) {
            mat.color.lerp(new T.Color("#dff4ff"), 0.44);
            mat.transparent = true;
            mat.opacity = 0.79;
            mat.envMapIntensity = 2.1;
            mat.roughness = 0.084;
            mat.onBeforeCompile = (shader) => {
              // Model-space height is shared by both the full-size dish
              // and the smaller cluster growing in the evaporator.
              shader.vertexShader =
                "varying float prismHeight;\n" +
                shader.vertexShader.replace(
                  "#include <begin_vertex>",
                  "#include <begin_vertex>\n prismHeight=position.y;",
                );
              shader.fragmentShader =
                "varying float prismHeight;\n" +
                shader.fragmentShader.replace(
                  "#include <opaque_fragment>",
                  `
                    float frost = smoothstep(0.0,0.17,prismHeight);
                    float glint = pow(1.0-abs(dot(normal,normalize(vViewPosition))), 2.0);
                    outgoingLight *= mix(vec3(0.38,0.72,0.94),vec3(1.),frost);
                    outgoingLight += vec3(0.57,0.85,1.0)*(0.27*frost+0.75*glint);
                    diffuseColor.a+=0.2*glint;
                    #include <opaque_fragment>
                  `,
                );
            };
          } else if (/steel|stainless|nickel|aluminium|bronze/.test(name)) {
            mat.metalness = 0.91;
            mat.roughness = name.includes("brushed") ? 0.33 : 0.206;
            mat.envMapIntensity = 1.45;
            microFinish(mat, true);
          } else if (/segment|status led/.test(name)) {
            mat.emissive.copy(mat.color);
            mat.emissiveIntensity = 2.48;
          } else if (/enamel|coat|casting/.test(name)) {
            mat.roughness = 0.315;
            mat.metalness = 0.08;
            microFinish(mat, false);
          }
          return mat;
        });
        obj.material = Array.isArray(obj.material) ? upgraded : upgraded[0]!;
        for (const finish of upgraded) {
          retain(finish);
          for (const value of Object.values(finish)) if (value instanceof T.Texture) retain(value);
        }
        const isTransparent = upgraded.some((mm) => mm.transparent);
        if (isTransparent) obj.renderOrder = 2;
        obj.castShadow = !isTransparent;
        obj.receiveShadow = true;
      });

      return gltf.scene;
    })
    .catch((error: unknown) => {
      templates.delete(file);
      throw error;
    });
  templates.set(file, source);
  return source;
}
