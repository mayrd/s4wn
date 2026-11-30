/**
 * S4WN v2 — Anno 1800 Atmospheric Sky Dome & Procedural PBR Sky IBL
 *
 * - Procedural 6-face sky/sun/ground-bounce RawCubeTexture bound to
 *   `scene.environmentTexture` so all 106 glTF 2.0 PBR buildings, units, ships,
 *   and sculpted nature assets catch authentic sky reflections & metallic sheen.
 * - Rayleigh/Mie atmospheric sky dome with glowing solar halo, horizon haze,
 *   and soft layered drifting cumulus clouds (replaces legacy oval sphere clouds).
 * - Syncs dynamically with VisualThemes and the Day/Dusk cycle.
 * - SwiftShader ('low' tier) safe: skips IBL cubemap upload and uses fast sky fill.
 */

import {
  Scene,
  Mesh,
  MeshBuilder,
  ShaderMaterial,
  Effect,
  RawCubeTexture,
  Engine,
  Texture,
  Color3,
  Vector3,
} from '@babylonjs/core';
import { VisualTheme } from '../game/VisualThemes';

const SKY_VERTEX = `
precision highp float;
attribute vec3 position;
uniform mat4 worldViewProjection;
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  gl_Position = worldViewProjection * vec4(position, 1.0);
}
`;

const SKY_FRAGMENT = `
precision highp float;
varying vec3 vDir;

uniform vec3 uSkyZenith;
uniform vec3 uHorizonColor;
uniform vec3 uGroundColor;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uTime;
uniform float uDusk;
uniform float uLowQuality;

float hash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.5);
  return fract(p.x * p.y);
}

float vNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float cloudFbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * vNoise(p);
    p = p * 2.04 + vec2(13.7, 7.3);
    a *= 0.5;
  }
  return v;
}

void main() {
  vec3 d = normalize(vDir);
  float elev = d.y;

  // Rayleigh vertical sky gradient with warm dusk shift
  vec3 zenith = mix(uSkyZenith, vec3(0.14, 0.17, 0.34), uDusk * 0.78);
  vec3 horizon = mix(uHorizonColor, vec3(0.95, 0.52, 0.28), uDusk * 0.72);

  float hFactor = pow(clamp(1.0 - max(elev, 0.0), 0.0, 1.0), 2.6);
  vec3 sky = mix(zenith, horizon, hFactor);

  // Below horizon softly blends into sea/ground bounce
  if (elev < 0.0) {
    sky = mix(horizon, uGroundColor, clamp(-elev * 3.5, 0.0, 1.0));
  }

  // Mie solar glow + crisp sun disc
  vec3 sunD = normalize(uSunDir);
  float sunCos = max(dot(d, sunD), 0.0);
  vec3 sunTint = mix(uSunColor, vec3(1.0, 0.62, 0.30), uDusk * 0.75);
  float mieHalo = pow(sunCos, 10.0) * 0.28 + pow(sunCos, 96.0) * 0.55;
  float sunDisc = smoothstep(0.9985, 0.9996, sunCos) * 1.1;
  sky += sunTint * (mieHalo + sunDisc) * smoothstep(-0.04, 0.10, elev);

  // Soft painterly drifting cumulus clouds on upper hemisphere (skipped on SwiftShader low tier)
  if (uLowQuality < 0.5 && elev > 0.035) {
    vec2 cloudUV = (d.xz / (elev + 0.24)) * 0.85 + vec2(uTime * 0.014, uTime * 0.008);
    float c = cloudFbm(cloudUV);
    float cloudMask = smoothstep(0.50, 0.76, c) * smoothstep(0.035, 0.24, elev) * (1.0 - smoothstep(0.75, 0.98, elev) * 0.35);

    // Sunlit warm cream tops vs cool lavender-blue cloud undersides
    float rim = clamp(0.45 + sunCos * 0.55, 0.0, 1.0);
    vec3 cloudLight = mix(vec3(0.98, 0.98, 0.96), vec3(1.0, 0.76, 0.54), uDusk * 0.72);
    vec3 cloudShadow = mix(vec3(0.66, 0.74, 0.86), vec3(0.42, 0.34, 0.48), uDusk * 0.75);
    vec3 cloudCol = mix(cloudShadow, cloudLight, smoothstep(0.48, 0.78, c) * 0.65 + rim * 0.35);
    sky = mix(sky, cloudCol, cloudMask * 0.72);
  }

  gl_FragColor = vec4(sky, 1.0);
}
`;

