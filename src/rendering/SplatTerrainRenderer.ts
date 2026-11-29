/**
 * S4WN v2 — GPU Splat-Map Terrain Renderer
 *
 * Builds the 3D elevation terrain mesh using Map.getHeightAt() as single source
 * of truth and shades it with a GPU fragment shader sampling the real
 * assets/terrain/*.png textures with smooth bilinear biome transitions.
 */

import {
  Scene,
  Mesh,
  VertexData,
  ShaderMaterial,
  Effect,
  Texture,
  RawTexture,
  Engine,
  Vector3,
} from '@babylonjs/core';
import { Map as GameMap } from '../game/Map';
import { Terrain } from '../game/types';
import { REQUIRED_ASSETS } from './AssetRegistry';
import { versionedAssetUrl } from '../app/AssetManifest';

const VERTEX_SHADER = `
precision highp float;
attribute vec3 position;
attribute vec3 normal;
attribute vec2 uv;

uniform mat4 worldViewProjection;
uniform mat4 world;

varying vec2 vUV;
varying vec3 vWorldPos;
varying vec3 vNormal;

void main() {
  vUV = uv;
  vec4 wp = world * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vNormal = normalize((world * vec4(normal, 0.0)).xyz);
  gl_Position = worldViewProjection * vec4(position, 1.0);
}
`;

const FRAGMENT_SHADER = `
precision highp float;

varying vec2 vUV;
varying vec3 vWorldPos;
varying vec3 vNormal;

uniform sampler2D splatA; // R=grass, G=forest, B=desert, A=mountain
uniform sampler2D splatB; // R=snow,  G=water,  B=swamp,  A=unused

uniform sampler2D texGrass;
uniform sampler2D texForest;
uniform sampler2D texDesert;
uniform sampler2D texMountain;
uniform sampler2D texSnow;
uniform sampler2D texWater;
uniform sampler2D texSwamp;

uniform vec3 sunDir;
uniform float tileRepeat;
uniform vec3 uThemeTint;

void main() {
  vec4 wA = texture2D(splatA, vUV);
  vec4 wB = texture2D(splatB, vUV);
  float total = wA.r + wA.g + wA.b + wA.a + wB.r + wB.g + wB.b + 0.0001;

  vec2 tiledUV = vWorldPos.xz * tileRepeat;
  vec3 col =
    texture2D(texGrass, tiledUV).rgb    * wA.r +
    texture2D(texForest, tiledUV).rgb   * wA.g +
    texture2D(texDesert, tiledUV).rgb   * wA.b +
    texture2D(texMountain, tiledUV).rgb * wA.a +
    texture2D(texSnow, tiledUV).rgb     * wB.r +
    texture2D(texWater, tiledUV).rgb    * wB.g +
    texture2D(texSwamp, tiledUV).rgb    * wB.b;
  col /= total;

  // Tri-planar rock projection on steep cliffs to eliminate vertical texture stretching
  vec3 nrm = normalize(vNormal);
  float steep = smoothstep(0.82, 0.52, nrm.y);
  if (steep > 0.01) {
    vec3 cliffX = texture2D(texMountain, vWorldPos.zy * (tileRepeat * 1.15)).rgb;
    vec3 cliffZ = texture2D(texMountain, vWorldPos.xy * (tileRepeat * 1.15)).rgb;
    float blendX = abs(nrm.x) / (abs(nrm.x) + abs(nrm.z) + 0.0001);
    vec3 cliffCol = mix(cliffZ, cliffX, blendX) * 0.92;
    col = mix(col, cliffCol, steep * 0.85);
  }

  // Procedural close-up micro-grain & subtle surface relief normal perturbation
  vec2 g = vWorldPos.xz * 7.5;
  float micro = fract(sin(dot(floor(g), vec2(12.9898, 78.233))) * 43758.5453);
  col *= 0.92 + micro * 0.15;
  vec3 bump = normalize(nrm + vec3((micro - 0.5) * 0.14, 0.0, (0.5 - micro) * 0.14));

  // Directional + warm Mediterranean hemisphere shading + seasonal theme tint
  float ndl = max(dot(bump, normalize(sunDir)), 0.0);
  vec3 skyTint = mix(vec3(0.86, 0.90, 0.96), vec3(1.06, 1.02, 0.93), ndl);
  float light = 0.50 + 0.54 * ndl;
  gl_FragColor = vec4(col * uThemeTint * skyTint * light, 1.0);
}
`;

export class SplatTerrainRenderer {
  private mesh: Mesh | null = null;
  private material: ShaderMaterial | null = null;
  private textures: Texture[] = [];
  private splatTextures: RawTexture[] = [];

  constructor(private scene: Scene, private map: GameMap) {}

