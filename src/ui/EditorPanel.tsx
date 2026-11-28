import { GameCommands, EditorStateSnapshot } from '../app/GameStore';
import { EDITOR_TOOLS, BrushRadius } from '../game/MapEditorBrush';

interface EditorPanelProps {
  editor: EditorStateSnapshot;
  commands: GameCommands;
}

const RADII: readonly BrushRadius[] = [1, 2, 4];

export function EditorPanel({ editor, commands }: EditorPanelProps) {
  return (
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
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
        <strong style={{ color: '#f2d394', fontSize: '0.84rem' }}>Map Editor</strong>
        <button class="btn btn-sm" data-testid="btn-close-editor" onClick={() => commands.toggleEditor()}>
          Done
        </button>
      </div>

      <div style={{ fontSize: '0.68rem', color: '#c2b294', marginBottom: '8px' }}>
        Left-click terrain to paint biomes or sculpt elevation.
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '5px', marginBottom: '8px' }}>
        {EDITOR_TOOLS.map((t) => (
          <button
            key={t.id}
            class={`btn btn-sm ${editor.tool === t.id ? 'btn-active' : ''}`}
            data-testid={`editor-tool-${t.id}`}
            style={{ borderLeft: `3px solid ${t.color}` }}
            onClick={() => commands.setEditorTool(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '4px', marginBottom: '8px' }}>
        {RADII.map((r) => (
          <button
            key={r}
            class={`btn btn-sm ${editor.radius === r ? 'btn-active' : ''}`}
            data-testid={`editor-radius-${r}`}
            onClick={() => commands.setEditorRadius(r)}
          >
            Size {r}
          </button>
        ))}
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
        <button class="btn btn-sm btn-primary" data-testid="btn-rebuild-nature" onClick={() => commands.rebuildNature()}>
          Rebuild Nature &amp; Trees
        </button>
        <button class="btn btn-sm" data-testid="btn-export-map" onClick={() => commands.exportMapJson()}>
          Export Map (.json)
        </button>
      </div>
    </aside>
  );
}