export class AtmosphereRenderer {
  private skyDome: Mesh | null = null;
  private skyMat: ShaderMaterial | null = null;
  private envCube: RawCubeTexture | null = null;
  private elapsed = 0;
  private lowQuality = false;
  private duskAmount = 0;
  private lastTheme: VisualTheme | null = null;
  private sunDir = new Vector3(0.48, 0.78, 0.36).normalize();

  constructor(private scene: Scene) {}

  setLowQuality(low: boolean): void {
    this.lowQuality = low;
    this.skyMat?.setFloat('uLowQuality', low ? 1.0 : 0.0);
    this.skyDome?.setEnabled(!low);
    if (low) {
      this.disposeIbl();
    } else if (!this.envCube && this.lastTheme) {
      this.rebuildIbl(this.lastTheme);
    }
  }

  build(): void {
    Effect.ShadersStore['s4wnSkyVertexShader'] = SKY_VERTEX;
    Effect.ShadersStore['s4wnSkyFragmentShader'] = SKY_FRAGMENT;

    const dome = MeshBuilder.CreateSphere(
      's4wn-sky-dome',
      { diameter: 420, segments: 20, sideOrientation: Mesh.BACKSIDE },
      this.scene,
    );
    dome.infiniteDistance = true;
    dome.isPickable = false;
    dome.applyFog = false;

    const mat = new ShaderMaterial(
      's4wn-sky-mat',
      this.scene,
      { vertex: 's4wnSky', fragment: 's4wnSky' },
      {
        attributes: ['position'],
        uniforms: [
          'worldViewProjection',
          'uSkyZenith',
          'uHorizonColor',
          'uGroundColor',
          'uSunDir',
          'uSunColor',
          'uTime',
          'uDusk',
          'uLowQuality',
        ],
      },
    );
    mat.backFaceCulling = true;
    mat.disableDepthWrite = true;
    mat.setColor3('uSkyZenith', new Color3(0.32, 0.58, 0.88));
    mat.setColor3('uHorizonColor', new Color3(0.74, 0.84, 0.94));
    mat.setColor3('uGroundColor', new Color3(0.24, 0.32, 0.26));
    mat.setVector3('uSunDir', this.sunDir);
    mat.setColor3('uSunColor', new Color3(1.0, 0.96, 0.86));
    mat.setFloat('uTime', 0);
    mat.setFloat('uDusk', 0);
    mat.setFloat('uLowQuality', this.lowQuality ? 1.0 : 0.0);

    dome.material = mat;
    dome.setEnabled(!this.lowQuality);
    this.skyDome = dome;
    this.skyMat = mat;
  }

  applyTheme(theme: VisualTheme): void {
    this.lastTheme = theme;
    if (this.skyMat) {
      this.skyMat.setColor3(
        'uSkyZenith',
        new Color3(theme.skyColor[0] * 0.72, theme.skyColor[1] * 0.84, theme.skyColor[2] * 1.02),
      );
      this.skyMat.setColor3('uHorizonColor', new Color3(...theme.fogColor));
      this.skyMat.setColor3('uGroundColor', new Color3(...theme.hemiGround));
      this.skyMat.setColor3('uSunColor', new Color3(...theme.sunColor));
    }
    if (!this.lowQuality) {
      this.rebuildIbl(theme);
    }
  }

  setDuskAmount(dusk: number): void {
    this.duskAmount = Math.max(0, Math.min(1, dusk));
    this.skyMat?.setFloat('uDusk', this.duskAmount);
    const sunElev = 0.78 - this.duskAmount * 0.54;
    this.sunDir.set(0.52 + this.duskAmount * 0.28, sunElev, 0.34).normalize();
    this.skyMat?.setVector3('uSunDir', this.sunDir);
    if (!this.lowQuality) {
      this.scene.environmentIntensity = 0.86 - this.duskAmount * 0.34;
    }
  }

  getSunDirection(): Vector3 {
    return this.sunDir;
  }

