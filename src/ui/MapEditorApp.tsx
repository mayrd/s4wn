/**
 * S4WN v2 — Standalone Map Editor UI
 *
 * Dedicated authoring workspace (no match simulation, no AI, no fog of war).
 */

import { useEffect, useRef, useState } from 'preact/hooks';
import { EDITOR_TOOLS, EditorTool, BrushRadius } from '../game/MapEditorBrush';
import { THEME_ORDER, VISUAL_THEMES, ThemeId } from '../game/VisualThemes';
import { MapSizeOption } from '../app/GameStore';
import type { MapEditorController } from '../app/MapEditorController';

interface MapEditorAppProps {
  initialSize?: MapSizeOption;
  initialTheme?: ThemeId;
  onExit: () => void;
}

const RADII: readonly BrushRadius[] = [1, 2, 4];
const SIZES: readonly MapSizeOption[] = [64, 80, 100];

export function MapEditorApp({
  initialSize = 80,
  initialTheme = 'spring',
  onExit,
}: MapEditorAppProps) {
  const controllerRef = useRef<MapEditorController | null>(null);
  const [tool, setTool] = useState<EditorTool>('forest');
  const [radius, setRadius] = useState<BrushRadius>(2);
  const [size, setSize] = useState<MapSizeOption>(initialSize);
  const [theme, setTheme] = useState<ThemeId>(initialTheme);
  const [status, setStatus] = useState<string>('Left-click & drag to paint terrain · Right-drag or WASD to pan');

  useEffect(() => {
    let cancelled = false;
    const canvas = document.getElementById('renderCanvas') as HTMLCanvasElement | null;
    if (!canvas) return;

    void import('../app/MapEditorController').then(({ MapEditorController }) => {
      if (cancelled) return;
      const ctrl = new MapEditorController(canvas, initialSize, initialTheme, {
        onStatus: (msg) => setStatus(msg),
      });
      controllerRef.current = ctrl;
    });

    return () => {
      cancelled = true;
      controllerRef.current?.dispose();
      controllerRef.current = null;
    };
  }, [initialSize, initialTheme]);

  const handleTool = (t: EditorTool) => {
    setTool(t);
    controllerRef.current?.setTool(t);
  };

  const handleRadius = (r: BrushRadius) => {
    setRadius(r);
    controllerRef.current?.setRadius(r);
  };

  const handleTheme = (t: ThemeId) => {
    setTheme(t);
    controllerRef.current?.applyTheme(t);
  };

  const handleSize = (s: MapSizeOption) => {
    setSize(s);
    controllerRef.current?.regenerateMap(s);
  };

  return (
    <div data-testid="standalone-map-editor">
      <header class="top-bar">
        <div class="res-strip">
          <span class="res-item">
            <span class="res-val" style={{ color: '#f2d394' }}>🗺️ S4WN Map Editor</span>
          </span>
          <span class="res-item">
            <span class="res-label">Size:</span>
            {SIZES.map((s) => (
              <button
                key={s}
                class={`btn btn-sm ${size === s ? 'btn-active' : ''}`}
                style={{ marginLeft: '4px' }}
                onClick={() => handleSize(s)}
              >
                {s}×{s}
              </button>
            ))}
          </span>
          <span class="res-item">
            <span class="res-label">Theme:</span>
            {THEME_ORDER.map((t) => (
              <button
                key={t}
                class={`btn btn-sm ${theme === t ? 'btn-active' : ''}`}
                style={{ marginLeft: '4px' }}
                onClick={() => handleTheme(t)}
              >
                {VISUAL_THEMES[t].badge}
              </button>
            ))}
          </span>
        </div>

        <div class="top-controls">
          <button class="btn btn-sm" onClick={() => controllerRef.current?.regenerateMap(size)}>
            🎲 New Random
          </button>
          <button class="btn btn-sm btn-primary" onClick={() => controllerRef.current?.rebuildNature()}>
            🌲 Rebuild Nature
          </button>
          <label class="btn btn-sm" style={{ cursor: 'pointer' }}>
            📂 Import
            <input
              type="file"
              accept=".json,application/json"
              style={{ display: 'none' }}
              onChange={(e) => {
                const file = (e.target as HTMLInputElement).files?.[0];
                if (!file) return;
                void file.text().then((text) => controllerRef.current?.importMapJson(text));
              }}
            />
          </label>
          <button class="btn btn-sm" onClick={() => controllerRef.current?.exportMapJson()}>
            💾 Export
          </button>
          <button class="btn btn-sm" data-testid="btn-editor-exit" onClick={onExit}>
            ← Main Menu
          </button>
        </div>
      </header>

      <aside
        data-testid="editor-panel"
        style={{
          position: 'fixed',
          top: '56px',
          right: '14px',
          width: '232px',
          background: 'rgba(24, 19, 14, 0.92)',
          border: '1px solid rgba(212, 169, 92, 0.55)',
          borderRadius: '8px',
          padding: '10px',
          color: '#f2e6cf',
          zIndex: 35,
          boxShadow: '0 8px 24px rgba(0,0,0,0.45)',
        }}
      >
        <strong style={{ color: '#f2d394', fontSize: '0.84rem', display: 'block', marginBottom: '6px' }}>
          Terrain Brushes
        </strong>
        <div style={{ fontSize: '0.68rem', color: '#c2b294', marginBottom: '8px' }}>
          Left-click &amp; drag to paint biomes or sculpt elevation.
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '5px', marginBottom: '8px' }}>
          {EDITOR_TOOLS.map((t) => (
            <button
              key={t.id}
              class={`btn btn-sm ${tool === t.id ? 'btn-active' : ''}`}
              data-testid={`editor-tool-${t.id}`}
              style={{ borderLeft: `3px solid ${t.color}` }}
              onClick={() => handleTool(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '4px' }}>
          {RADII.map((r) => (
            <button
              key={r}
              class={`btn btn-sm ${radius === r ? 'btn-active' : ''}`}
              data-testid={`editor-radius-${r}`}
              onClick={() => handleRadius(r)}
            >
              Size {r}
            </button>
          ))}
        </div>
      </aside>

      {status && (
        <div class="status-toast" data-testid="editor-status">
          {status}
        </div>
      )}
    </div>
  );
}
