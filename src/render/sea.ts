import * as T from "three";
import { CAMPUS_IMAGES } from "../content/assets.ts";

import { COAST_SIZE } from "./archipelago.ts";

const atmosphere = `
uniform sampler2D clouds;
const vec3 haze=vec3(0.63,0.74,0.82);
vec3 skyColor(vec3 dir){
  float u=atan(dir.x,-dir.z)/6.2831853;
  float v=max(0.,dir.y);
  vec3 cloud=texture2D(clouds,vec2(0.78+u*2.0,0.055+v*1.48)).rgb;
  cloud=mix(cloud,vec3(0.055,0.19,0.35),smoothstep(0.5,0.86,v));
  return mix(haze,cloud,smoothstep(-0.04,0.115,dir.y));
}`;
const vertexShader = `
varying vec3 vPosition;
void main(){
  vec4 p=modelMatrix*vec4(position,1.0);
  vPosition=p.xyz;
  gl_Position=projectionMatrix*viewMatrix*p;
}`;
export function buildSea(scene: T.Scene, shallows: T.DataTexture) {
  const skyMap = new T.TextureLoader().load(CAMPUS_IMAGES.sky);
  skyMap.colorSpace = T.SRGBColorSpace;
  skyMap.wrapS = T.MirroredRepeatWrapping;
  const clouds = { value: skyMap };
  const sky = new T.Mesh(
    new T.SphereGeometry(4500, 48, 32),
    new T.ShaderMaterial({
      side: T.BackSide,
      depthWrite: false,
      uniforms: { clouds },
      vertexShader,
      fragmentShader: `
    varying vec3 vPosition;
    ${atmosphere}
    void main(){
      gl_FragColor=vec4(skyColor(normalize(vPosition-cameraPosition)),1.0);
      #include <colorspace_fragment>
    }`,
    }),
  );
  sky.renderOrder = -1;
  scene.add(sky);
  const data = new Uint8Array(256 * 256);
  for (let i = 0; i < data.length; i++) data[i] = Math.floor(255 * Math.random());
  const grain = new T.DataTexture(data, 256, 256, T.RedFormat);
  grain.wrapS = grain.wrapT = T.RepeatWrapping;
  grain.magFilter = T.LinearFilter;
  grain.minFilter = T.LinearMipmapLinearFilter;
  grain.generateMipmaps = true;
  grain.needsUpdate = true;
  const time = { value: 0 };
  const sea = new T.Mesh(
    new T.PlaneGeometry(8200, 8200).rotateX(-Math.PI / 2),
    new T.ShaderMaterial({
      uniforms: { clouds, shallows: { value: shallows }, grain: { value: grain }, time },
      vertexShader,
      fragmentShader: `
    varying vec3 vPosition;
    uniform float time;
    uniform sampler2D grain;
    uniform sampler2D shallows;
    ${atmosphere}
    vec2 swell(vec2 p){
      vec2 dir=vec2(time*0.0011,time*0.00052);
      float a=texture2D(grain,p*vec2(0.00036,0.0008)+dir*0.24).r;
      float b=texture2D(grain,p*vec2(0.002,0.005)-dir).r;
      float c=texture2D(grain,p*vec2(0.006,0.012)+dir*2.4).r;
      float d=texture2D(grain,p*vec2(0.018,0.035)-dir*3.).r;
      return vec2(a+b-1.,c+d-1.);
    }
    void main(){
      vec3 ray=vPosition-cameraPosition;
      float range=length(ray);
      ray/=range;
      vec2 p=vPosition.xz;
      vec2 wave=swell(p);
      vec2 crossWave=swell(p.yx+39.);
      vec3 normal=normalize(vec3(dot(crossWave,vec2(0.068,0.075)),1.,dot(wave,vec2(0.085,0.13))));
      vec3 bounced=reflect(ray,normal);
      vec3 sun=normalize(vec3(0.22,0.22,-1.));
      float spec=max(dot(bounced,sun),0.);
      float fresnel=pow(1.-max(0.,dot(-ray,normal)),3.);
      float tintNoise=texture2D(grain,p/21000.).r;
      vec3 water=mix(vec3(0.009,0.055,0.089),vec3(0.014,0.19,0.215),tintNoise*tintNoise);
      float shoal=texture2D(shallows,(p+1.5*wave)/${COAST_SIZE.toFixed(1)}+0.5).r;
      water=mix(water,vec3(0.042,0.48,0.46),smoothstep(0.,1.,shoal)*0.8);
      vec3 color=mix(water,skyColor(bounced),0.066+0.69*fresnel);
      float crest = sin(shoal*36.0-time*1.85+wave.y*2.9);
      float surf = smoothstep(0.35,0.93,shoal)*smoothstep(0.48,1.,crest);
      color+=vec3(0.54,0.62,0.59)*(0.65*surf+smoothstep(0.88,1.06,shoal+wave.x*0.13));
      color+=vec3(1.,0.72,0.39)*(pow(spec,440.)*3.4+pow(spec,55.)*0.15);
      gl_FragColor=vec4(mix(color,haze,1.-exp(-range*range*0.00000048)),1.);
      #include <colorspace_fragment>
    }`,
    }),
  );
  scene.add(sea);
  return { sky, time, skyMap };
}
