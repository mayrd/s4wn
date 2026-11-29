/**
 * S4WN v2 — GPU Wind-Swaying Foliage ShaderMaterials (ThinInstance-ready)
 *
 * Provides two lightweight GPU wind shaders:
 * 1. createWindMaterial       — Solid stylized canopy/bush/reed wind sway
 * 2. createCutoutWindMaterial — AAA Phase B alpha-cutout RGBA foliage cards
 *    (grass tufts, wildflowers, woodland ferns) with sunlit backlit glow &
 *    smooth camera-distance LOD fade.
 */

import {
  Scene,
  ShaderMaterial,
  Effect,
  Color3,
  Vector2,
  Vector3,
  Texture,
  RawTexture,
  Engine,
} from '@babylonjs/core';

const dummyFowTextures = new WeakMap<Scene, RawTexture>();

function getDummyFowTexture(scene: Scene): RawTexture {
  let tex = dummyFowTextures.get(scene);
  if (!tex) {
    tex = RawTexture.CreateRGBATexture(
      new Uint8Array([0, 0, 0, 0]),
      1,
      1,
      scene,
      false,
      false,
      Texture.NEAREST_SAMPLINGMODE,
      Engine.TEXTURETYPE_UNSIGNED_BYTE,
    );
    dummyFowTextures.set(scene, tex);
    scene.onDisposeObservable.addOnce(() => {
      tex?.dispose();
      dummyFowTextures.delete(scene);
    });
  }
  return tex;
}

const SOLID_VERTEX = `
precision highp float;

attribute vec3 position;
attribute vec3 normal;
attribute vec4 world0;
attribute vec4 world1;
attribute vec4 world2;
attribute vec4 world3;

uniform mat4 viewProjection;
uniform float uTime;
uniform float uSwayAmp;
uniform float uSwayFreq;
uniform float uBaseY;

varying vec3 vNormal;
varying vec3 vWorldPos;
varying float vHeightFactor;

void main() {
  mat4 instWorld = mat4(world0, world1, world2, world3);
  vec4 wp = instWorld * vec4(position, 1.0);

  float bend = max(0.0, position.y - uBaseY);
  float phase = uTime * uSwayFreq + wp.x * 0.32 + wp.z * 0.24;
  wp.x += sin(phase) * uSwayAmp * bend;
  wp.z += cos(phase * 0.78 + 1.1) * (uSwayAmp * 0.55) * bend;

  vWorldPos = wp.xyz;
  vNormal = normalize(mat3(instWorld) * normal);
  vHeightFactor = clamp(bend * 1.4, 0.0, 1.0);
  gl_Position = viewProjection * wp;
}
`;

const SOLID_FRAGMENT = `
precision highp float;

uniform sampler2D uFowTex;
uniform vec2 uFowMapSize;
uniform float uFowEnabled;
uniform vec3 uBaseColor;
uniform vec3 uSunDir;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform vec3 uCameraPos;

varying vec3 vNormal;
varying vec3 vWorldPos;
varying float vHeightFactor;

void main() {
  vec4 fow = vec4(0.0);
  if (uFowEnabled > 0.5) {
    vec2 fowUV = clamp(vWorldPos.xz / uFowMapSize, 0.0, 1.0);
    fow = texture2D(uFowTex, fowUV);
    if (fow.a > 0.94) discard;
  }

  float h = fract(sin(dot(floor(vWorldPos.xz * 1.3), vec2(12.9898, 78.233))) * 43758.5453);
  vec3 tint = uBaseColor * (0.88 + h * 0.24);
  tint *= 0.90 + vHeightFactor * 0.22;

  float ndl = max(dot(normalize(vNormal), normalize(uSunDir)), 0.0);
  vec3 skyTint = mix(vec3(0.84, 0.90, 0.96), vec3(1.06, 1.02, 0.92), ndl);
  vec3 lit = tint * skyTint * (0.56 + 0.48 * ndl);

  if (uFogDensity > 0.0001) {
    float dist = length(vWorldPos - uCameraPos);
    float fogFactor = clamp(exp(-pow(dist * uFogDensity, 2.0)), 0.0, 1.0);
    lit = mix(uFogColor, lit, fogFactor);
  }

  if (uFowEnabled > 0.5) {
    lit = mix(lit, fow.rgb, fow.a);
  }

  gl_FragColor = vec4(lit, 1.0);
}
`;

