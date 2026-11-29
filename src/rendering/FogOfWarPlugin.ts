/**
 * S4WN v2 — World-Space Fog-of-War Material Plugin (Babylon.js MaterialPluginBase)
 *
 * Injects zero-parallax world-XZ Fog-of-War sampling into any StandardMaterial or
 * PBRMaterial (including GLB ThinInstance trees, bushes, boulders, bridges, props,
 * and wildlife).
 * - Unexplored tiles (alpha > 0.94): fragments are discarded so tall trees never poke
 *   through the darkness shroud or silhouette against hillcrest skies.
 * - Explored-but-unseen tiles: smoothly dimmed into the shroud color.
 * - Visible tiles (or when F3 Fog is toggled OFF): rendered untouched.
 */

import {
  Material,
  MaterialDefines,
  MaterialPluginBase,
  RawTexture,
  UniformBuffer,
  Nullable,
  AbstractEngine,
  Scene,
  SubMesh,
} from '@babylonjs/core';

export class FogOfWarMaterialPlugin extends MaterialPluginBase {
  private fowTex: RawTexture;
  private mapW: number;
  private mapH: number;

  constructor(material: Material, fowTex: RawTexture, mapWidth: number, mapHeight: number) {
    super(material, 'S4WNFogOfWar', 200, { S4WN_FOW: false });
    this.fowTex = fowTex;
    this.mapW = Math.max(1, mapWidth - 1);
    this.mapH = Math.max(1, mapHeight - 1);
    this._enable(true);
  }

  override getClassName(): string {
    return 'FogOfWarMaterialPlugin';
  }

  override prepareDefines(defines: MaterialDefines): void {
    defines['S4WN_FOW'] = true;
  }

  override getSamplers(samplers: string[]): void {
    samplers.push('s4wnFowTex');
  }

  override getUniforms(): {
    ubo: Array<{ name: string; size: number; type: string }>;
  } {
    return {
      ubo: [{ name: 'uS4wnFowSize', size: 2, type: 'vec2' }],
    };
  }

  override bindForSubMesh(
    uniformBuffer: UniformBuffer,
    scene: Scene,
    _engine: AbstractEngine,
    _subMesh: SubMesh,
  ): void {
    if (!uniformBuffer.useUbo || !this._material.isFrozen || !uniformBuffer.isSync) {
      uniformBuffer.updateFloat2('uS4wnFowSize', this.mapW, this.mapH);
    }
    if (scene.texturesEnabled) {
      uniformBuffer.setTexture('s4wnFowTex', this.fowTex);
    }
  }

  override getCustomCode(shaderType: string): Nullable<{ [pointName: string]: string }> {
    if (shaderType === 'fragment') {
      return {
        CUSTOM_FRAGMENT_DEFINITIONS: `
          #ifdef S4WN_FOW
            uniform sampler2D s4wnFowTex;
          #endif
        `,
        CUSTOM_FRAGMENT_MAIN_END: `
          #ifdef S4WN_FOW
            vec2 _s4wnFowUV = clamp(vPositionW.xz / uS4wnFowSize, 0.0, 1.0);
            vec4 _s4wnFow = texture2D(s4wnFowTex, _s4wnFowUV);
            if (_s4wnFow.a > 0.94) discard;
            gl_FragColor.rgb = mix(gl_FragColor.rgb, _s4wnFow.rgb, _s4wnFow.a);
          #endif
        `,
      };
    }
    return null;
  }
}

/**
 * Safely attach the world-space Fog-of-War plugin to any StandardMaterial or PBRMaterial.
 * Idempotent: skips if already attached or if no fog texture is present (e.g. Map Editor).
 */
export function attachFogOfWarPlugin(
  material: Material | null | undefined,
  fowTex: RawTexture | null | undefined,
  mapWidth: number,
  mapHeight: number,
): void {
  if (!material || !fowTex) return;
  if (material.pluginManager?.getPlugin('S4WNFogOfWar')) return;
  if (material.isFrozen) {
    material.unfreeze();
  }
  new FogOfWarMaterialPlugin(material, fowTex, mapWidth, mapHeight);
}
