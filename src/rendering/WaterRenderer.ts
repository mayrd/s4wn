/**
 * S4WN v2 — Anno 1800-Style Optical Ocean & Coastal Water Renderer
 *
 * Translucent, physically inspired Mediterranean ocean & river water:
 * - 4-octave 3D Gerstner ocean swells (trochoidal displacement + analytic normals)
 *   dampened smoothly at coastlines via baked sub-tile wave exposure
 * - True see-through Beer-Lambert depth transparency (crystal-clear beaches & rivers
 *   revealing submerged sandy seabed, river stones, and dancing sun caustics)
 * - 3-layer counter-scrolling micro-ripple normal perturbation
 * - Subsurface aquamarine wave-crest scattering (signature Anno 1800 glow)
 * - Schlick Fresnel sky/horizon reflections & crisp sparkling solar glints
 * - Organic frothy coastal surf waves rolling onto beaches + subtle open-sea whitecaps
 * - Full VisualTheme atmospheric fog, Fog-of-War shroud integration & SwiftShader fast-path
 */

import {
  Scene,
  Mesh,
  MeshBuilder,
  ShaderMaterial,
  Effect,
  Texture,
  RawTexture,
  Engine,
  Vector2,
  Vector3,
  Color3,
} from '@babylonjs/core';
import { Map as GameMap } from '../game/Map';
import { VisualTheme } from '../game/VisualThemes';
import { WATER_LEVEL, buildWaterDataGrid } from '../game/WaterMath';
import { REQUIRED_ASSETS, versionedAssetUrl } from '../app/AssetManifest';

const WATER_VERTEX = `
precision highp float;

attribute vec3 position;

uniform mat4 world;
uniform mat4 worldViewProjection;
uniform sampler2D uWaterData;
uniform vec2 uMapSpan;
uniform float uTime;
uniform float uLowQuality;

varying vec3 vWorldPos;
varying vec3 vWaveNormal;
varying float vCrest;

// Evaluate 1 Gerstner wave and accumulate displacement + tangent/bitangent partials
void addGerstner(
  vec2 xz,
  vec2 dir,
  float amp,
  float wavelength,
  float speed,
  float steep,
  inout vec3 disp,
  inout vec3 tangX,
  inout vec3 tangZ
) {
  float k = 6.2831853 / wavelength;
  float phase = k * dot(dir, xz) - speed * uTime;
  float c = cos(phase);
  float s = sin(phase);
  float qa = steep * amp;

  disp.x += dir.x * qa * c;
  disp.z += dir.y * qa * c;
  disp.y += amp * s;

  float ka = k * amp;
  float kqa = k * qa;
  tangX += vec3(-dir.x * dir.x * kqa * s, dir.x * ka * c, -dir.x * dir.y * kqa * s);
  tangZ += vec3(-dir.x * dir.y * kqa * s, dir.y * ka * c, -dir.y * dir.y * kqa * s);
}

void main() {
  vec4 wp = world * vec4(position, 1.0);

  vec3 disp = vec3(0.0);
  vec3 tangX = vec3(1.0, 0.0, 0.0);
  vec3 tangZ = vec3(0.0, 0.0, 1.0);
  float exposure = 0.0;

  if (uLowQuality < 0.5) {
    // Sample baked sub-tile wave exposure (B channel); outside map bounds = open deep sea (1.0)
    vec2 rawUV = wp.xz / uMapSpan;
    float inMap = step(0.0, rawUV.x) * step(rawUV.x, 1.0) * step(0.0, rawUV.y) * step(rawUV.y, 1.0);
    float mapExp = texture2D(uWaterData, clamp(rawUV, 0.0, 1.0)).b;
    exposure = mix(1.0, mapExp, inMap);

    if (exposure > 0.005) {
      addGerstner(wp.xz, vec2(0.86, 0.51),  0.068 * exposure, 14.0, 1.15, 0.34, disp, tangX, tangZ);
      addGerstner(wp.xz, vec2(-0.44, 0.90), 0.044 * exposure,  9.2, 1.45, 0.30, disp, tangX, tangZ);
      addGerstner(wp.xz, vec2(0.32, -0.95),  0.026 * exposure, 5.4, 1.85, 0.24, disp, tangX, tangZ);
      addGerstner(wp.xz, vec2(-0.92, -0.39), 0.015 * exposure, 3.1, 2.35, 0.18, disp, tangX, tangZ);
    }
  }

  vec3 displacedLocal = position + disp;
  vWorldPos = wp.xyz + disp;
  vWaveNormal = normalize(cross(tangZ, tangX));
  vCrest = clamp((disp.y + 0.065 * exposure) / max(0.001, 0.145 * exposure), 0.0, 1.0) * exposure;

  gl_Position = worldViewProjection * vec4(displacedLocal, 1.0);
}
`;

