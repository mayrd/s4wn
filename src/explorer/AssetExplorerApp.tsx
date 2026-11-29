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
  AbstractMesh,
} from '@babylonjs/core';
import '@babylonjs/loaders/glTF';
import { MODEL_CATALOG, ModelCatalogEntry, ALL_NATIONS, NATION_META, PlayableNation, versionedAssetUrl } from '../app/AssetManifest';

interface ModelStats {
  meshes: number;
  vertices: number;
  status: string;
}

export function AssetExplorerApp() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [nationFilter, setNationFilter] = useState<'all' | PlayableNation>('all');
  const [selected, setSelected] = useState<ModelCatalogEntry>(MODEL_CATALOG[0]);
  const [wireframe, setWireframe] = useState(false);
  const [enemyTint, setEnemyTint] = useState(false);
  const [stats, setStats] = useState<ModelStats>({ meshes: 0, vertices: 0, status: 'Loading...' });

  const filteredModels = nationFilter === 'all'
    ? MODEL_CATALOG
    : MODEL_CATALOG.filter((m) => m.nation === nationFilter);

  const sceneRef = useRef<Scene | null>(null);
  const loadedMeshesRef = useRef<AbstractMesh[]>([]);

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

    engine.runRenderLoop(() => {
      cam.alpha += 0.004;
      scene.render();
    });

    return () => {
      window.removeEventListener('resize', onResize);
      scene.dispose();
      engine.dispose();
      sceneRef.current = null;
    };
  }, []);

  // Load selected .glb into turntable scene
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    let cancelled = false;

    for (const m of loadedMeshesRef.current) m.dispose();
    loadedMeshesRef.current = [];
    setStats({ meshes: 0, vertices: 0, status: 'Loading...' });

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
        loadedMeshesRef.current = [...container.meshes];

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
        <div style={{ fontSize: '0.75rem', color: '#c2b294' }}>{filteredModels.length} .glb models</div>

        <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
          <button class={`btn btn-sm ${nationFilter === 'all' ? 'btn-active' : ''}`} onClick={() => setNationFilter('all')}>
            All
          </button>
          {ALL_NATIONS.map((n) => (
            <button key={n} class={`btn btn-sm ${nationFilter === n ? 'btn-active' : ''}`} onClick={() => setNationFilter(n)}>
              {NATION_META[n].label.replace(' Tribe', '')}
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', gap: '6px' }}>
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
              <span class="build-cost">{item.nation} · {item.category}</span>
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
