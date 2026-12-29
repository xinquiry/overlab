import * as T from "three";
import {
  BlendFunction,
  BloomEffect,
  EffectComposer,
  EffectPass,
  RenderPass,
  SMAAEffect,
  SMAAPreset,
  ToneMappingEffect,
  ToneMappingMode,
  VignetteEffect,
} from "postprocessing";
import { N8AOPostPass } from "n8ao";

// n8ao 2.1.2 inherits Pass.dispose(), which only visits top-level materials,
// textures, targets and passes. Its triangle wrappers and depth atlas own
// additional GPU allocations. The denoise and composite materials are
// already top-level properties, and all triangles share one geometry.
class ArchitecturalAO extends N8AOPostPass {
  // In n8ao 2.1.2 sample counts are compile-time constants. Cache both
  // kernels before the first draw. The camera, depth mode and half-resolution
  // layout stay fixed for the lifetime of this pass.
  private presets?: ReturnType<ArchitecturalAO["kernels"]>[];
  private kernels() {
    return {
      ao: this.effectShaderQuad.material,
      blur: this.standardDenoiseMaterial,
      samples: this.samples,
      disk: this.samplesDenoise,
    };
  }
  prepareKernels() {
    const full = this.kernels();
    // n8ao disposes the previous materials when sample counts change.
    // Give it uncompiled placeholders while it builds the second preset.
    this.effectShaderQuad.material = new T.ShaderMaterial();
    this.standardDenoiseMaterial = new T.ShaderMaterial();
    this.reduce(true);
    this.presets = [full, this.kernels()];
    this.reduce(false);
  }
  reduce(low: boolean) {
    this.configuration.aoSamples = low ? 8 : 16;
    this.configuration.denoiseSamples = low ? 2 : 4;
  }
  override configureAOPass(depth?: number, ortho?: boolean) {
    if (!this.presets) return super.configureAOPass(depth, ortho);
    const kernel = this.presets[this.configuration.aoSamples === 8 ? 1 : 0]!;
    this.effectShaderQuad.material = kernel.ao;
    this.samples = kernel.samples;
  }
  override configureDenoisePass(depth?: number, ortho?: boolean) {
    if (!this.presets) return super.configureDenoisePass(depth, ortho);
    const kernel = this.presets[this.configuration.denoiseSamples === 2 ? 1 : 0]!;
    this.poissonBlurQuad.material = this.standardDenoiseMaterial = kernel.blur;
    this.samplesDenoise = kernel.disk;
  }

  override dispose() {
    if (this.presets)
      for (const kernel of this.presets) {
        if (kernel.ao !== this.effectShaderQuad.material) kernel.ao.dispose();
        if (kernel.blur !== this.standardDenoiseMaterial) kernel.blur.dispose();
      }
    this.depthMipAtlas.dispose();
    this.depthDownsampleQuad?.dispose();
    this.effectShaderQuad.dispose();
    this.copyQuad.dispose();
    this.accumulationQuad.dispose();
    super.dispose();
  }
}

export class PostPipeline {
  private composer?: EffectComposer;
  private vignette?: VignetteEffect;
  private ao?: ArchitecturalAO;
  private frameTime = 1 / 60;
  private sustained = 0;
  private reduced = false;
  private warmed = false;

  get sceneTarget() {
    return this.composer?.inputBuffer ?? null;
  }

  reset() {
    this.sustained = 0;
    this.frameTime = 1 / 60;
    if (this.vignette) this.vignette.darkness = 0.28;
  }

  private adapt(dt: number) {
    if (!this.ao || dt <= 0 || dt > 0.1) return;
    this.frameTime = T.MathUtils.damp(this.frameTime, dt, 3, dt);
    const change = this.reduced ? this.frameTime < 0.014 : this.frameTime > 0.024;
    this.sustained = change ? this.sustained + dt : 0;
    if (this.sustained >= (this.reduced ? 4 : 2.5)) {
      this.sustained = 0;
      this.reduced = !this.reduced;
      this.ao.reduce(this.reduced);
    }
  }

  constructor(
    private readonly renderer: T.WebGLRenderer,
    private readonly scene: T.Scene,
    private readonly camera: T.PerspectiveCamera,
  ) {
    try {
      if (!renderer.extensions?.has("EXT_color_buffer_float")) {
        this.fallback();
        return;
      }
      renderer.toneMapping = T.NoToneMapping;
      const composer = (this.composer = new EffectComposer(renderer, {
        frameBufferType: T.HalfFloatType,
        multisampling: 0,
      }));
      composer.addPass(new RenderPass(scene, camera));
      const size = renderer.getDrawingBufferSize(new T.Vector2());
      const ao = new ArchitecturalAO(scene, camera, size.width, size.height);
      composer.addPass(ao);
      // Use opaque depth. Separate transparency buffers would render the
      // glass, smoke, and lighting twice more per frame.
      ao.autoDetectTransparency = false;
      Object.assign(ao.configuration, {
        transparencyAware: false,
        gammaCorrection: false,
        halfRes: true,
        aoRadius: 0.62,
        distanceFalloff: 0.9,
        intensity: 2.1,
        denoiseSamples: 4,
        denoiseRadius: 10,
        color: new T.Color("#18212d"),
      });
      ao.prepareKernels();
      this.ao = ao;
      const bloom = new BloomEffect({
        blendFunction: BlendFunction.ADD,
        mipmapBlur: true,
        luminanceThreshold: 1.48,
        luminanceSmoothing: 0.26,
        intensity: 0.29,
        radius: 0.52,
      });
      this.vignette = new VignetteEffect({ offset: 0.36, darkness: 0.28 });
      composer.addPass(
        new EffectPass(
          camera,
          bloom,
          this.vignette,
          new ToneMappingEffect({ mode: ToneMappingMode.AGX }),
          new SMAAEffect({ preset: SMAAPreset.MEDIUM }),
        ),
      );
    } catch (error) {
      this.fallback(error);
    }
  }

  resize(width: number, height: number) {
    try {
      this.composer?.setSize(width, height, false);
    } catch (error) {
      this.fallback(error);
    }
  }

  render(dt: number, alert: number) {
    if (this.composer && this.vignette) {
      try {
        if (!this.warmed && this.ao) {
          this.ao.reduce(true);
          this.composer.render(0);
          this.ao.reduce(false);
          this.warmed = true;
        }
        this.adapt(dt);
        this.vignette.darkness = T.MathUtils.damp(
          this.vignette.darkness,
          0.28 + 0.065 * Math.max(0, alert - 3),
          3,
          dt,
        );
        this.composer.render(dt);
        return;
      } catch (error) {
        this.fallback(error);
      }
    }
    this.renderer.render(this.scene, this.camera);
  }

  private fallback(error?: unknown) {
    if (error) console.warn("HDR postprocessing unavailable, using direct AgX", error);
    this.dispose();
    this.renderer.setRenderTarget?.(null);
    this.renderer.toneMapping = T.AgXToneMapping;
  }

  dispose() {
    this.composer?.dispose();
    this.composer = undefined;
    this.ao = undefined;
    this.vignette = undefined;
    this.renderer.autoClear = true;
  }
}