const WATER_FRAGMENT = `
precision highp float;

uniform sampler2D uWaterTex;
uniform sampler2D uDetailNormal;
uniform sampler2D uWaterData;
uniform sampler2D uFowTex;
uniform float uHasFow;
uniform vec2 uMapSpan;
uniform float uTime;
uniform float uLowQuality;
uniform vec3 uCameraPos;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uDeepColor;
uniform vec3 uShallowColor;
uniform vec3 uSkyColor;
uniform vec3 uHorizonColor;
uniform vec3 uFogColor;
uniform float uFogDensity;

varying vec3 vWorldPos;
varying vec3 vWaveNormal;
varying float vCrest;

// Smooth procedural caustic interference web for shimmering sunlit shallows
float causticPattern(vec2 p, float t) {
  vec2 p1 = p * 1.45 + vec2(t * 0.22, -t * 0.16);
  vec2 p2 = p * 1.95 - vec2(t * 0.19, t * 0.25);
  float w1 = sin(p1.x + sin(p1.y * 1.3 + t * 0.6)) * cos(p1.y + cos(p1.x * 1.2 - t * 0.5));
  float w2 = sin(p2.x * 1.1 - cos(p2.y * 1.4 - t * 0.7)) * cos(p2.y * 1.1 + sin(p2.x * 1.3 + t * 0.5));
  float c = 1.0 - abs(w1 + w2) * 0.55;
  return pow(clamp(c, 0.0, 1.0), 4.0);
}

void main() {
  vec2 rawUV = vWorldPos.xz / uMapSpan;
  float inMap = step(0.0, rawUV.x) * step(rawUV.x, 1.0) * step(0.0, rawUV.y) * step(rawUV.y, 1.0);
  vec3 mapData = texture2D(uWaterData, clamp(rawUV, 0.0, 1.0)).rgb;

  // Outside map edges = infinite deep rolling ocean (no coastal foam clamping!)
  float depth = mix(1.0, mapData.r, inMap);
  float shore = mix(0.0, mapData.g, inMap);
  float exposure = mix(1.0, mapData.b, inMap);

  // SwiftShader / 'low' GPU fast-path: clean see-through depth tint + shore foam + FoW in minimal CPU cost
  if (uLowQuality > 0.5) {
    float opticalLow = clamp(depth * 1.35, 0.0, 1.0);
    vec3 lowCol = mix(uShallowColor, uDeepColor, opticalLow);
    float lowFoam = smoothstep(0.70, 0.94, shore) * 0.65;
    lowCol = mix(lowCol, vec3(0.95, 0.98, 1.0), lowFoam);
    float lowAlpha = mix(0.22, 0.88, opticalLow) * smoothstep(0.0, 0.08, depth + lowFoam * 0.05);
    if (uHasFow > 0.5 && inMap > 0.5) {
      vec4 fow = texture2D(uFowTex, clamp(rawUV, 0.0, 1.0));
      lowCol = mix(lowCol, fow.rgb, fow.a);
      lowAlpha = max(lowAlpha, fow.a);
    }
    gl_FragColor = vec4(lowCol, clamp(lowAlpha, 0.0, 0.95));
    return;
  }

  // Feather completely away on dry ground above waterline to prevent hard intersection seams
  if (depth < 0.004 && shore > 0.97) discard;

  // ── 1. Multi-Octave Scrolling Micro-Wave Normals ────────────────────
  vec2 nUV1 = vWorldPos.xz * 0.20 + vec2(uTime * 0.036,  uTime * 0.021);
  vec2 nUV2 = vWorldPos.xz * 0.34 + vec2(-uTime * 0.028, uTime * 0.031);
  vec2 nUV3 = vWorldPos.xz * 0.62 + vec2(uTime * 0.018, -uTime * 0.042);
  vec3 n1 = texture2D(uDetailNormal, nUV1).xyz * 2.0 - 1.0;
  vec3 n2 = texture2D(uDetailNormal, nUV2).xyz * 2.0 - 1.0;
  vec3 n3 = texture2D(uDetailNormal, nUV3).xyz * 2.0 - 1.0;
  vec3 microN = normalize(n1 * 0.48 + n2 * 0.34 + n3 * 0.22);
  float rippleStrength = mix(0.16, 0.32, exposure);
  vec3 N = normalize(vWaveNormal + vec3(microN.x * rippleStrength, 0.0, microN.y * rippleStrength));

  // View & sun vectors
  vec3 V = normalize(uCameraPos - vWorldPos);
  vec3 L = normalize(uSunDir);
  vec3 H = normalize(L + V);

  // ── 2. Beer-Lambert Depth Absorption (Turquoise Shallows -> Deep Cobalt) ──
  float optical = 1.0 - exp(-depth * 3.15);
  vec3 bodyColor = mix(uShallowColor, uDeepColor, optical);

  // Subtle refracted seabed / water grain shimmer in shallow bays
  vec2 grainUV = vWorldPos.xz * 0.16 + N.xz * 0.35 + vec2(uTime * 0.014, -uTime * 0.011);
  vec3 bedGrain = texture2D(uWaterTex, grainUV).rgb;
  bodyColor = mix(bodyColor * (0.86 + bedGrain * 0.28), bodyColor, optical * 0.72);

  // ── 3. Shimmering Underwater Sun Caustics in Translucent Shallows ───
  float shallowMask = (1.0 - optical) * smoothstep(0.015, 0.14, depth);
  if (shallowMask > 0.02) {
    float caust = causticPattern(vWorldPos.xz + N.xz * 0.6, uTime);
    bodyColor += vec3(0.45, 0.88, 0.84) * (caust * shallowMask * 0.42);
  }

  // ── 4. Subsurface Wave-Crest Aquamarine Scattering (Anno 1800 Glow) ─
  float backLight = pow(clamp(dot(V, -L + N * 0.45), 0.0, 1.0), 3.0);
  float sss = (vCrest * 0.65 + backLight * 0.55) * (0.28 + 0.72 * exposure);
  vec3 sssTint = mix(uShallowColor, vec3(0.14, 0.78, 0.74), 0.55);
  bodyColor += sssTint * (sss * 0.34);

  // ── 5. Physically Inspired Schlick Fresnel Sky & Horizon Reflection ─
  float ndv = clamp(dot(N, V), 0.0, 1.0);
  float fresnel = 0.035 + 0.90 * pow(1.0 - ndv, 4.2);
  vec3 R = reflect(-V, N);
  float skyElev = clamp(R.y * 1.45 + 0.12, 0.0, 1.0);
  vec3 envRefl = mix(uHorizonColor, uSkyColor, pow(skyElev, 0.65));
  // Subtle warm atmospheric sun halo reflected on grazing wave slopes
  float sunHalo = pow(max(dot(R, L), 0.0), 18.0);
  envRefl += uSunColor * (sunHalo * 0.32);

  // Diffuse sun modulation on wave swells so rolling crests read clearly in 3D
  float ndl = max(dot(N, L), 0.0);
  vec3 litBody = bodyColor * (0.64 + 0.46 * ndl);
  vec3 col = mix(litBody, envRefl, fresnel * (0.48 + 0.46 * optical));

  // ── 6. Crisp Sparkling Sun Glints ───────────────────────────────────
  float ndh = max(dot(N, H), 0.0);
  float glintSharp = pow(ndh, 240.0) * 1.45;
  float glintBroad = pow(ndh, 38.0) * 0.24;
  col += uSunColor * (glintSharp + glintBroad) * (0.45 + 0.55 * smoothstep(0.03, 0.25, depth));

  // ── 7. Organic Frothy Coastal Surf & Open-Sea Whitecaps ─────────────
  float foamNoise = texture2D(uWaterTex, vWorldPos.xz * 0.36 - vec2(uTime * 0.025, uTime * 0.018)).g;
  float waveWarp = (foamNoise - 0.5) * 3.8 + (vWorldPos.x * 0.45 - vWorldPos.z * 0.38);

  // Dual lapping surf lines rolling inward toward every coastline
  float surf1 = sin(shore * 20.0 - uTime * 2.4 + waveWarp);
  float surf2 = sin(shore * 31.0 - uTime * 3.1 - waveWarp * 0.7);
  float surfBand = smoothstep(0.30, 0.88, shore) * smoothstep(0.28, 0.85, surf1 * 0.65 + surf2 * 0.35);
  float laceMask = smoothstep(0.26, 0.74, foamNoise + shore * 0.35);
  float edgeFoam = smoothstep(0.76, 0.96, shore) * (0.55 + 0.45 * foamNoise);
  float whitecap = smoothstep(0.66, 0.96, vCrest) * smoothstep(0.44, 0.78, foamNoise) * exposure * 0.48;

  float foam = clamp(surfBand * laceMask * 0.68 + edgeFoam * 0.62 + whitecap, 0.0, 0.94);
  vec3 foamCol = mix(vec3(0.86, 0.94, 0.98), vec3(0.99, 0.99, 1.0), ndl * 0.6 + 0.4);
  col = mix(col, foamCol, foam);

  // ── 8. True See-Through Alpha (Crystal-Clear Beaches -> Opaque Sea) ─
  // Steeply looking down into shallow coves reveals the sandy seabed & caustics;
  // Fresnel grazing angles, deep cobalt sea, and white surf foam become more opaque.
  float depthAlpha = mix(0.14, 0.91, pow(optical, 0.82));
  float alpha = clamp(max(depthAlpha, fresnel * 0.62) + foam * 0.55, 0.0, 0.96);
  // Feather soft edge right where water meets sand (depth -> 0)
  alpha *= smoothstep(0.0, 0.065, depth + foam * 0.04);

  // ── 9. Distance Atmospheric Fog ─────────────────────────────────────
  float dist = length(uCameraPos - vWorldPos);
  float fogFactor = 1.0 - exp(-pow(dist * uFogDensity, 2.0));
  col = mix(col, uFogColor, clamp(fogFactor * 0.88, 0.0, 0.92));

  // ── 10. Fog of War Darkness Shroud (hides unexplored sea cleanly) ───
  if (uHasFow > 0.5 && inMap > 0.5) {
    vec4 fow = texture2D(uFowTex, clamp(rawUV, 0.0, 1.0));
    col = mix(col, fow.rgb, fow.a);
    alpha = max(alpha, fow.a);
  }

  gl_FragColor = vec4(col, alpha);
}
`;

