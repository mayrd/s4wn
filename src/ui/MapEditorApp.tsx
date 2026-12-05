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
import { useTranslation } from '../i18n/i18n';

interface MapEditorAppProps {
  initialSize?: MapSizeOption;
  initialTheme?: ThemeId;
  onPlayMap?: (mapJson: string) => void;
  onExit: () => void;
}

const RADII: readonly BrushRadius[] = [1, 2, 4];
const SIZES: readonly MapSizeOption[] = [64, 80, 100];

export function MapEditorApp({
  initialSize = 80,
  initialTheme = 'spring',
  onPlayMap,
  onExit,
}: MapEditorAppProps) {
  const { t } = useTranslation();
  const controllerRef = useRef<MapEditorController | null>(null);
  const [tool, setTool] = useState<EditorTool>('forest');
  const [radius, setRadius] = useState<BrushRadius>(2);
  const [size, setSize] = useState<MapSizeOption>(initialSize);
  const [theme, setTheme] = useState<ThemeId>(initialTheme);
  const [status, setStatus] = useState<string>(t('editor.hint'));
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const canvas = document.getElementById('renderCanvas') as HTMLCanvasElement | null;
    if (!canvas) return;

    void import('../app/MapEditorController').then(({ MapEditorController }) => {
      if (cancelled) return;
      const ctrl = new MapEditorController(canvas, initialSize, initialTheme, {
        onStatus: (msg) => setStatus(msg),
        onHistoryChange: (u, r) => {
          setCanUndo(u);
          setCanRedo(r);
        },
      });
      controllerRef.current = ctrl;
    });

    return () => {
      cancelled = true;
      controllerRef.current?.dispose();
      controllerRef.current = null;
    };
  }, [initialSize, initialTheme]);

  const handleTool = (tTool: EditorTool) => {
    setTool(tTool);
    controllerRef.current?.setTool(tTool);
  };

  const handleRadius = (r: BrushRadius) => {
    setRadius(r);
    controllerRef.current?.setRadius(r);
  };

  const handleTheme = (th: ThemeId) => {
    setTheme(th);
    controllerRef.current?.applyTheme(th);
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
            <span class="res-val" style={{ color: '#f2d394' }}>{t('editor.title')}</span>
          </span>
          <span class="res-item">
            <span class="res-label">{t('editor.size')}:</span>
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
            <span class="res-label">{t('editor.theme')}:</span>
            {THEME_ORDER.map((th) => (
              <button
                key={th}
                class={`btn btn-sm ${theme === th ? 'btn-active' : ''}`}
                style={{ marginLeft: '4px' }}
                onClick={() => handleTheme(th)}
              >
                {VISUAL_THEMES[th].badge}
              </button>
            ))}
          </span>
        </div>

        <div class="top-controls">
          <button
            class="btn btn-sm"
            data-testid="btn-editor-undo"
            disabled={!canUndo}
            style={{ opacity: canUndo ? 1 : 0.45 }}
            title="Ctrl+Z"
            onClick={() => controllerRef.current?.undo()}
          >
            ↩ {t('editor.undo')}
          </button>
          <button
            class="btn btn-sm"
            data-testid="btn-editor-redo"
            disabled={!canRedo}
            style={{ opacity: canRedo ? 1 : 0.45 }}
            title="Ctrl+Y"
            onClick={() => controllerRef.current?.redo()}
          >
            ↪ {t('editor.redo')}
          </button>
          <button class="btn btn-sm" onClick={() => controllerRef.current?.regenerateMap(size)}>
            {t('editor.newRandom')}
          </button>
          <button class="btn btn-sm" onClick={() => controllerRef.current?.rebuildNature()}>
            {t('editor.rebuildNature')}
          </button>
          {onPlayMap && (
            <button
              class="btn btn-sm btn-primary"
              data-testid="btn-editor-play"
              onClick={() => {
                const json = controllerRef.current?.serializeMapJson();
                if (json) onPlayMap(json);
              }}
            >
              {t('editor.playMap')}
            </button>
          )}
          <label class="btn btn-sm" style={{ cursor: 'pointer' }}>
            {t('editor.import')}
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
            {t('editor.export')}
          </button>
          <button class="btn btn-sm" data-testid="btn-editor-exit" onClick={onExit}>
            {t('editor.backMenu')}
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
