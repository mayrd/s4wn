/**
 * S4WN v2 — Standalone 3D Map Editor Controller
 *
 * Completely decoupled from live match gameplay: zero GameLoop, zero EnemyAI,
 * zero FogOfWar, zero Economy/Units. Renders only the 3D world (terrain, water,
 * forests, scenic props) with free camera pan/zoom and live biome/elevation brushes.
 */

import {
  Engine,
  Scene,
  Vector3,
  Color3,
  Color4,
  HemisphericLight,
  DirectionalLight,
  PointerEventTypes,
} from '@babylonjs/core';
import { Map as GameMap } from '../game/Map';
import { carveScenicRiver } from '../game/ScenicFeatures';
import { Terrain } from '../game/types';
import { EditorTool, BrushRadius, applyMapBrush } from '../game/MapEditorBrush';
import {
  MapEditorHistory,
  MapTileSnapshot,
  captureMapSnapshot,
} from '../game/MapEditorHistory';
import { ThemeId, getVisualTheme } from '../game/VisualThemes';
import { MapSizeOption } from './GameStore';
import { SplatTerrainRenderer } from '../rendering/SplatTerrainRenderer';
import { WaterRenderer } from '../rendering/WaterRenderer';
import { EnvironmentRenderer } from '../rendering/EnvironmentRenderer';
import { ScenicPropsRenderer } from '../rendering/ScenicPropsRenderer';
import { AtmosphereRenderer } from '../rendering/AtmosphereRenderer';
import { CameraController } from './CameraController';
import { PostFxManager } from '../rendering/PostFxManager';
import { GlbAssetCache } from '../rendering/GlbAssetCache';

export interface MapEditorCallbacks {
  onStatus: (msg: string) => void;
  onHistoryChange?: (canUndo: boolean, canRedo: boolean) => void;
}

export class MapEditorController {
  private engine: Engine;
  private scene: Scene;
  private hemiLight: HemisphericLight;
  private sunLight: DirectionalLight;
  private map: GameMap;
  private atmosphereRenderer!: AtmosphereRenderer;
  private terrainRenderer!: SplatTerrainRenderer;
  private waterRenderer!: WaterRenderer;
  private envRenderer!: EnvironmentRenderer;
  private scenicRenderer!: ScenicPropsRenderer;
  private cameraController!: CameraController;
  private postFx!: PostFxManager;
  private glbCache: GlbAssetCache;

  private tool: EditorTool = 'forest';
  private radius: BrushRadius = 2;
  private themeId: ThemeId;
  private mapSize: MapSizeOption;
  private isPainting = false;
  private disposed = false;
  private history = new MapEditorHistory(30);
  private pendingStrokeSnapshot: MapTileSnapshot | null = null;
  private strokeChanged = false;
  private onResize: () => void;
  private onKeyDown: (e: KeyboardEvent) => void;