export class WaterRenderer {
  private mesh: Mesh | null = null;
  private texture: Texture | null = null;
  private detailNormal: Texture | null = null;
  private waterDataTex: RawTexture | null = null;
  private material: ShaderMaterial | null = null;
  private elapsed = 0;
  private lowQuality = false;

  constructor(
    private scene: Scene,
    private width: number,
    private height: number,
    private map?: GameMap,
    private fowTexture?: RawTexture | null,
  ) {}

  /** Toggle SwiftShader-safe reduced mesh density & fast shader branch on 'low' GPU tier. */
  setLowQuality(low: boolean): void {
    const changed = this.lowQuality !== low;
    this.lowQuality = low;
    this.material?.setFloat('uLowQuality', low ? 1.0 : 0.0);
    if (changed && this.mesh) {
      this.rebuild();
    }
  }

  build(): void {
    Effect.ShadersStore['s4wnWaterVertexShader'] = WATER_VERTEX;
    Effect.ShadersStore['s4wnWaterFragmentShader'] = WATER_FRAGMENT;

    const subdivisions = this.lowQuality ? 4 : 140;
    const plane = MeshBuilder.CreateGround(
      'water-plane',
      { width: this.width + 88, height: this.height + 88, subdivisions },
      this.scene,
    );
    plane.position.set((this.width - 1) / 2, WATER_LEVEL, (this.height - 1) / 2);
    plane.isPickable = false;

    const tex = new Texture(versionedAssetUrl(REQUIRED_ASSETS.terrain.water), this.scene);
    tex.wrapU = Texture.WRAP_ADDRESSMODE;
    tex.wrapV = Texture.WRAP_ADDRESSMODE;

    const detailNormal = new Texture(versionedAssetUrl(REQUIRED_ASSETS.terrain.detailNormal), this.scene);
    detailNormal.wrapU = Texture.WRAP_ADDRESSMODE;
    detailNormal.wrapV = Texture.WRAP_ADDRESSMODE;

    const waterDataTex = this.buildWaterDataTexture();

    const mat = new ShaderMaterial(
      'water-shader-mat',
      this.scene,
      { vertex: 's4wnWater', fragment: 's4wnWater' },
      {
        attributes: ['position'],
        uniforms: [
          'world',
          'worldViewProjection',
          'uMapSpan',
          'uTime',
          'uLowQuality',
          'uHasFow',
          'uCameraPos',
          'uSunDir',
          'uSunColor',
          'uDeepColor',
          'uShallowColor',
          'uSkyColor',
          'uHorizonColor',
          'uFogColor',
          'uFogDensity',
        ],
        samplers: ['uWaterTex', 'uDetailNormal', 'uWaterData', 'uFowTex'],
        needAlphaBlending: true,
      },
    );

    mat.backFaceCulling = true;
    mat.setTexture('uWaterTex', tex);
    mat.setTexture('uDetailNormal', detailNormal);
    mat.setTexture('uWaterData', waterDataTex);
    mat.setTexture('uFowTex', this.fowTexture ?? waterDataTex);
    mat.setFloat('uHasFow', this.fowTexture ? 1.0 : 0.0);
    mat.setVector2('uMapSpan', new Vector2(Math.max(1, this.width - 1), Math.max(1, this.height - 1)));
    mat.setFloat('uTime', this.elapsed);
    mat.setFloat('uLowQuality', this.lowQuality ? 1.0 : 0.0);
    mat.setVector3('uCameraPos', new Vector3(this.width * 0.5, 18, this.height * 0.5));
    mat.setVector3('uSunDir', new Vector3(0.48, 0.80, 0.36).normalize());
    mat.setColor3('uSunColor', new Color3(1.0, 0.96, 0.86));
    mat.setColor3('uDeepColor', new Color3(0.05, 0.24, 0.44));
    mat.setColor3('uShallowColor', new Color3(0.14, 0.62, 0.68));
    mat.setColor3('uSkyColor', new Color3(0.36, 0.62, 0.88));
    mat.setColor3('uHorizonColor', new Color3(0.76, 0.86, 0.95));
    mat.setColor3('uFogColor', new Color3(0.68, 0.80, 0.92));
    mat.setFloat('uFogDensity', 0.0038);

    plane.material = mat;
    this.mesh = plane;
    this.texture = tex;
    this.detailNormal = detailNormal;
    this.waterDataTex = waterDataTex;
    this.material = mat;
  }

