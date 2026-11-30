import { useEffect, useState } from 'preact/hooks';
import { GameStore, GameSnapshot } from '../app/GameStore';
import { MainMenu } from './MainMenu';
import { TopBar } from './TopBar';
import { BuildPanel } from './BuildPanel';
import { SelectionPanel } from './SelectionPanel';
import { Minimap } from './Minimap';
import { DebugOverlay } from './DebugOverlay';
import { TutorialBanner } from './TutorialBanner';
import { PauseModal } from './PauseModal';
import { EconomyPanel } from './EconomyPanel';
import { AlertInboxPanel } from './AlertInboxPanel';

interface AppProps {
  store: GameStore;
}

export function App({ store }: AppProps) {
  const [snap, setSnap] = useState<GameSnapshot>(() => store.getSnapshot());

  useEffect(() => store.subscribe(setSnap), [store]);

  const commands = store.commands;
  if (!commands) return null;

  if (snap.screen === 'menu') {
    return <MainMenu hasSave={snap.hasSave} commands={commands} />;
  }

  return (
    <>
      <TopBar snapshot={snap} commands={commands} />
      <AlertInboxPanel alerts={snap.alerts} unreadCount={snap.unreadAlertCount} commands={commands} />
      <BuildPanel snapshot={snap} commands={commands} />
      <SelectionPanel snapshot={snap} commands={commands} />
      {snap.tutorial && <TutorialBanner tutorial={snap.tutorial} commands={commands} />}
      {snap.minimap && <Minimap minimap={snap.minimap} commands={commands} />}
      <DebugOverlay debug={snap.debug} commands={commands} />
      {snap.economyPanelOpen && <EconomyPanel snap={snap} commands={commands} />}
      {snap.pauseMenuOpen && (
        <PauseModal
          slots={snap.saveSlots}
          quality={snap.quality}
          dayDuskCycle={snap.dayDuskCycle}
          sfxVolume={snap.sfxVolume}
          ambienceVolume={snap.ambienceVolume}
          musicVolume={snap.musicVolume}
          commands={commands}
        />
      )}

      {snap.campaignProgress && (
        <aside class="campaign-hud" data-testid="campaign-objectives">
          <div class="campaign-hud-title">📜 {snap.campaignProgress.title}</div>
          <ul class="campaign-hud-list">
            {snap.campaignProgress.objectives.map((obj) => (
              <li key={obj.id} class={obj.done ? 'obj-done' : ''}>
                <span>{obj.done ? '✅' : '⬜'} {obj.label}</span>
                <span class="obj-prog">{obj.progress}</span>
              </li>
            ))}
          </ul>
        </aside>
      )}

      {snap.controlGroups.length > 0 && (
        <div class="control-groups-bar" data-testid="control-groups-bar">
          {snap.controlGroups.map((g) => (
            <button
              key={g.slot}
              type="button"
              class="btn btn-sm cg-pill"
              data-testid={`control-group-${g.slot}`}
              title={`Group ${g.slot} (${g.count}) — click or press ${g.slot}`}
              onClick={() => commands.recallControlGroup(g.slot)}
            >
              <span class="cg-key">{g.slot}</span>
              <span class="cg-count">{g.count}</span>
            </button>
          ))}
        </div>
      )}

      {snap.statusMessage && (
        <div class="status-toast" data-testid="status-toast">
          {snap.statusMessage}
        </div>
      )}

      {snap.selectionBox && (
        <div
          class="selection-rect"
          style={{
            left: `${snap.selectionBox.x1}px`,
            top: `${snap.selectionBox.y1}px`,
            width: `${snap.selectionBox.x2 - snap.selectionBox.x1}px`,
            height: `${snap.selectionBox.y2 - snap.selectionBox.y1}px`,
          }}
        />
      )}

      {snap.outcome !== 'playing' && (
        <div class="outcome-backdrop" data-testid="outcome-modal">
          <div class="outcome-card">
            <h2 class="selection-title">
              {snap.outcome === 'victory' ? 'Victory for Rome!' : 'Defeat'}
            </h2>
            <p class="selection-meta">
              {snap.outcome === 'victory'
                ? 'The enemy outpost has fallen and the province is yours.'
                : 'Your Castle has been destroyed.'}
            </p>
            <button class="btn btn-primary" onClick={() => commands.startNewSkirmish()}>
              Play Again
            </button>
            <button class="btn" onClick={() => commands.exitToMenu()}>
              Return to Menu
            </button>
          </div>
        </div>
      )}
    </>
  );
}
