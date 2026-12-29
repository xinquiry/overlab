import * as T from "three";

// Retain Three's sprite projection and fog, but evaluate the plume in moving
// noise coordinates and reconstruct world position after billboard rotation.
export function plume(mat: T.SpriteMaterial, plumeData: T.Vector4, fire: T.Vector4) {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.plumeData = { value: plumeData };
    shader.uniforms.fireSource = { value: fire };
    shader.vertexShader =
      "varying vec3 puffWorld;\n" +
      shader.vertexShader.replace(
        "#include <fog_vertex>",
        `
      puffWorld = modelMatrix[3].xyz + vec3(rotatedPosition,0.) * mat3(viewMatrix);
      #include <fog_vertex>
    `,
      );
    shader.fragmentShader =
      `
      varying vec3 puffWorld;
      uniform vec4 plumeData, fireSource;
      float hash21(vec2 p) {
        vec3 p3=fract(vec3(p.xyx)*.1031);
        p3+=dot(p3,p3.yzx+33.33);
        return fract((p3.x+p3.y)*p3.z);
      }
      float valueNoise(vec2 p) {
        vec2 i=floor(p),f=fract(p);
        f=f*f*(3.-2.*f);
        return mix(mix(hash21(i),hash21(i+vec2(1,0)),f.x),
                   mix(hash21(i+vec2(0,1)),hash21(i+1.),f.x),f.y);
      }
      float fbm(vec2 p){
        mat2 twist=mat2(1.6,-1.2,1.2,1.6);
        return .57*valueNoise(p)+.29*valueNoise(twist*p)+.14*valueNoise(twist*twist*p);
      }
    ` +
      shader.fragmentShader.replace(
        "#include <map_fragment>",
        `
      if(plumeData.z>0.) {
        float flame=plumeData.z-1.;
        vec2 p=vMapUv*vec2(4.,3.)+vec2(plumeData.y,-plumeData.x*(1.1+3.9*flame));
        float n=fbm(p);
        vec2 coord=vMapUv+vec2(n-.5,valueNoise(p+8.)-.5)*(.19+.24*flame*vMapUv.y);
        vec4 texel=texture2D(map,coord);
        float rim=smoothstep(.0,.13,min(.5-abs(vMapUv.x-.5),.5-abs(vMapUv.y-.5)));
        float soft=smoothstep(0.,.13,puffWorld.y-plumeData.w);
        diffuseColor.a*=texel.a*soft*rim*smoothstep(.13,.5,n+texel.a*.21);
        diffuseColor.rgb*=texel.rgb;
        if(flame>.5) {
          diffuseColor.rgb*=1.65+1.1*n;
        } else {
          vec3 delta=fireSource.xyz-puffWorld;
          float wrap=fireSource.w/(1.+dot(delta,delta)*2.);
          vec2 xy=vMapUv*2.-1.;
          vec3 billow=vec3(xy,sqrt(max(0.,1.-dot(xy,xy))))*mat3(viewMatrix);
          float sky=.5+.5*dot(billow,normalize(vec3(-.6,1.,-.45)));
          float facing=.5+.5*dot(billow,delta/max(.01,length(delta)));
          diffuseColor.rgb*=.62+.38*n+.29*sky;
          diffuseColor.rgb+=vec3(1.,.28,.045)*wrap*(.34+.66*facing);
        }
      } else {
        diffuseColor*=texture2D(map,vMapUv);
      }
    `,
      );
  };
}

// Two vertices per sample on a midpoint-displaced 3D centreline. Extrude in
// view space so even an edge-on arc keeps a luminous, sub-centimetre core.
export class Bolt {
  private readonly points = Array.from({ length: 17 }, () => new T.Vector3());
  private readonly geometry = new T.PlaneGeometry(1, 1, 1, 16);
  private readonly axis = new T.BufferAttribute(new Float32Array(34 * 3), 3);
  private readonly material = new T.ShaderMaterial({
    uniforms: { tint: { value: new T.Color() }, power: { value: 1 } },
    blending: T.AdditiveBlending,
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    forceSinglePass: true,
    vertexShader: `
      attribute vec3 axis;
      varying float across;
      void main(){
        vec4 p=modelViewMatrix*vec4(position,1.);
        vec2 t=(mat3(modelViewMatrix)*axis).xy;
        across=uv.x*2.-1.;
        p.xy += vec2(-t.y,t.x)/max(length(t),.00001)*across*.014;
        gl_Position=projectionMatrix*p;
      }`,
    fragmentShader: `
      uniform vec3 tint;
      uniform float power;
      varying float across;
      void main(){
        float a=abs(across);
        gl_FragColor=vec4(tint*2.+vec3(4.,4.3,5.)*exp(-a*a*16.),power*(1.-a));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  readonly mesh = new T.Mesh(this.geometry, this.material);
  private life = 0;
  constructor() {
    this.geometry.setAttribute("axis", this.axis);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = 5;
  }
  strike(x: number, y: number, z: number, tint: T.Color) {
    this.mesh.position.set(x, y, z);
    this.mesh.visible = true;
    this.life = 0.115;
    this.material.uniforms.tint!.value.copy(tint);
    const a = Math.random() * Math.PI * 2;
    const points = this.points;
    points[16]!.set(0.21 * Math.cos(a), Math.random() * 0.32 - 0.08, 0.21 * Math.sin(a));
    for (let step = 8; step >= 1; step /= 2)
      for (let i = step; i < 16; i += 2 * step) {
        const spread = step * 0.019;
        const p = points[i]!.lerpVectors(points[i - step]!, points[i + step]!, 0.5);
        p.set(
          p.x + spread * (Math.random() - 0.5),
          p.y + spread * (Math.random() - 0.5),
          p.z + spread * (Math.random() - 0.5),
        );
      }
    const pos = this.geometry.getAttribute("position");
    for (let i = 0; i < points.length; i++) {
      const p = points[i]!;
      const b = points[Math.min(i + 1, 16)]!,
        a = points[Math.max(0, i - 1)]!;
      for (let j = 2 * i; j < 2 * i + 2; j++) {
        pos.setXYZ(j, p.x, p.y, p.z);
        this.axis.setXYZ(j, b.x - a.x, b.y - a.y, b.z - a.z);
      }
    }
    pos.needsUpdate = this.axis.needsUpdate = true;
  }
  update(dt: number) {
    if (!this.mesh.visible) return;
    this.life -= dt;
    this.mesh.visible = this.life > 0;
    this.material.uniforms.power!.value = Math.min(1, this.life * 18);
  }
  dispose() {
    this.mesh.removeFromParent();
    this.geometry.dispose();
    this.material.dispose();
  }
}
