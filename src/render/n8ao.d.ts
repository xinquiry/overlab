declare module "n8ao" {
  import { Pass } from "postprocessing";
  import type { Camera, Scene, Color } from "three";

  export class N8AOPostPass extends Pass {
    constructor(scene: Scene, camera: Camera, width: number, height: number);
    configuration: {
      aoSamples: number;
      halfRes: boolean;
      aoRadius: number;
      distanceFalloff: number;
      intensity: number;
      denoiseSamples: number;
      denoiseRadius: number;
      color: Color;
      gammaCorrection: boolean;
      transparencyAware: boolean;
    };
    autoDetectTransparency: boolean;
    depthMipAtlas: DisposableResource;
    depthDownsampleQuad?: DisposableResource;
    effectShaderQuad: DisposableResource & { material: import("three").ShaderMaterial };
    poissonBlurQuad: { material: import("three").ShaderMaterial };
    standardDenoiseMaterial: import("three").ShaderMaterial;
    samples: import("three").Vector3[];
    samplesDenoise: import("three").Vector2[];
    configureAOPass(depth?: number, ortho?: boolean): void;
    configureDenoisePass(depth?: number, ortho?: boolean): void;
    copyQuad: DisposableResource;
    accumulationQuad: DisposableResource;
  }
  interface DisposableResource {
    dispose(): void;
  }
}