  build(): Mesh {
    Effect.ShadersStore['s4wnTerrainVertexShader'] = VERTEX_SHADER;
    Effect.ShadersStore['s4wnTerrainFragmentShader'] = FRAGMENT_SHADER;

    const w = this.map.width;
    const h = this.map.height;
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    for (let z = 0; z < h; z++) {
      for (let x = 0; x < w; x++) {
        const y = this.map.getHeightAt(x, z);
        positions.push(x, y, z);
        uvs.push(x / (w - 1), z / (h - 1));
      }
    }

    for (let z = 0; z < h - 1; z++) {
      for (let x = 0; x < w - 1; x++) {
        const i0 = z * w + x;
        const i1 = i0 + 1;
        const i2 = i0 + w;
        const i3 = i2 + 1;
        // Winding so face normal points +Y (up)
        indices.push(i0, i1, i2);
        indices.push(i1, i3, i2);
      }
    }

    const mesh = new Mesh('terrain', this.scene);
    const vd = new VertexData();
    vd.positions = positions;
    vd.uvs = uvs;
    vd.indices = indices;
    const normals: number[] = [];
    VertexData.ComputeNormals(positions, indices, normals);
    vd.normals = normals;
    vd.applyToMesh(mesh);

    const mat = new ShaderMaterial(
      'terrainSplatMat',
      this.scene,
      { vertex: 's4wnTerrain', fragment: 's4wnTerrain' },
      {
        attributes: ['position', 'normal', 'uv'],
        uniforms: ['world', 'worldViewProjection', 'sunDir', 'tileRepeat', 'uThemeTint'],
        samplers: [
          'splatA', 'splatB',
          'texGrass', 'texForest', 'texDesert', 'texMountain',
          'texSnow', 'texWater', 'texSwamp',
        ],
      },
    );

    const [splatA, splatB] = this.createSplatTextures();
    this.splatTextures.push(splatA, splatB);
    mat.setTexture('splatA', splatA);
    mat.setTexture('splatB', splatB);

    const loadTiled = (url: string): Texture => {
      const tex = new Texture(versionedAssetUrl(url), this.scene);
      tex.wrapU = Texture.WRAP_ADDRESSMODE;
      tex.wrapV = Texture.WRAP_ADDRESSMODE;
      this.textures.push(tex);
      return tex;
    };

    mat.setTexture('texGrass', loadTiled(REQUIRED_ASSETS.terrain.grass));
    mat.setTexture('texForest', loadTiled(REQUIRED_ASSETS.terrain.forest));
    mat.setTexture('texDesert', loadTiled(REQUIRED_ASSETS.terrain.desert));
    mat.setTexture('texMountain', loadTiled(REQUIRED_ASSETS.terrain.mountain));
    mat.setTexture('texSnow', loadTiled(REQUIRED_ASSETS.terrain.snow));
    mat.setTexture('texWater', loadTiled(REQUIRED_ASSETS.terrain.water));
    mat.setTexture('texSwamp', loadTiled(REQUIRED_ASSETS.terrain.swamp));
    mat.setVector3('sunDir', new Vector3(0.45, 0.85, 0.35));
    mat.setFloat('tileRepeat', 0.22);
    mat.setVector3('uThemeTint', new Vector3(1, 1, 1));
    mat.backFaceCulling = false;

    mesh.material = mat;
    mesh.isPickable = false;
    this.mesh = mesh;
    this.material = mat;
    return mesh;
  }

  applyThemeTint(tint: readonly [number, number, number]): void {
    this.material?.setVector3('uThemeTint', new Vector3(tint[0], tint[1], tint[2]));
  }

  private createSplatTextures(): [RawTexture, RawTexture] {
    const w = this.map.width;
    const h = this.map.height;
    const dataA = new Uint8Array(w * h * 4);
    const dataB = new Uint8Array(w * h * 4);

    for (let z = 0; z < h; z++) {
      for (let x = 0; x < w; x++) {
        const idx = (z * w + x) * 4;
        const terrain = this.map.get(x, z)?.terrain ?? Terrain.Grass;
        switch (terrain) {
          case Terrain.Grass:
            dataA[idx] = 255; break;
          case Terrain.Forest:
            dataA[idx + 1] = 255; break;
          case Terrain.Desert:
            dataA[idx + 2] = 255; break;
          case Terrain.Mountain:
            dataA[idx + 3] = 255; break;
          case Terrain.Snow:
            dataB[idx] = 255; break;
          case Terrain.Water:
          case Terrain.DeepWater:
            dataB[idx + 1] = 255; break;
          case Terrain.Swamp:
            dataB[idx + 2] = 255; break;
          default:
            dataA[idx] = 255; break;
        }
      }
    }

    const splatA = RawTexture.CreateRGBATexture(dataA, w, h, this.scene, false, false, Texture.BILINEAR_SAMPLINGMODE, Engine.TEXTURETYPE_UNSIGNED_BYTE);
    const splatB = RawTexture.CreateRGBATexture(dataB, w, h, this.scene, false, false, Texture.BILINEAR_SAMPLINGMODE, Engine.TEXTURETYPE_UNSIGNED_BYTE);
    splatA.wrapU = Texture.CLAMP_ADDRESSMODE;
    splatA.wrapV = Texture.CLAMP_ADDRESSMODE;
    splatB.wrapU = Texture.CLAMP_ADDRESSMODE;
    splatB.wrapV = Texture.CLAMP_ADDRESSMODE;
    return [splatA, splatB];
  }

  getMesh(): Mesh | null {
    return this.mesh;
  }

  setWireframe(enabled: boolean): void {
    if (this.material) {
      this.material.wireframe = enabled;
    }
  }

  rebuild(): void {
    const wasWireframe = this.material?.wireframe ?? false;
    this.dispose();
    this.build();
    if (wasWireframe) this.setWireframe(true);
  }

  dispose(): void {
    this.mesh?.dispose();
    this.material?.dispose();
    for (const t of this.textures) t.dispose();
    for (const s of this.splatTextures) s.dispose();
    this.textures = [];
    this.splatTextures = [];
  }
}
