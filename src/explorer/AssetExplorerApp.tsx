/**
 * S4WN v2 — Decoupled Dev-Only Asset Explorer (?explorer=1)
 *
 * Loaded lazily ONLY when ?explorer=1 is present in the URL.
 * Completely independent of GameController and the main game UI.
 *
 * Features:
 * - All 5 nations' buildings (including _v2 variations) & units, 3 specialists,
 *   19 3D resources, 11 sculpted Anno-1800 nature GLBs, and world props.
 * - Full EN / DE / FR / ES translation inspector card + sidebar locale toggle.
 * - True Settlers-IV Production Animation Diorama for buildings (e.g., Woodcutter
 *   exits lit hut through opening door, walks to pine tree, chops it down, carries
 *   3D wood back, stacks it outside, and enters the hut again).
 */

import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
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
  Mesh,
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
  SHIP_AND_PROP_CATALOG,
  ShipOrPropCatalogEntry,
  MONUMENT_MODEL_CATALOG,
  MonumentCatalogEntry,
  WAR_MACHINE_MODEL_CATALOG,
  WarMachineCatalogEntry,
  ALL_NATIONS,
  NATION_META,
  PlayableNation,
  versionedAssetUrl,
} from '../app/AssetManifest';
import { PROCEDURAL_MODEL_CATALOG, ProceduralModelEntry } from './ProceduralPropsCatalog';
import {
  getExplorerTranslations,
  resolveExplorerBuildingType,
  resolveExplorerNation,
} from './ExplorerTranslations';
import { ProductionDemoRig } from './ProductionDemoRig';
import {
  computeExplorerCameraFraming,
  matchArticulatedJointKey,
} from '../game/ExplorerMath';
import { useTranslation } from '../i18n/i18n';
import { Locale } from '../i18n/types';

interface ModelStats {
  meshes: number;
  vertices: number;
  status: string;
}

type ExplorerFilter = 'all' | PlayableNation | 'monuments' | 'resources' | 'world';

