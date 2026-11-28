import { GameCommands } from '../app/GameStore';
import { REQUIRED_ASSETS } from '../app/AssetManifest';

interface MainMenuProps {
  hasSave: boolean;
  commands: GameCommands;
}

export function MainMenu({ hasSave, commands }: MainMenuProps) {
  return (
    <div class="menu-backdrop" data-testid="main-menu">
      <div class="menu-card">
        <img class="menu-logo" src={REQUIRED_ASSETS.ui.logo} alt="S4WN" />
        <p class="menu-subtitle">Roman Vertical Slice · v2</p>

        <button
          class="btn btn-primary"
          data-testid="btn-new-skirmish"
          onClick={() => commands.startNewSkirmish()}
        >
          Start Roman Skirmish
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
          <br />• Space: Pause · F3: Debug overlay
        </div>
      </div>
    </div>
  );
}
