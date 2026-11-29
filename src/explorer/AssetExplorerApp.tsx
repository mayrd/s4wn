/**
 * S4WN v2 — Decoupled Dev-Only Asset Explorer (?explorer=1)
 *
 * Loaded lazily ONLY when ?explorer=1 is present in the URL.
 * Completely independent of GameController and the main game UI.
 */

import { useEffect, useRef, useState } from 'preact/hooks';
import {
  Engine,
  Scene,
  ArcRotateCamera,
  HemisphericLight,
  DirectionalLight,
  Vector3,
  Color3,
  Color4,
  SceneLoader,
  MeshBuilder,
  StandardMaterial,
  PBRMaterial,
  TransformNode,
} from '@babylonjs/core';
import '@babylonjs/loaders/glTF';
import {
  MODEL_CATALOG,
  ModelCatalogEntry,
  RESOURCE_MODEL_CATALOG,
  ResourceCatalogEntry,
  NATURE_MODEL_CATALOG,
  NatureCatalogEntry,
  SPECIALIST_MODEL_CATALOG,
  SpecialistCatalogEntry,
  ALL_NATIONS,
  NATION_META,
  PlayableNation,
  versionedAssetUrl,
} from '../app/AssetManifest';
import { PROCEDURAL_MODEL_CATALOG, ProceduralModelEntry } from './ProceduralPropsCatalog';
import { BuildingType } from '../economy/types';
import {
  BuildingAnimRig,
  attachBuildingAnimation,
  updateBuildingAnimation,
} from '../rendering/BuildingAnimations';
import { useTranslation } from '../i18n/i18n';

function resolveExplorerBuildingType(id: string): BuildingType | null {
  const key = id.toLowerCase();
  if (key.includes('castle')) return BuildingType.Castle;
  if (key.includes('guard_tower')) return BuildingType.GuardTower;
  if (key.includes('barracks')) return BuildingType.Barracks;
  if (key.includes('woodcutter')) return BuildingType.Woodcutter;
  if (key.includes('sawmill')) return BuildingType.Sawmill;
  if (key.includes('farm')) return BuildingType.Farm;
  if (key.includes('mill') && !key.includes('sawmill')) return BuildingType.Mill;
  if (key.includes('bakery')) return BuildingType.Bakery;
  if (key.includes('mine')) return BuildingType.CoalMine;
  if (key.includes('smelter')) return BuildingType.IronSmelter;
  if (key.includes('weaponsmith')) return BuildingType.Weaponsmith;
  if (key.includes('apiary')) return BuildingType.Apiary;
  if (key.includes('mead_maker') || key.includes('distillery') || key.includes('oil_press')) return BuildingType.MeadMaker;
  if (key.includes('storage')) return BuildingType.StorageYard;
  if (key.includes('residence')) return BuildingType.SmallResidence;
  return null;
}

interface ModelStats {
  meshes: number;
  vertices: number;
  status: string;
}

type ExplorerFilter = 'all' | PlayableNation | 'resources' | 'world';

type ExplorerItem =
  | { kind: 'glb'; id: string; label: string; subtitle: string; filterGroup: PlayableNation | 'resources' | 'world'; url: string; entry?: ModelCatalogEntry | ResourceCatalogEntry | NatureCatalogEntry | SpecialistCatalogEntry }
  | { kind: 'procedural'; id: string; label: string; subtitle: string; filterGroup: 'world'; entry: ProceduralModelEntry };

const ALL_EXPLORER_ITEMS: ExplorerItem[] = [
  ...MODEL_CATALOG.map((entry): ExplorerItem => ({
    kind: 'glb',
    id: entry.id,
    label: entry.label,
    subtitle: `${entry.nation} · ${entry.category}`,
    filterGroup: entry.nation,
    url: entry.url,
    entry,
  })),
  ...SPECIALIST_MODEL_CATALOG.map((entry): ExplorerItem => ({
    kind: 'glb',
    id: entry.id,
    label: entry.label,
    subtitle: 'specialist · unit .glb',
    filterGroup: 'world',
    url: entry.url,
    entry,
  })),
  ...RESOURCE_MODEL_CATALOG.map((entry): ExplorerItem => ({
    kind: 'glb',
    id: entry.id,
    label: entry.label,
    subtitle: 'resource · .glb',
    filterGroup: 'resources',
    url: entry.url,
    entry,
  })),
  ...NATURE_MODEL_CATALOG.map((entry): ExplorerItem => ({
    kind: 'glb',
    id: entry.id,
    label: entry.label,
    subtitle: 'nature · .glb',
    filterGroup: 'world',
    url: entry.url,
    entry,
  })),
  ...PROCEDURAL_MODEL_CATALOG.map((entry): ExplorerItem => ({
    kind: 'procedural',
    id: entry.id,
    label: entry.label,
    subtitle: `${entry.category} · 3D prop`,
    filterGroup: 'world',
    entry,
  })),
];

