import { useState } from 'preact/hooks';
import { GameCommands } from '../app/GameStore';
import { REQUIRED_ASSETS, PlayableNation } from '../app/AssetManifest';

interface MainMenuProps {
  hasSave: boolean;
  commands: GameCommands;
}

export function MainMenu({ hasSave, commands }: MainMenuProps) {
  const [nation, setNation] = useState<PlayableNation>('romans');

  return (
    <div class="menu-backdrop" data-testid="main-menu">
      <div class="menu-card">
        <img class="menu-logo" src={REQUIRED_ASSETS.ui.logo} alt="S4WN" />
        <p class="menu-subtitle">Settlers IV · Web-Native v2</p>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
          <button
            class={`btn btn-sm ${nation === 'romans' ? 'btn-active' : ''}`}
            data-testid="select-romans"
            onClick={() => setNation('romans')}
          >
            Romans
            <div style={{ fontSize: '0.68rem', color: '#c2b294', marginTop: '2px' }}>Stone &amp; Bread</div>
          </button>
          <button
            class={`btn btn-sm ${nation === 'vikings' ? 'btn-active' : ''}`}
            data-testid="select-vikings"
            onClick={() => setNation('vikings')}
          >
            Vikings
            <div style={{ fontSize: '0.68rem', color: '#c2b294', marginTop: '2px' }}>Timber &amp; Mead</div>
          </button>
        </div>

        <button
          class="btn btn-primary"
          data-testid="btn-new-skirmish"
          onClick={() => commands.startNewSkirmish(nation)}
        >
          Start {nation === 'vikings' ? 'Viking' : 'Roman'} Skirmish
        </button>

        {hasSave && (
          <button
            class="btn"
            data-testid="btn-continue"
            onClick={() => commands.loadSavedGame()}
          >
            Continue Saved Game
          </button>
        )}

        <div class="menu-hints">
          <strong>Controls</strong>
          <br />• WASD / Arrows: Pan camera · Wheel: Zoom · Q/E: Rotate
          <br />• Left-click / Drag: Select units or building
          <br />• Right-click: Move or attack enemy
          <br />• Space: Pause · F3: Debug · <a href="/?explorer=1" style={{ color: '#e6b85c' }}>Asset Explorer</a>
        </div>
      </div>
    </div>
  );
}