  constructor(
    private canvas: HTMLCanvasElement,
    initialSize: MapSizeOption = 80,
    initialTheme: ThemeId = 'spring',
    private callbacks: MapEditorCallbacks,
  ) {
    this.mapSize = initialSize;
    this.themeId = initialTheme;

    this.engine = new Engine(canvas, true, { preserveDrawingBuffer: false, stencil: true });
    this.scene = new Scene(this.engine);
    this.scene.skipPointerMovePicking = true;
    this.scene.clearColor = new Color4(0.55, 0.76, 0.94, 1.0);
    this.scene.fogMode = Scene.FOGMODE_EXP2;
    this.scene.fogColor = new Color3(0.68, 0.80, 0.92);
    this.scene.fogDensity = 0.0038;

    this.hemiLight = new HemisphericLight('editorHemi', new Vector3(0, 1, 0), this.scene);
    this.hemiLight.intensity = 0.8;
    this.hemiLight.groundColor = new Color3(0.32, 0.30, 0.22);

    this.sunLight = new DirectionalLight('editorSun', new Vector3(-0.45, -0.85, -0.35), this.scene);
    this.sunLight.intensity = 0.94;

    this.glbCache = new GlbAssetCache(this.scene);

    this.map = this.createFreshMap(initialSize);
    this.cameraController = new CameraController(
      this.scene,
      canvas,
      this.map,
      Math.floor(this.map.width * 0.5),
      Math.floor(this.map.height * 0.5),
    );
    this.postFx = new PostFxManager(this.scene, this.cameraController.camera, this.sunLight, this.engine);
    const isLow = this.postFx.getTier() === 'low';

    this.atmosphereRenderer = new AtmosphereRenderer(this.scene);
    this.atmosphereRenderer.setLowQuality(isLow);
    this.atmosphereRenderer.build();

    this.buildWorldRenderers();
    this.applyTheme(this.themeId);

    // Preload sculpted nature GLBs asynchronously
    void this.glbCache.preloadNations([]).then(() => {
      if (this.disposed) return;
      this.envRenderer.rebuild();
      this.envRenderer.applyTheme(getVisualTheme(this.themeId));
      this.scenicRenderer.rebuild();
    });

    this.wirePointerPainting();

    this.onResize = () => this.engine.resize();
    window.addEventListener('resize', this.onResize);

    this.onKeyDown = (e: KeyboardEvent) => {
      if (this.disposed) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (!(e.ctrlKey || e.metaKey)) return;
      const key = e.key.toLowerCase();
      if (key === 'z' && !e.shiftKey) {
        e.preventDefault();
        this.undo();
      } else if (key === 'y' || (key === 'z' && e.shiftKey)) {
        e.preventDefault();
        this.redo();
      }
    };
    window.addEventListener('keydown', this.onKeyDown);

    this.engine.runRenderLoop(() => {
      if (this.disposed) return;
      const dt = Math.min(0.05, this.engine.getDeltaTime() / 1000);
      this.cameraController.update(dt);
      const camPos = this.cameraController.getTargetXZ();
      this.atmosphereRenderer.update(dt);
      this.postFx.updateShadowFocus(camPos.x, camPos.z);
      this.terrainRenderer.updateShadowMatrix(
        this.postFx.getShadowTransformMatrix(),
        this.postFx.getShadowDepthValues(),
      );
      this.terrainRenderer.update(dt);
      this.waterRenderer.update(dt);
      this.envRenderer.update(dt);
      this.scenicRenderer.update(dt, []);
      this.scene.render();
    });
  }

  private createFreshMap(size: MapSizeOption): GameMap {
    const map = new GameMap(size, size, 'demo');
    carveScenicRiver(map);
    return map;
  }

  private buildWorldRenderers(): void {
    this.terrainRenderer?.dispose();
    this.waterRenderer?.dispose();
    this.envRenderer?.dispose();
    this.scenicRenderer?.dispose();

    const highQuality = this.postFx ? this.postFx.getTier() !== 'low' : false;
    this.terrainRenderer = new SplatTerrainRenderer(this.scene, this.map, highQuality ? 2 : 1);
    this.terrainRenderer.setLowQuality(!highQuality);
    this.terrainRenderer.build();
    this.terrainRenderer.setShadowSource(
      this.postFx.getShadowMap(),
      this.postFx.getShadowMapSize(),
      this.postFx.isShadowFloat(),
    );

    this.waterRenderer = new WaterRenderer(this.scene, this.map.width, this.map.height, this.map);
    this.waterRenderer.setLowQuality(!highQuality);
    this.waterRenderer.build();

    this.envRenderer = new EnvironmentRenderer(
      this.scene,
      this.map,
      this.glbCache,
      null,
      (mesh) => this.postFx.registerShadowCaster(mesh),
    );
    this.envRenderer.setLowQuality(!highQuality);
    this.envRenderer.build();

    this.scenicRenderer = new ScenicPropsRenderer(this.scene, this.map, this.glbCache);
    this.scenicRenderer.build();
  }