  /**
   * Build a 6-face procedural sky + sun + ground-bounce RawCubeTexture for PBR IBL.
   * Gives all 106 glTF buildings, units, armor, and roofs warm Anno-1800 sky bounce.
   */
  private rebuildIbl(theme: VisualTheme): void {
    this.disposeIbl();
    const size = 32;
    const faces: Uint8Array[] = [];

    const zenith: [number, number, number] = [
      theme.skyColor[0] * 0.78,
      theme.skyColor[1] * 0.88,
      theme.skyColor[2] * 1.04,
    ];
    const horizon: [number, number, number] = [theme.fogColor[0], theme.fogColor[1], theme.fogColor[2]];
    const ground: [number, number, number] = [
      theme.hemiGround[0] * 1.15,
      theme.hemiGround[1] * 1.15,
      theme.hemiGround[2] * 1.1,
    ];
    const sunCol: [number, number, number] = [theme.sunColor[0], theme.sunColor[1], theme.sunColor[2]];
    const sx = this.sunDir.x;
    const sy = this.sunDir.y;
    const sz = this.sunDir.z;

    // Face order in WebGL / Babylon RawCubeTexture: +X, -X, +Y, -Y, +Z, -Z
    const dirForFace = (face: number, u: number, v: number): [number, number, number] => {
      switch (face) {
        case 0: return [1, -v, -u];   // +X
        case 1: return [-1, -v, u];   // -X
        case 2: return [u, 1, v];     // +Y
        case 3: return [u, -1, -v];   // -Y
        case 4: return [u, -v, 1];    // +Z
        default: return [-u, -v, -1]; // -Z
      }
    };

    for (let f = 0; f < 6; f++) {
      const buf = new Uint8Array(size * size * 4);
      for (let py = 0; py < size; py++) {
        const v = ((py + 0.5) / size) * 2 - 1;
        for (let px = 0; px < size; px++) {
          const u = ((px + 0.5) / size) * 2 - 1;
          const [dx, dy, dz] = dirForFace(f, u, v);
          const len = Math.hypot(dx, dy, dz) || 1;
          const nx = dx / len;
          const ny = dy / len;
          const nz = dz / len;

          let r: number;
          let g: number;
          let b: number;
          if (ny >= 0) {
            const t = Math.pow(1 - ny, 2.0);
            r = zenith[0] * (1 - t) + horizon[0] * t;
            g = zenith[1] * (1 - t) + horizon[1] * t;
            b = zenith[2] * (1 - t) + horizon[2] * t;
          } else {
            const t = Math.min(1, -ny * 2.2);
            r = horizon[0] * (1 - t) + ground[0] * t;
            g = horizon[1] * (1 - t) + ground[1] * t;
            b = horizon[2] * (1 - t) + ground[2] * t;
          }

          // Broad warm sun hotspot so PBR metallic armor, gold & roofs catch crisp specular highlights
          const sunDot = Math.max(0, nx * sx + ny * sy + nz * sz);
          const glow = Math.pow(sunDot, 12) * 0.55 + Math.pow(sunDot, 64) * 1.1;
          r = Math.min(1, r + sunCol[0] * glow);
          g = Math.min(1, g + sunCol[1] * glow);
          b = Math.min(1, b + sunCol[2] * glow);

          const idx = (py * size + px) * 4;
          buf[idx] = Math.round(r * 255);
          buf[idx + 1] = Math.round(g * 255);
          buf[idx + 2] = Math.round(b * 255);
          buf[idx + 3] = 255;
        }
      }
      faces.push(buf);
    }

    try {
      const cube = new RawCubeTexture(
        this.scene,
        faces,
        size,
        Engine.TEXTUREFORMAT_RGBA,
        Engine.TEXTURETYPE_UNSIGNED_BYTE,
        true,
        false,
        Texture.TRILINEAR_SAMPLINGMODE,
      );
      this.envCube = cube;
      this.scene.environmentTexture = cube;
      this.scene.environmentIntensity = 0.86 - this.duskAmount * 0.34;
    } catch {
      this.envCube = null;
    }
  }

  update(dt: number): void {
    this.elapsed += dt;
    this.skyMat?.setFloat('uTime', this.elapsed);
  }

  private disposeIbl(): void {
    if (this.envCube) {
      if (this.scene.environmentTexture === this.envCube) {
        this.scene.environmentTexture = null;
      }
      this.envCube.dispose();
      this.envCube = null;
    }
  }

  dispose(): void {
    this.disposeIbl();
    this.skyDome?.dispose();
    this.skyMat?.dispose();
    this.skyDome = null;
    this.skyMat = null;
  }
}