  rebuild(): void {
    this.dispose();
    this.build();
  }

  applyTheme(theme: VisualTheme): void {
    if (!this.material) return;
    // Deepen theme water colors slightly for rich Anno-1800 oceanic contrast
    this.material.setColor3(
      'uDeepColor',
      new Color3(theme.waterDeep[0] * 0.68, theme.waterDeep[1] * 0.78, theme.waterDeep[2] * 0.86),
    );
    this.material.setColor3(
      'uShallowColor',
      new Color3(theme.waterShallow[0] * 0.85, theme.waterShallow[1] * 1.04, theme.waterShallow[2] * 1.02),
    );
    this.material.setColor3('uSkyColor', new Color3(...theme.skyColor));
    this.material.setColor3('uHorizonColor', new Color3(...theme.fogColor));
    this.material.setColor3('uFogColor', new Color3(...theme.fogColor));
    this.material.setFloat('uFogDensity', theme.fogDensity);
    this.material.setColor3('uSunColor', new Color3(...theme.sunColor));
  }

  private buildWaterDataTexture(): RawTexture {
    const grid = buildWaterDataGrid(this.map, this.width, this.height, this.lowQuality ? 1 : 2);
    const tex = RawTexture.CreateRGBATexture(
      grid.data,
      grid.width,
      grid.height,
      this.scene,
      false,
      false,
      Texture.BILINEAR_SAMPLINGMODE,
      Engine.TEXTURETYPE_UNSIGNED_BYTE,
    );
    tex.wrapU = Texture.CLAMP_ADDRESSMODE;
    tex.wrapV = Texture.CLAMP_ADDRESSMODE;
    return tex;
  }

  update(dt: number): void {
    if (!this.material) return;
    this.elapsed += dt;
    this.material.setFloat('uTime', this.elapsed);
    const camPos = this.scene.activeCamera?.position;
    if (camPos) {
      this.material.setVector3('uCameraPos', camPos);
    }
  }

  dispose(): void {
    this.mesh?.dispose();
    this.material?.dispose();
    this.texture?.dispose();
    this.detailNormal?.dispose();
    this.waterDataTex?.dispose();
    this.mesh = null;
    this.material = null;
    this.texture = null;
    this.detailNormal = null;
    this.waterDataTex = null;
  }
}
