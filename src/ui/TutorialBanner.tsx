import { TutorialSnapshot } from '../game/TutorialSteps';
import { GameCommands } from '../app/GameStore';

interface TutorialBannerProps {
  tutorial: TutorialSnapshot;
  commands: GameCommands;
}

export function TutorialBanner({ tutorial, commands }: TutorialBannerProps) {
  return (
    <div
      data-testid="tutorial-banner"
      style={{
        position: 'absolute',
        top: '52px',
        left: '50%',
        transform: 'translateX(-50%)',
        width: '440px',
        maxWidth: 'calc(100vw - 320px)',
        background: 'rgba(28, 20, 14, 0.94)',
        border: '1.5px solid #e6b85c',
        borderRadius: '8px',
        padding: '10px 14px',
        pointerEvents: 'auto',
        boxShadow: '0 8px 24px rgba(0,0,0,0.6)',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
        <strong style={{ fontFamily: 'Georgia, serif', color: '#e6b85c', fontSize: '0.92rem' }}>
          {tutorial.completed
            ? tutorial.title
            : `Step ${tutorial.stepIndex + 1}/${tutorial.totalSteps} · ${tutorial.title}`}
        </strong>
        <div style={{ display: 'flex', gap: '4px' }}>
          {!tutorial.completed && (
            <button class="btn btn-sm" data-testid="tutorial-skip" onClick={() => commands.skipTutorialStep()}>
              Skip
            </button>
          )}
          <button class="btn btn-sm" data-testid="tutorial-close" onClick={() => commands.closeTutorial()}>
            ✕
          </button>
        </div>
      </div>
      <div style={{ fontSize: '0.82rem', color: '#f4ead5', lineHeight: 1.4 }}>{tutorial.instruction}</div>
      <div style={{ fontSize: '0.73rem', color: '#c2b294', marginTop: '4px' }}>Tip: {tutorial.hint}</div>
    </div>
  );
}