const CUTOUT_VERTEX = `
precision highp float;

attribute vec3 position;
attribute vec2 uv;
attribute vec4 world0;
attribute vec4 world1;
attribute vec4 world2;
attribute vec4 world3;

uniform mat4 viewProjection;
uniform float uTime;
uniform float uSwayAmp;
uniform float uSwayFreq;
uniform float uBaseY;
uniform vec3 uCameraPos;
uniform float uMaxDist;

varying vec2 vUV;
varying vec3 vWorldPos;
varying float vHeightFactor;
varying float vDistFade;

void main() {
  mat4 instWorld = mat4(world0, world1, world2, world3);
  vec3 center = (instWorld * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  float camDist = length(center - uCameraPos);
  float lod = 1.0 - smoothstep(uMaxDist * 0.72, uMaxDist, camDist);

  // Shrink distant micro-foliage smoothly to 0 so distant views stay crisp & fast
  vec3 scaledPos = position * lod;
  vec4 wp = instWorld * vec4(scaledPos, 1.0);

  float bend = max(0.0, scaledPos.y - uBaseY * lod);
  float phase = uTime * uSwayFreq + wp.x * 0.36 + wp.z * 0.28;
  wp.x += sin(phase) * uSwayAmp * bend;
  wp.z += cos(phase * 0.8 + 0.9) * (uSwayAmp * 0.5) * bend;

  vUV = uv;
  vWorldPos = wp.xyz;
  vHeightFactor = clamp(uv.y, 0.0, 1.0);
  vDistFade = lod;
  gl_Position = viewProjection * wp;
}
`;

const CUTOUT_FRAGMENT = `
precision highp float;

uniform sampler2D uAlbedoTex;
uniform sampler2D uFowTex;
uniform vec2 uFowMapSize;
uniform float uFowEnabled;
uniform vec3 uBaseColor;
uniform vec3 uSunDir;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform vec3 uCameraPos;

varying vec2 vUV;
varying vec3 vWorldPos;
varying float vHeightFactor;
varying float vDistFade;

void main() {
  if (vDistFade < 0.04) discard;

  vec4 fow = vec4(0.0);
  if (uFowEnabled > 0.5) {
    vec2 fowUV = clamp(vWorldPos.xz / uFowMapSize, 0.0, 1.0);
    fow = texture2D(uFowTex, fowUV);
    if (fow.a > 0.94) discard;
  }

  vec4 tex = texture2D(uAlbedoTex, vUV);
  if (tex.a < 0.42) discard;

  // Organic per-tuft hue variation + sunlit subsurface translucency at tips
  float h = fract(sin(dot(floor(vWorldPos.xz * 1.7), vec2(12.9898, 78.233))) * 43758.5453);
  vec3 col = tex.rgb * uBaseColor * (0.86 + h * 0.28);

  // Warm backlit grass/petal glow near sunlit upper tips
  vec3 viewDir = normalize(uCameraPos - vWorldPos);
  float backlit = pow(max(0.0, dot(-viewDir, normalize(uSunDir))), 3.0);
  vec3 tipGlow = vec3(1.06, 1.04, 0.82) * (vHeightFactor * 0.24 + backlit * 0.22);
  vec3 lit = col * (0.78 + vHeightFactor * 0.34) + col * tipGlow;

  if (uFogDensity > 0.0001) {
    float dist = length(vWorldPos - uCameraPos);
    float fogFactor = clamp(exp(-pow(dist * uFogDensity, 2.0)), 0.0, 1.0);
    lit = mix(uFogColor, lit, fogFactor);
  }

  if (uFowEnabled > 0.5) {
    lit = mix(lit, fow.rgb, fow.a);
  }

  gl_FragColor = vec4(lit, 1.0);
}
`;

export interface WindMaterialOptions {
  color: Color3;
  swayAmp: number;
  swayFreq: number;
  baseY?: number;
  doubleSided?: boolean;
  fogDensity?: number;
  maxDist?: number;
  fowTexture?: RawTexture | null;
  mapWidth?: number;
  mapHeight?: number;
}

