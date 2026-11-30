/**
 * S4WN v2 — Anno 1800 Textured Cobblestone & Worn-Dirt Road Renderer
 *
 * Replaces flat per-tile color blobs with a world-space tiled shader:
 * - High-resolution seamless cobblestone paving & warm sandy-earth footpaths
 * - Organic noise-warped grass-edge shoulder feathering
 * - Crisp cut-stone curb bevels along paved stone roads
 * - Micro-normal sun relief + Fog-of-War darkness shroud integration
 */

import {
  Scene,
  Mesh,
  VertexData,
  ShaderMaterial,
  Effect,
  RawTexture,
  Texture,
  Engine,
  Vector3,
  Color3,
} from '@babylonjs/core';
import { Map as GameMap } from '../game/Map';
import { RoadNetwork } from '../game/RoadNetwork';
import { VisualTheme } from '../game/VisualThemes';
import { REQUIRED_ASSETS, versionedAssetUrl } from '../app/AssetManifest';

const ROAD_VERTEX = `
precision highp float;
attribute vec3 position;
attribute vec2 uv;
uniform mat4 world;
uniform mat4 worldViewProjection;
varying vec2 vUV;
varying vec3 vWorldPos;
void main() {
  vUV = uv;
  vec4 wp = world * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = worldViewProjection * vec4(position, 1.0);
}
`;

const ROAD_FRAGMENT = `
precision highp float;
varying vec2 vUV;
varying vec3 vWorldPos;

uniform sampler2D uRoadMask;     // R = worn dirt weight, G = stone road weight
uniform sampler2D uCobbleTex;
uniform sampler2D uDirtTex;
uniform sampler2D uDetailNormal;
uniform sampler2D uFowTex;
uniform float uHasFow;
uniform vec3 uSunDir;
uniform vec3 uThemeTint;

float hash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.5);
  return fract(p.x * p.y);
}

float sNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

void main() {
  vec2 mask = texture2D(uRoadMask, vUV).rg;
  float rawDirt = mask.r;
  float rawStone = mask.g;

  // Early discard outside roads so meadows pay zero overdraw cost
  if (rawDirt + rawStone < 0.03) discard;

  // Organic shoulder warp so roads curve naturally into meadow grass
  float edgeWarp = (sNoise(vWorldPos.xz * 2.8) - 0.5) * 0.22;
  float dirtW = smoothstep(0.16, 0.56, rawDirt + edgeWarp);
  float stoneW = smoothstep(0.24, 0.58, rawStone + edgeWarp * 0.55);

  float totalAlpha = clamp(max(dirtW * 0.88, stoneW * 0.96), 0.0, 0.97);
  if (totalAlpha < 0.02) discard;

  vec2 roadUV = vWorldPos.xz * 0.68;
  vec3 dirtCol = texture2D(uDirtTex, roadUV * 0.92).rgb;
  vec3 cobbleCol = texture2D(uCobbleTex, roadUV).rgb;

  // Raised lighter limestone curb stones framing paved cobblestone edges
  float curbBand = smoothstep(0.20, 0.36, rawStone) * (1.0 - smoothstep(0.44, 0.62, rawStone));
  cobbleCol = mix(cobbleCol, cobbleCol * vec3(1.16, 1.13, 1.08), curbBand * 0.65);

  // Micro-normal sunlit relief on cobbles & ruts
  vec3 dn = texture2D(uDetailNormal, roadUV * 1.4).xyz * 2.0 - 1.0;
  vec3 nrm = normalize(vec3(dn.x * 0.32, 1.0, dn.y * 0.32));
  float ndl = max(dot(nrm, normalize(uSunDir)), 0.0);
  float light = 0.52 + 0.54 * ndl;

  vec3 baseCol = mix(dirtCol, cobbleCol, stoneW);
  vec3 col = baseCol * uThemeTint * light;

  if (uHasFow > 0.5) {
    vec4 fow = texture2D(uFowTex, clamp(vUV, 0.0, 1.0));
    if (fow.a > 0.94) discard;
    col = mix(col, fow.rgb, fow.a);
  }

  gl_FragColor = vec4(col, totalAlpha);
}
`;

export class RoadRenderer {
  private mesh: Mesh | null = null;
  private maskTex: RawTexture | null = null;
  private cobbleTex: Texture | null = null;
  private dirtTex: Texture | null = null;
  private detailNormal: Texture | null = null;
  private material: ShaderMaterial | null = null;
  private buffer: Uint8Array;
  private lowQuality = false;

  constructor(
    private scene: Scene,
    private map: GameMap,
    private fowTexture?: RawTexture | null,
  ) {
    this.buffer = new Uint8Array(map.width * map.height * 4);
  }

  setLowQuality(low: boolean): void {
    this.lowQuality = low;
    if (low && this.mesh) {
      this.mesh.setEnabled(false);
    }
  }

