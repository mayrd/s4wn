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
import { DiplomacyPanel } from './DiplomacyPanel';
import { AlertInboxPanel } from './AlertInboxPanel';
import { OutcomeModal } from './OutcomeModal';
import { ShortcutsModal } from './ShortcutsModal';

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
      {snap.minimap && (
        <Minimap
          minimap={snap.minimap}
          territoryVisible={snap.debug.territoryVisible}
          commands={commands}
        />
      )}
      <DebugOverlay debug={snap.debug} commands={commands} />
      {snap.economyPanelOpen && <EconomyPanel snap={snap} commands={commands} />}
      {snap.diplomacyPanelOpen && <DiplomacyPanel snap={snap} commands={commands} />}
      {snap.shortcutsModalOpen && <ShortcutsModal commands={commands} />}
      {snap.pauseMenuOpen && (
        <PauseModal
          slots={snap.saveSlots}
          quality={snap.quality}
          dayDuskCycle={snap.dayDuskCycle}
          weatherOverride={snap.weatherOverride}
          autoSaveEnabled={snap.autoSaveEnabled}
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

      {!snap.campaignProgress && snap.victoryProgress && (
        <aside class="campaign-hud" data-testid="victory-goal-hud">
          <div class="campaign-hud-title">🏆 {snap.victoryProgress.title}</div>
          <ul class="campaign-hud-list">
            <li class={snap.victoryProgress.achieved ? 'obj-done' : ''}>
              <span>{snap.victoryProgress.achieved ? '✅' : '🎯'} {snap.victoryProgress.title}</span>
              <span class="obj-prog">{snap.victoryProgress.progress}</span>
            </li>
            {snap.mapSeed !== null && (
              <li style={{ opacity: 0.78, fontSize: '0.7rem' }}>
                <span>🎲 Seed</span>
                <span class="obj-prog">#{snap.mapSeed}</span>
              </li>
            )}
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
        <OutcomeModal snapshot={snap} commands={commands} />
      )}
    </>
  );
}