export function createWindMaterial(
  name: string,
  scene: Scene,
  opts: WindMaterialOptions,
): ShaderMaterial {
  if (!Effect.ShadersStore['s4wnWindVertexShader']) {
    Effect.ShadersStore['s4wnWindVertexShader'] = SOLID_VERTEX;
    Effect.ShadersStore['s4wnWindFragmentShader'] = SOLID_FRAGMENT;
  }

  const mat = new ShaderMaterial(
    name,
    scene,
    { vertex: 's4wnWind', fragment: 's4wnWind' },
    {
      attributes: ['position', 'normal', 'world0', 'world1', 'world2', 'world3'],
      uniforms: [
        'viewProjection',
        'uTime',
        'uSwayAmp',
        'uSwayFreq',
        'uBaseY',
        'uBaseColor',
        'uSunDir',
        'uFogColor',
        'uFogDensity',
        'uCameraPos',
        'uFowMapSize',
        'uFowEnabled',
      ],
      samplers: ['uFowTex'],
    },
  );

  mat.setFloat('uTime', 0);
  mat.setFloat('uSwayAmp', opts.swayAmp);
  mat.setFloat('uSwayFreq', opts.swayFreq);
  mat.setFloat('uBaseY', opts.baseY ?? -0.15);
  mat.setColor3('uBaseColor', opts.color);
  mat.setVector3('uSunDir', new Vector3(0.45, 0.85, 0.35).normalize());
  mat.setColor3('uFogColor', new Color3(0.68, 0.80, 0.92));
  mat.setFloat('uFogDensity', opts.fogDensity ?? 0);
  mat.setVector3('uCameraPos', Vector3.Zero());
  mat.setTexture('uFowTex', opts.fowTexture ?? getDummyFowTexture(scene));
  mat.setVector2(
    'uFowMapSize',
    new Vector2(Math.max(1, (opts.mapWidth ?? 80) - 1), Math.max(1, (opts.mapHeight ?? 80) - 1)),
  );
  mat.setFloat('uFowEnabled', opts.fowTexture ? 1.0 : 0.0);
  if (opts.doubleSided) {
    mat.backFaceCulling = false;
  }

  return mat;
}

export function createCutoutWindMaterial(
  name: string,
  scene: Scene,
  texture: Texture,
  opts: WindMaterialOptions,
): ShaderMaterial {
  if (!Effect.ShadersStore['s4wnWindCutoutVertexShader']) {
    Effect.ShadersStore['s4wnWindCutoutVertexShader'] = CUTOUT_VERTEX;
    Effect.ShadersStore['s4wnWindCutoutFragmentShader'] = CUTOUT_FRAGMENT;
  }

  const mat = new ShaderMaterial(
    name,
    scene,
    { vertex: 's4wnWindCutout', fragment: 's4wnWindCutout' },
    {
      attributes: ['position', 'uv', 'world0', 'world1', 'world2', 'world3'],
      uniforms: [
        'viewProjection',
        'uTime',
        'uSwayAmp',
        'uSwayFreq',
        'uBaseY',
        'uBaseColor',
        'uSunDir',
        'uFogColor',
        'uFogDensity',
        'uCameraPos',
        'uMaxDist',
        'uFowMapSize',
        'uFowEnabled',
      ],
      samplers: ['uAlbedoTex', 'uFowTex'],
    },
  );

  mat.setTexture('uAlbedoTex', texture);
  mat.setTexture('uFowTex', opts.fowTexture ?? getDummyFowTexture(scene));
  mat.setVector2(
    'uFowMapSize',
    new Vector2(Math.max(1, (opts.mapWidth ?? 80) - 1), Math.max(1, (opts.mapHeight ?? 80) - 1)),
  );
  mat.setFloat('uFowEnabled', opts.fowTexture ? 1.0 : 0.0);
  mat.setFloat('uTime', 0);
  mat.setFloat('uSwayAmp', opts.swayAmp);
  mat.setFloat('uSwayFreq', opts.swayFreq);
  mat.setFloat('uBaseY', opts.baseY ?? -0.2);
  mat.setColor3('uBaseColor', opts.color);
  mat.setVector3('uSunDir', new Vector3(0.45, 0.85, 0.35).normalize());
  mat.setColor3('uFogColor', new Color3(0.68, 0.80, 0.92));
  mat.setFloat('uFogDensity', opts.fogDensity ?? 0);
  mat.setVector3('uCameraPos', Vector3.Zero());
  mat.setFloat('uMaxDist', opts.maxDist ?? 60);
  mat.backFaceCulling = false;

  return mat;
}