  build(roads: RoadNetwork): void {
    Effect.ShadersStore['s4wnRoadVertexShader'] = ROAD_VERTEX;
    Effect.ShadersStore['s4wnRoadFragmentShader'] = ROAD_FRAGMENT;

    const w = this.map.width;
    const h = this.map.height;
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    for (let z = 0; z < h; z++) {
      for (let x = 0; x < w; x++) {
        positions.push(x, this.map.getHeightAt(x, z) + 0.048, z);
        uvs.push(x / (w - 1), z / (h - 1));
      }
    }

    for (let z = 0; z < h - 1; z++) {
      for (let x = 0; x < w - 1; x++) {
        const i0 = z * w + x;
        const i1 = i0 + 1;
        const i2 = i0 + w;
        const i3 = i2 + 1;
        indices.push(i0, i1, i2);
        indices.push(i1, i3, i2);
      }
    }

    const mesh = new Mesh('road-network-overlay', this.scene);
    const vd = new VertexData();
    vd.positions = positions;
    vd.uvs = uvs;
    vd.indices = indices;
    vd.applyToMesh(mesh);
    mesh.isPickable = false;
    mesh.alwaysSelectAsActiveMesh = true;

    const hasAnyRoad = this.fillBuffer(roads);
    const maskTex = RawTexture.CreateRGBATexture(
      this.buffer,
      w,
      h,
      this.scene,
      false,
      false,
      Texture.BILINEAR_SAMPLINGMODE,
      Engine.TEXTURETYPE_UNSIGNED_BYTE,
    );
    maskTex.wrapU = Texture.CLAMP_ADDRESSMODE;
    maskTex.wrapV = Texture.CLAMP_ADDRESSMODE;

    const loadTiled = (url: string): Texture => {
      const tex = new Texture(versionedAssetUrl(url), this.scene);
      tex.wrapU = Texture.WRAP_ADDRESSMODE;
      tex.wrapV = Texture.WRAP_ADDRESSMODE;
      tex.anisotropicFilteringLevel = 4;
      return tex;
    };

    const cobbleTex = loadTiled(REQUIRED_ASSETS.terrain.roadCobble);
    const dirtTex = loadTiled(REQUIRED_ASSETS.terrain.roadDirt);
    const detailNormal = loadTiled(REQUIRED_ASSETS.terrain.detailNormal);

    const mat = new ShaderMaterial(
      'road-network-shader-mat',
      this.scene,
      { vertex: 's4wnRoad', fragment: 's4wnRoad' },
      {
        attributes: ['position', 'uv'],
        uniforms: ['world', 'worldViewProjection', 'uHasFow', 'uSunDir', 'uThemeTint'],
        samplers: ['uRoadMask', 'uCobbleTex', 'uDirtTex', 'uDetailNormal', 'uFowTex'],
        needAlphaBlending: true,
      },
    );
    mat.backFaceCulling = false;
    mat.setTexture('uRoadMask', maskTex);
    mat.setTexture('uCobbleTex', cobbleTex);
    mat.setTexture('uDirtTex', dirtTex);
    mat.setTexture('uDetailNormal', detailNormal);
    mat.setTexture('uFowTex', this.fowTexture ?? maskTex);
    mat.setFloat('uHasFow', this.fowTexture ? 1.0 : 0.0);
    mat.setVector3('uSunDir', new Vector3(0.45, 0.85, 0.35).normalize());
    mat.setColor3('uThemeTint', new Color3(1, 1, 1));

    mesh.material = mat;
    mesh.setEnabled(hasAnyRoad);
    this.mesh = mesh;
    this.maskTex = maskTex;
    this.cobbleTex = cobbleTex;
    this.dirtTex = dirtTex;
    this.detailNormal = detailNormal;
    this.material = mat;
  }

  applyTheme(theme: VisualTheme): void {
    this.material?.setColor3('uThemeTint', new Color3(...theme.terrainTint));
  }

  refreshIfDirty(roads: RoadNetwork): void {
    if (!this.maskTex || !roads.consumeDirty()) return;
    const hasAnyRoad = this.fillBuffer(roads);
    this.mesh?.setEnabled(hasAnyRoad);
    if (hasAnyRoad) {
      this.maskTex.update(this.buffer);
    }
  }

  private fillBuffer(roads: RoadNetwork): boolean {
    const w = this.map.width;
    const h = this.map.height;
    let hasAny = false;
    for (let z = 0; z < h; z++) {
      for (let x = 0; x < w; x++) {
        const idx = (z * w + x) * 4;
        const stone = roads.hasStoneRoad(x, z);
        const dirt = this.lowQuality ? 0 : roads.getWear(x, z);
        if (stone || dirt > 0.04) hasAny = true;

        this.buffer[idx] = Math.round(Math.min(1, dirt) * 255);
        this.buffer[idx + 1] = stone ? 255 : 0;
        this.buffer[idx + 2] = 0;
        this.buffer[idx + 3] = 255;
      }
    }
    return hasAny;
  }

  dispose(): void {
    this.mesh?.dispose();
    this.material?.dispose();
    this.maskTex?.dispose();
    this.cobbleTex?.dispose();
    this.dirtTex?.dispose();
    this.detailNormal?.dispose();
    this.mesh = null;
    this.material = null;
    this.maskTex = null;
    this.cobbleTex = null;
    this.dirtTex = null;
    this.detailNormal = null;
  }
}