type ExplorerItem =
  | { kind: 'glb'; id: string; label: string; subtitle: string; filterGroup: PlayableNation | 'monuments' | 'resources' | 'world'; url: string; entry?: ModelCatalogEntry | ResourceCatalogEntry | NatureCatalogEntry | SpecialistCatalogEntry | ShipOrPropCatalogEntry | MonumentCatalogEntry | WarMachineCatalogEntry }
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
  ...WAR_MACHINE_MODEL_CATALOG.map((entry): ExplorerItem => ({
    kind: 'glb',
    id: entry.id,
    label: entry.label,
    subtitle: `${entry.nation} · war machine`,
    filterGroup: entry.nation,
    url: entry.url,
    entry,
  })),
  ...MONUMENT_MODEL_CATALOG.map((entry): ExplorerItem => ({
    kind: 'glb',
    id: entry.id,
    label: entry.label,
    subtitle: `${entry.nation} · ${entry.tier} monument`,
    filterGroup: 'monuments',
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
  ...SHIP_AND_PROP_CATALOG.map((entry): ExplorerItem => ({
    kind: 'glb',
    id: entry.id,
    label: entry.label,
    subtitle: entry.category === 'ship' ? 'ship · .glb' : 'city prop · .glb',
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

const LOCALE_BADGES: Array<{ code: Locale; flag: string; label: string }> = [
  { code: 'en', flag: '🇬🇧', label: 'EN' },
  { code: 'de', flag: '🇩🇪', label: 'DE' },
  { code: 'fr', flag: '🇫🇷', label: 'FR' },
  { code: 'es', flag: '🇪🇸', label: 'ES' },
];

export function AssetExplorerApp() {
  const { locale, setLocale } = useTranslation();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [filter, setFilter] = useState<ExplorerFilter>('all');
  const [selected, setSelected] = useState<ExplorerItem>(ALL_EXPLORER_ITEMS[0]);
  const [wireframe, setWireframe] = useState(false);
  const [enemyTint, setEnemyTint] = useState(false);
  const [animated, setAnimated] = useState(true);
  const [stats, setStats] = useState<ModelStats>({ meshes: 0, vertices: 0, status: 'Loading...' });
  const [demoPhase, setDemoPhase] = useState<string | null>(null);

  const filteredModels = filter === 'all'
    ? ALL_EXPLORER_ITEMS
    : ALL_EXPLORER_ITEMS.filter((m) => m.filterGroup === filter);

  const selectedTranslations = useMemo(
    () => getExplorerTranslations(selected.id, selected.label),
    [selected],
  );

  const sceneRef = useRef<Scene | null>(null);
  const cameraRef = useRef<ArcRotateCamera | null>(null);
  const pedestalRef = useRef<Mesh | null>(null);
  const pedMatRef = useRef<StandardMaterial | null>(null);
  const animatedRef = useRef(true);
  animatedRef.current = animated;
  const loadedDisposablesRef = useRef<Array<{ dispose(): void }>>([]);
  const prodDemoRef = useRef<ProductionDemoRig | null>(null);
  const unitJointsRef = useRef<Record<string, TransformNode>>({});

  // Boot standalone Babylon.js turntable scene once
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const engine = new Engine(canvas, true);
    const scene = new Scene(engine);
    scene.clearColor = new Color4(0.11, 0.13, 0.16, 1.0);
    sceneRef.current = scene;

    const cam = new ArcRotateCamera('explorer-cam', Math.PI * 0.36, 1.04, 6.2, new Vector3(0, 0.9, 0.2), scene);
    cam.attachControl(canvas, true);
    cam.lowerRadiusLimit = 1.5;
    cam.upperRadiusLimit = 20;
    cam.wheelPrecision = 20;
    cameraRef.current = cam;

    const hemi = new HemisphericLight('exp-hemi', new Vector3(0, 1, 0), scene);
    hemi.intensity = 0.88;
    const dir = new DirectionalLight('exp-dir', new Vector3(-0.5, -1, -0.4), scene);
    dir.intensity = 0.92;

    const pedestal = MeshBuilder.CreateCylinder('pedestal', { diameter: 3.8, height: 0.12, tessellation: 40 }, scene);
    pedestal.position.y = -0.06;
    const pedMat = new StandardMaterial('pedestal-mat', scene);
    pedMat.diffuseColor = new Color3(0.24, 0.26, 0.30);
    pedMat.specularColor = Color3.Black();
    pedestal.material = pedMat;
    pedestalRef.current = pedestal;
    pedMatRef.current = pedMat;

    const onResize = () => engine.resize();
    window.addEventListener('resize', onResize);

    let elapsed = 0;
    let lastPhaseReported = '';
    engine.runRenderLoop(() => {
      const dt = Math.min(0.05, engine.getDeltaTime() / 1000);
      if (animatedRef.current) {
        elapsed += dt;
        const demo = prodDemoRef.current;
        if (demo) {
          demo.update(dt, elapsed);
          const nextPhase = demo.getPhaseText();
          if (nextPhase !== lastPhaseReported) {
            lastPhaseReported = nextPhase;
            setDemoPhase(nextPhase);
          }
        } else {
          // Non-building items gently rotate on turntable
          cam.alpha += 0.004;
        }
        const joints = unitJointsRef.current;
        if (joints.leg_l && joints.leg_r) {
          const swing = Math.sin(elapsed * 5.2) * 0.55;
          joints.leg_l.rotation.x = swing;
          joints.leg_r.rotation.x = -swing;
          if (joints.arm_l) joints.arm_l.rotation.x = -swing * 0.85;
          if (joints.arm_r) joints.arm_r.rotation.x = swing * 0.85;
          if (joints.head) joints.head.rotation.y = Math.sin(elapsed * 1.45) * 0.24;
          if (joints.torso) joints.torso.position.y = Math.abs(Math.sin(elapsed * 5.2)) * 0.04;
        }
        if (joints.wheel_l || joints.wheel_r) {
          const spin = (elapsed * 3.2) % (Math.PI * 2);
          if (joints.wheel_l) {
            joints.wheel_l.rotationQuaternion = null;
            joints.wheel_l.rotation.x = spin;
          }
          if (joints.wheel_r) {
            joints.wheel_r.rotationQuaternion = null;
            joints.wheel_r.rotation.x = spin;
          }
        }
        if (joints.siege_arm) {
          joints.siege_arm.rotationQuaternion = null;
          joints.siege_arm.rotation.x = Math.sin(elapsed * 2.2) * 0.32;
        }
      }
      scene.render();
    });

    return () => {
      window.removeEventListener('resize', onResize);
      prodDemoRef.current?.dispose();
      prodDemoRef.current = null;
      scene.dispose();
      engine.dispose();
      sceneRef.current = null;
      cameraRef.current = null;
    };
  }, []);

  // Load selected .glb or procedural 3D prop (and stage Production Diorama for buildings when animated)
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    let cancelled = false;

    prodDemoRef.current?.dispose();
    prodDemoRef.current = null;
    for (const d of loadedDisposablesRef.current) d.dispose();
    loadedDisposablesRef.current = [];
    unitJointsRef.current = {};
    setDemoPhase(null);
    setStats({ meshes: 0, vertices: 0, status: 'Loading...' });

    const bType = selected.kind === 'glb' ? resolveExplorerBuildingType(selected.id) : null;
    const isBuildingDemo = bType !== null && animated;

    // Adjust turntable pedestal & camera framing for full production diorama vs solo model
    if (pedestalRef.current && pedMatRef.current) {
      if (isBuildingDemo) {
        pedestalRef.current.scaling.set(1.95, 1, 1.95);
        pedMatRef.current.diffuseColor.set(0.28, 0.44, 0.20);
      } else {
        pedestalRef.current.scaling.set(1, 1, 1);
        pedMatRef.current.diffuseColor.set(0.24, 0.26, 0.30);
      }
    }
    if (cameraRef.current) {
      cameraRef.current.radius = isBuildingDemo ? 7.6 : 5.4;
      cameraRef.current.setTarget(isBuildingDemo ? new Vector3(0.35, 0.85, 0.35) : new Vector3(0, 0.9, 0));
      if (isBuildingDemo) {
        cameraRef.current.alpha = Math.PI * 0.42;
        cameraRef.current.beta = 1.02;
      }
    }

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
        const modelRoot = new TransformNode('explorer-model-root', scene);
        for (const rn of container.rootNodes) {
          rn.parent = modelRoot;
        }
        if (isBuildingDemo) {
          modelRoot.position.set(-0.65, 0, -0.25);
        }

        const disposables: Array<{ dispose(): void }> = [modelRoot, ...container.meshes, ...container.transformNodes];

        // Stage full live Settlers-IV Production Cycle Diorama for buildings when Animated mode is ON
        if (isBuildingDemo && bType !== null) {
          const nation = resolveExplorerNation(selected.id);
          const demo = new ProductionDemoRig(
            scene,
            bType,
            nation,
            modelRoot,
            [...container.transformNodes, ...container.meshes],
          );
          prodDemoRef.current = demo;
          setDemoPhase(demo.getPhaseText());
        }

        // Collect canonical articulated unit joints (J_Hip/J_Shoulder/J_Torso/J_Head + legacy)
        const joints: Record<string, TransformNode> = {};
        for (const n of [...container.transformNodes, ...container.meshes]) {
          const key = matchArticulatedJointKey(n.name);
          if (key && !joints[key]) joints[key] = n;
        }
        unitJointsRef.current = joints;

        // Auto-frame turntable camera cleanly from loaded model bounds (no cropped Castle roofs!)
        if (cameraRef.current && container.meshes.length > 0) {
          modelRoot.computeWorldMatrix(true);
          let minX = Infinity;
          let minY = Infinity;
          let minZ = Infinity;
          let maxX = -Infinity;
          let maxY = -Infinity;
          let maxZ = -Infinity;
          for (const m of container.meshes) {
            if (m.getTotalVertices() === 0) continue;
            m.computeWorldMatrix(true);
            const bb = m.getBoundingInfo().boundingBox;
            minX = Math.min(minX, bb.minimumWorld.x);
            minY = Math.min(minY, bb.minimumWorld.y);
            minZ = Math.min(minZ, bb.minimumWorld.z);
            maxX = Math.max(maxX, bb.maximumWorld.x);
            maxY = Math.max(maxY, bb.maximumWorld.y);
            maxZ = Math.max(maxZ, bb.maximumWorld.z);
          }
          if (Number.isFinite(minX) && Number.isFinite(maxY)) {
            const halfX = Math.max((maxX - minX) * 0.5, 0.2);
            const halfZ = Math.max((maxZ - minZ) * 0.5, 0.2);
            const framing = computeExplorerCameraFraming(minY, maxY, halfX, halfZ, isBuildingDemo);
            cameraRef.current.radius = framing.radius;
            cameraRef.current.setTarget(
              new Vector3(isBuildingDemo ? 0.35 : (minX + maxX) * 0.5, framing.targetY, isBuildingDemo ? 0.35 : (minZ + maxZ) * 0.5),
            );
          }
        }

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
  }, [selected, wireframe, enemyTint, animated]);

  return (
    <div style={{ display: 'flex', width: '100vw', height: '100vh', background: '#12161b', color: '#f4ead5', pointerEvents: 'auto' }} data-testid="asset-explorer">
      <aside style={{ width: '300px', borderRight: '1px solid #b88b4a', padding: '14px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '8px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <strong style={{ fontFamily: 'Georgia, serif', color: '#e6b85c' }}>Asset Explorer</strong>
          <a href="/" style={{ color: '#c2b294', fontSize: '0.8rem' }}>← Game</a>
        </div>

        {/* Language switcher for browsing sidebar labels */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '4px' }}>
          <span style={{ fontSize: '0.75rem', color: '#c2b294' }}>{filteredModels.length} 3D models</span>
          <div style={{ display: 'flex', gap: '3px' }}>
            {LOCALE_BADGES.map((loc) => (
              <button
                key={loc.code}
                class={`btn btn-sm ${locale === loc.code ? 'btn-active' : ''}`}
                style={{ padding: '2px 6px', fontSize: '0.7rem' }}
                onClick={() => setLocale(loc.code)}
                title={loc.label}
              >
                {loc.label}
              </button>
            ))}
          </div>
        </div>

        <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
          <button class={`btn btn-sm ${filter === 'all' ? 'btn-active' : ''}`} onClick={() => setFilter('all')}>
            All
          </button>
          {ALL_NATIONS.map((n) => (
            <button key={n} class={`btn btn-sm ${filter === n ? 'btn-active' : ''}`} onClick={() => setFilter(n)}>
              {NATION_META[n].label.replace(' Tribe', '')}
            </button>
          ))}
          <button
            class={`btn btn-sm ${filter === 'monuments' ? 'btn-active' : ''}`}
            data-testid="filter-monuments"
            onClick={() => setFilter('monuments')}
          >
            Monuments
          </button>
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
            {animated ? '🎬 Production Demo' : '⏸ Still Model'}
          </button>
          <button class={`btn btn-sm ${wireframe ? 'btn-active' : ''}`} onClick={() => setWireframe(!wireframe)}>
            Wireframe
          </button>
          <button class={`btn btn-sm ${enemyTint ? 'btn-active' : ''}`} onClick={() => setEnemyTint(!enemyTint)}>
            {enemyTint ? 'Enemy Tint' : 'Base Color'}
          </button>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', marginTop: '6px' }}>
          {filteredModels.map((item) => {
            const tr = getExplorerTranslations(item.id, item.label);
            return (
              <button
                key={item.id}
                data-testid={`explorer-item-${item.id}`}
                class={`build-item ${selected.id === item.id ? 'selected' : ''}`}
                onClick={() => setSelected(item)}
              >
                <span class="build-name">{locale === 'en' ? item.label : tr[locale]}</span>
                <span class="build-cost">{item.subtitle}</span>
              </button>
            );
          })}
        </div>
      </aside>

      <main style={{ flex: 1, position: 'relative' }}>
        <canvas ref={canvasRef} style={{ width: '100%', height: '100%', display: 'block' }} />

        {/* Multi-Language Translations Inspector Card (EN / DE / FR / ES) */}
        <div
          data-testid="explorer-translations"
          style={{
            position: 'absolute',
            top: '14px',
            right: '14px',
            background: 'rgba(18,22,27,0.90)',
            border: '1px solid #b88b4a',
            borderRadius: '8px',
            padding: '10px 14px',
            fontSize: '0.82rem',
            minWidth: '240px',
            boxShadow: '0 6px 20px rgba(0,0,0,0.45)',
          }}
        >
          <div style={{ color: '#e6b85c', fontWeight: 700, marginBottom: '6px', fontSize: '0.78rem', letterSpacing: '0.04em', textTransform: 'uppercase' }}>
            🌍 Translations (EN / DE / FR / ES)
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '4px 10px', alignItems: 'center' }}>
            {LOCALE_BADGES.map((loc) => (
              <>
                <span key={`${loc.code}-k`} style={{ color: locale === loc.code ? '#e6b85c' : '#9ca3af', fontWeight: 600 }}>
                  {loc.flag} {loc.label}
                </span>
                <span key={`${loc.code}-v`} style={{ color: locale === loc.code ? '#fff8e7' : '#e2d9c5' }}>
                  {selectedTranslations[loc.code]}
                </span>
              </>
            ))}
          </div>
        </div>

        {/* Live Production Cycle Phase Badge (when demonstrating a building's production loop) */}
        {demoPhase && (
          <div
            data-testid="explorer-phase"
            style={{
              position: 'absolute',
              top: '14px',
              left: '14px',
              background: 'rgba(20,30,22,0.90)',
              border: '1px solid #63b56c',
              borderRadius: '8px',
              padding: '8px 14px',
              fontSize: '0.84rem',
              color: '#d8f5d2',
              boxShadow: '0 4px 16px rgba(0,0,0,0.4)',
            }}
          >
            🎬 <strong>Production Loop:</strong> {demoPhase}
          </div>
        )}

        <div style={{ position: 'absolute', bottom: '14px', left: '14px', background: 'rgba(18,22,27,0.88)', border: '1px solid #b88b4a', borderRadius: '6px', padding: '8px 12px', fontSize: '0.8rem', fontFamily: 'monospace' }} data-testid="explorer-stats">
          {selected.label} · {stats.status} · Meshes: {stats.meshes} · Verts: {stats.vertices}
        </div>
      </main>
    </div>
  );
}
