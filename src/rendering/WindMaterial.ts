/**
 * S4WN v2 — GPU Wind-Swaying Foliage ShaderMaterial (ThinInstance-ready)
 *
 * Animates grass tufts, wildflowers, shoreline reeds, pine canopies, and oak
 * crowns smoothly on the GPU using ThinInstance world matrices (world0..world3).
 * Adds subtle per-instance organic color variation and warm Mediterranean light.
 */

import {
  Scene,
  ShaderMaterial,
  Effect,
  Color3,
  Vector3,
} from '@babylonjs/core';

const VERTEX_SHADER = `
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

  // Bend upper vertices smoothly in a traveling wind wave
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

const FRAGMENT_SHADER = `
precision highp float;

uniform vec3 uBaseColor;
uniform vec3 uSunDir;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform vec3 uCameraPos;

varying vec3 vNormal;
varying vec3 vWorldPos;
varying float vHeightFactor;

void main() {
  // Subtle organic per-instance tint variation from world position
  float h = fract(sin(dot(floor(vWorldPos.xz * 1.3), vec2(12.9898, 78.233))) * 43758.5453);
  vec3 tint = uBaseColor * (0.88 + h * 0.24);
  // Sunlit tips slightly warmer & brighter
  tint *= 0.90 + vHeightFactor * 0.22;

  float ndl = max(dot(normalize(vNormal), normalize(uSunDir)), 0.0);
  vec3 skyTint = mix(vec3(0.84, 0.90, 0.96), vec3(1.06, 1.02, 0.92), ndl);
  vec3 lit = tint * skyTint * (0.56 + 0.48 * ndl);

  if (uFogDensity > 0.0001) {
    float dist = length(vWorldPos - uCameraPos);
    float fogFactor = clamp(exp(-pow(dist * uFogDensity, 2.0)), 0.0, 1.0);
    lit = mix(uFogColor, lit, fogFactor);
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
}

export function createWindMaterial(
  name: string,
  scene: Scene,
  opts: WindMaterialOptions,
): ShaderMaterial {
  if (!Effect.ShadersStore['s4wnWindVertexShader']) {
    Effect.ShadersStore['s4wnWindVertexShader'] = VERTEX_SHADER;
    Effect.ShadersStore['s4wnWindFragmentShader'] = FRAGMENT_SHADER;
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
      ],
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
  if (opts.doubleSided) {
    mat.backFaceCulling = false;
  }

  return mat;
}