  private notifyHistory(): void {
    this.callbacks.onHistoryChange?.(this.history.canUndo(), this.history.canRedo());
  }

  private wirePointerPainting(): void {
    this.scene.onPointerObservable.add((info) => {
      const ev = info.event as PointerEvent;
      if (info.type === PointerEventTypes.POINTERDOWN && ev.button === 0) {
        this.isPainting = true;
        this.pendingStrokeSnapshot = captureMapSnapshot(this.map);
        this.strokeChanged = false;
        this.paintAtScreen(ev.clientX, ev.clientY);
      } else if (info.type === PointerEventTypes.POINTERMOVE && this.isPainting) {
        this.paintAtScreen(ev.clientX, ev.clientY);
      } else if (info.type === PointerEventTypes.POINTERUP) {
        if (this.isPainting) {
          this.isPainting = false;
          if (this.strokeChanged && this.pendingStrokeSnapshot) {
            this.history.pushSnapshot(this.pendingStrokeSnapshot);
            this.notifyHistory();
          }
          this.pendingStrokeSnapshot = null;
          this.strokeChanged = false;
          this.waterRenderer.rebuild();
          this.waterRenderer.applyTheme(getVisualTheme(this.themeId));
        }
      }
    });
  }

  private screenToWorldTile(clientX: number, clientY: number): { tx: number; tz: number } | null {
    const rect = this.canvas.getBoundingClientRect();
    const ray = this.scene.createPickingRay(
      clientX - rect.left,
      clientY - rect.top,
      null,
      this.cameraController.camera,
    );
    if (Math.abs(ray.direction.y) < 1e-4) return null;
    // Ray-march slightly to hit elevated terrain accurately
    const tPlane = -ray.origin.y / ray.direction.y;
    if (tPlane <= 0) return null;
    const hit = ray.origin.add(ray.direction.scale(tPlane));
    const tx = Math.round(hit.x);
    const tz = Math.round(hit.z);
    if (tx < 1 || tz < 1 || tx >= this.map.width - 1 || tz >= this.map.height - 1) return null;
    return { tx, tz };
  }

  private paintAtScreen(clientX: number, clientY: number): void {
    const pos = this.screenToWorldTile(clientX, clientY);
    if (!pos) return;
    const changed = applyMapBrush(this.map, pos.tx, pos.tz, this.tool, this.radius);
    if (changed > 0) {
      this.strokeChanged = true;
      this.terrainRenderer.rebuild();
      this.terrainRenderer.applyTheme(getVisualTheme(this.themeId));
    }
  }

  undo(): boolean {
    if (!this.history.undo(this.map)) return false;
    const theme = getVisualTheme(this.themeId);
    this.terrainRenderer.rebuild();
    this.terrainRenderer.applyTheme(theme);
    this.waterRenderer.rebuild();
    this.waterRenderer.applyTheme(theme);
    this.notifyHistory();
    this.callbacks.onStatus('↩ Undid brush stroke');
    return true;
  }

  redo(): boolean {
    if (!this.history.redo(this.map)) return false;
    const theme = getVisualTheme(this.themeId);
    this.terrainRenderer.rebuild();
    this.terrainRenderer.applyTheme(theme);
    this.waterRenderer.rebuild();
    this.waterRenderer.applyTheme(theme);
    this.notifyHistory();
    this.callbacks.onStatus('↪ Redid brush stroke');
    return true;
  }

  setTool(tool: EditorTool): void {
    this.tool = tool;
  }

  setRadius(radius: BrushRadius): void {
    this.radius = radius;
  }