export function AssetExplorerApp() {
  const { t } = useTranslation();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [filter, setFilter] = useState<ExplorerFilter>('all');
  const [selected, setSelected] = useState<ExplorerItem>(ALL_EXPLORER_ITEMS[0]);
  const [wireframe, setWireframe] = useState(false);
  const [enemyTint, setEnemyTint] = useState(false);
  const [animated, setAnimated] = useState(true);
  const [stats, setStats] = useState<ModelStats>({ meshes: 0, vertices: 0, status: 'Loading...' });

  const filteredModels = filter === 'all'
    ? ALL_EXPLORER_ITEMS
    : ALL_EXPLORER_ITEMS.filter((m) => m.filterGroup === filter);

  const sceneRef = useRef<Scene | null>(null);
  const animatedRef = useRef(true);
  animatedRef.current = animated;
  const loadedDisposablesRef = useRef<Array<{ dispose(): void }>>([]);
  const buildingRigRef = useRef<BuildingAnimRig | null>(null);
  const unitJointsRef = useRef<Record<string, TransformNode>>({});

  // Boot standalone Babylon.js turntable scene once
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const engine = new Engine(canvas, true);
    const scene = new Scene(engine);
    scene.clearColor = new Color4(0.11, 0.13, 0.16, 1.0);
    sceneRef.current = scene;

    const cam = new ArcRotateCamera('explorer-cam', Math.PI / 4, 1.05, 5.5, new Vector3(0, 1, 0), scene);
    cam.attachControl(canvas, true);
    cam.lowerRadiusLimit = 1.5;
    cam.upperRadiusLimit = 18;
    cam.wheelPrecision = 20;

    const hemi = new HemisphericLight('exp-hemi', new Vector3(0, 1, 0), scene);
    hemi.intensity = 0.85;
    const dir = new DirectionalLight('exp-dir', new Vector3(-0.5, -1, -0.4), scene);
    dir.intensity = 0.9;

    const pedestal = MeshBuilder.CreateCylinder('pedestal', { diameter: 3.6, height: 0.12, tessellation: 32 }, scene);
    pedestal.position.y = -0.06;
    const pedMat = new StandardMaterial('pedestal-mat', scene);
    pedMat.diffuseColor = new Color3(0.24, 0.26, 0.30);
    pedMat.specularColor = Color3.Black();
    pedestal.material = pedMat;

    const onResize = () => engine.resize();
    window.addEventListener('resize', onResize);

    let elapsed = 0;
    engine.runRenderLoop(() => {
      const dt = Math.min(0.05, engine.getDeltaTime() / 1000);
      if (animatedRef.current) {
        elapsed += dt;
        cam.alpha += 0.004;
        if (buildingRigRef.current) {
          updateBuildingAnimation(buildingRigRef.current, dt, elapsed, true, true, 0);
        }
        const joints = unitJointsRef.current;
        if (joints.leg_l && joints.leg_r) {
          const swing = Math.sin(elapsed * 5.2) * 0.55;
          joints.leg_l.rotation.x = swing;
          joints.leg_r.rotation.x = -swing;
          if (joints.arm_l) joints.arm_l.rotation.x = -swing * 0.85;
          if (joints.arm_r) joints.arm_r.rotation.x = swing * 0.85;
          if (joints.torso) joints.torso.position.y = Math.abs(Math.sin(elapsed * 5.2)) * 0.04;
        }
      }
      scene.render();
    });

    return () => {
      window.removeEventListener('resize', onResize);
      scene.dispose();
      engine.dispose();
      sceneRef.current = null;
    };
  }, []);

  // Load selected .glb or procedural 3D prop into turntable scene
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    let cancelled = false;

    for (const d of loadedDisposablesRef.current) d.dispose();
    loadedDisposablesRef.current = [];
    buildingRigRef.current = null;
    unitJointsRef.current = {};
    setStats({ meshes: 0, vertices: 0, status: 'Loading...' });

    if (selected.kind === 'procedural') {
      const built = selected.entry.build(scene);
      loadedDisposablesRef.current = built.disposables;
      let totalVerts = 0;
      for (const m of built.meshes) {
        totalVerts += m.getTotalVertices();
        if (m.material) {
          m.material.wireframe = wireframe;
        }
      }
      setStats({ meshes: built.meshes.length, vertices: totalVerts, status: 'Loaded' });
      return () => {
        cancelled = true;
      };
    }

    const slash = selected.url.lastIndexOf('/');
    const rootUrl = selected.url.slice(0, slash + 1);
    const filename = versionedAssetUrl(selected.url.slice(slash + 1));

    SceneLoader.LoadAssetContainerAsync(rootUrl, filename, scene, undefined, '.glb')
      .then((container) => {
        if (cancelled) {
          container.dispose();
          return;
        }
        container.addAllToScene();
        const disposables: Array<{ dispose(): void }> = [...container.meshes];

        // Attach live production animation rig for buildings when animated mode is active
        const bType = resolveExplorerBuildingType(selected.id);
        if (bType !== null) {
          const animRoot = new TransformNode('explorer-anim-root', scene);
          const rig = attachBuildingAnimation(bType, 1, animRoot, 'exp-anim', scene);
          buildingRigRef.current = rig;
          disposables.push(animRoot);
        }

        // Collect articulated unit joints for walk/work animation preview
        const joints: Record<string, TransformNode> = {};
        for (const n of [...container.transformNodes, ...container.meshes]) {
          const lower = n.name.toLowerCase();
          if (lower.includes('leg_l')) joints.leg_l = n;
          else if (lower.includes('leg_r')) joints.leg_r = n;
          else if (lower.includes('arm_l')) joints.arm_l = n;
          else if (lower.includes('arm_r')) joints.arm_r = n;
          else if (lower.includes('torso')) joints.torso = n;
        }
        unitJointsRef.current = joints;

        loadedDisposablesRef.current = disposables;

        let totalVerts = 0;
        for (const m of container.meshes) {
          totalVerts += m.getTotalVertices();
          if (m.material) {
            m.material.wireframe = wireframe;
            if (enemyTint && (m.material.name.includes('team_banner') || m.material.name.includes('crimson') || m.material.name.includes('tunic'))) {
              if ('albedoColor' in m.material) {
                (m.material as PBRMaterial).albedoColor = new Color3(0.22, 0.45, 0.85);
              }
            }
          }
        }
        setStats({ meshes: container.meshes.length, vertices: totalVerts, status: 'Loaded' });
      })
      .catch((err) => {
        if (!cancelled) {
          setStats({ meshes: 0, vertices: 0, status: `Error: ${String(err)}` });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [selected, wireframe, enemyTint]);

  return (
    <div style={{ display: 'flex', width: '100vw', height: '100vh', background: '#12161b', color: '#f4ead5', pointerEvents: 'auto' }} data-testid="asset-explorer">
      <aside style={{ width: '280px', borderRight: '1px solid #b88b4a', padding: '14px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '8px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <strong style={{ fontFamily: 'Georgia, serif', color: '#e6b85c' }}>Asset Explorer</strong>
          <a href="/" style={{ color: '#c2b294', fontSize: '0.8rem' }}>← Game</a>
        </div>
        <div style={{ fontSize: '0.75rem', color: '#c2b294' }}>{filteredModels.length} 3D models</div>

        <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
          <button class={`btn btn-sm ${filter === 'all' ? 'btn-active' : ''}`} onClick={() => setFilter('all')}>
            All
          </button>
          {ALL_NATIONS.map((n) => (
            <button key={n} class={`btn btn-sm ${filter === n ? 'btn-active' : ''}`} onClick={() => setFilter(n)}>
              {NATION_META[n].label.replace(' Tribe', '')}
            </button>
          ))}
          <button class={`btn btn-sm ${filter === 'resources' ? 'btn-active' : ''}`} onClick={() => setFilter('resources')}>
            Resources
          </button>
          <button class={`btn btn-sm ${filter === 'world' ? 'btn-active' : ''}`} onClick={() => setFilter('world')}>
            Nature &amp; Props
          </button>
        </div>

        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
          <button
            class={`btn btn-sm ${animated ? 'btn-active' : ''}`}
            data-testid="btn-toggle-anim"
            onClick={() => setAnimated(!animated)}
          >
            {animated ? t('explorer.animOn') : t('explorer.animOff')}
          </button>
          <button class={`btn btn-sm ${wireframe ? 'btn-active' : ''}`} onClick={() => setWireframe(!wireframe)}>
            Wireframe
          </button>
          <button class={`btn btn-sm ${enemyTint ? 'btn-active' : ''}`} onClick={() => setEnemyTint(!enemyTint)}>
            {enemyTint ? 'Enemy Tint' : 'Base Color'}
          </button>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', marginTop: '6px' }}>
          {filteredModels.map((item) => (
            <button
              key={item.id}
              data-testid={`explorer-item-${item.id}`}
              class={`build-item ${selected.id === item.id ? 'selected' : ''}`}
              onClick={() => setSelected(item)}
            >
              <span class="build-name">{item.label}</span>
              <span class="build-cost">{item.subtitle}</span>
            </button>
          ))}
        </div>
      </aside>

      <main style={{ flex: 1, position: 'relative' }}>
        <canvas ref={canvasRef} style={{ width: '100%', height: '100%', display: 'block' }} />
        <div style={{ position: 'absolute', bottom: '14px', left: '14px', background: 'rgba(18,22,27,0.88)', border: '1px solid #b88b4a', borderRadius: '6px', padding: '8px 12px', fontSize: '0.8rem', fontFamily: 'monospace' }} data-testid="explorer-stats">
          {selected.label} · {stats.status} · Meshes: {stats.meshes} · Verts: {stats.vertices}
        </div>
      </main>
    </div>
  );
}