  applyTheme(themeId: ThemeId): void {
    this.themeId = themeId;
    const theme = getVisualTheme(themeId);
    this.scene.clearColor = new Color4(theme.skyColor[0], theme.skyColor[1], theme.skyColor[2], 1.0);
    this.scene.fogColor = new Color3(theme.fogColor[0], theme.fogColor[1], theme.fogColor[2]);
    this.hemiLight.intensity = theme.hemiIntensity;
    this.sunLight.intensity = theme.sunIntensity;
    this.atmosphereRenderer.applyTheme(theme);
    this.terrainRenderer.applyTheme(theme);
    this.waterRenderer.applyTheme(theme);
    this.envRenderer.applyTheme(theme);
  }

  regenerateMap(size: MapSizeOption = this.mapSize): void {
    this.mapSize = size;
    this.map = this.createFreshMap(size);
    this.history.clear();
    this.notifyHistory();
    this.buildWorldRenderers();
    this.applyTheme(this.themeId);
    this.cameraController.focusOn(Math.floor(size * 0.5), Math.floor(size * 0.5));
    this.callbacks.onStatus(`Generated fresh ${size}×${size} map`);
  }

  rebuildNature(): void {
    this.envRenderer.rebuild();
    this.envRenderer.applyTheme(getVisualTheme(this.themeId));
    this.scenicRenderer.rebuild();
    this.callbacks.onStatus('Rebuilt forests, foliage, and scenic props');
  }

  serializeMapJson(): string {
    const tiles: Array<{ t: Terrain; e: number }> = [];
    for (let y = 0; y < this.map.height; y++) {
      for (let x = 0; x < this.map.width; x++) {
        const tile = this.map.get(x, y);
        tiles.push({ t: tile?.terrain ?? Terrain.Grass, e: tile?.elevation ?? 1 });
      }
    }
    return JSON.stringify({
      version: 2,
      width: this.map.width,
      height: this.map.height,
      theme: this.themeId,
      tiles,
    });
  }

  exportMapJson(): void {
    const payload = this.serializeMapJson();
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `s4wn-custom-map-${this.map.width}x${this.map.height}.json`;
    a.click();
    URL.revokeObjectURL(url);
    this.callbacks.onStatus(`Exported ${this.map.width}×${this.map.height} map (.json)`);
  }

  importMapJson(json: string): void {
    try {
      const parsed = JSON.parse(json) as {
        width?: number;
        height?: number;
        theme?: ThemeId;
        tiles?: Array<{ t: Terrain; e: number }>;
      };
      if (!parsed.width || !parsed.height || !Array.isArray(parsed.tiles)) {
        this.callbacks.onStatus('Invalid map JSON format');
        return;
      }
      const next = new GameMap(parsed.width, parsed.height);
      let idx = 0;
      for (let y = 0; y < parsed.height; y++) {
        for (let x = 0; x < parsed.width; x++) {
          const entry = parsed.tiles[idx++];
          const tile = next.get(x, y);
          if (tile && entry) {
            tile.terrain = entry.t;
            tile.elevation = entry.e;
          }
        }
      }
      this.map = next;
      this.mapSize = (parsed.width === 64 || parsed.width === 100 ? parsed.width : 80) as MapSizeOption;
      this.history.clear();
      this.notifyHistory();
      this.buildWorldRenderers();
      if (parsed.theme) this.themeId = parsed.theme;
      this.applyTheme(this.themeId);
      this.cameraController.focusOn(Math.floor(parsed.width * 0.5), Math.floor(parsed.height * 0.5));
      this.callbacks.onStatus(`Loaded ${parsed.width}×${parsed.height} custom map`);
    } catch {
      this.callbacks.onStatus('Failed to parse map JSON');
    }
  }

  dispose(): void {
    this.disposed = true;
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('keydown', this.onKeyDown);
    this.terrainRenderer?.dispose();
    this.atmosphereRenderer?.dispose();
    this.waterRenderer?.dispose();
    this.envRenderer?.dispose();
    this.scenicRenderer?.dispose();
    this.postFx?.dispose();
    this.cameraController?.dispose();
    this.glbCache?.dispose();
    this.scene.dispose();
    this.engine.dispose();
  }
}
