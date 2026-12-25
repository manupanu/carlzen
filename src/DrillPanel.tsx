import { useMemo, useState } from 'react';
import {
  FaArrowRight,
  FaCheck,
  FaEye,
  FaLightbulb,
  FaPlay,
  FaRobot,
  FaStepForward,
  FaTrash,
} from 'react-icons/fa';
import {
  getDrillHint,
  getDueDrills,
  getWeakestMotifs,
  STARTER_DRILLS,
  type DrillItem,
} from './drills';
import { GRADE_TEXT } from './live/review';

export type DrillSourceTab = 'game' | 'deck';
export type DrillAttemptStatus = 'attempt' | 'solved' | 'failed';

export interface DrillPanelProps {
  gameDrills: DrillItem[];
  deck: DrillItem[];
  activeDrill: DrillItem | null;
  status: DrillAttemptStatus;
  queueIndex?: number;
  queueTotal?: number;
  sourceTab?: DrillSourceTab;
  onSourceTabChange?: (tab: DrillSourceTab) => void;
  hintTier?: 0 | 1 | 2 | 3;
  onHintTierChange?: (tier: 0 | 1 | 2 | 3) => void;
  onStartDrills: (drills: DrillItem[], source: DrillSourceTab) => void;
  onSelectDrill?: (drill: DrillItem) => void;
  onStartStarterDrills?: () => void;
  onReveal: () => void;
  onSkip: () => void;
  onNext: () => void;
  onExitDrill?: () => void;
  onRemoveFromDeck?: (id: string) => void;
  onAskCoachWhy?: (drill: DrillItem) => void;
  now?: number;
}

type MasteryLevel = 'due' | 'learning' | 'mastered';

function formatMotifLabel(motif: string): string {
  return motif
    .split('_')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function sideToMoveLabel(fen: string): string {
  const turn = fen.trim().split(/\s+/)[1];
  return turn === 'b' ? 'Black to move' : 'White to move';
}

function getMasteryLevel(drill: DrillItem, now: number): MasteryLevel {
  if (drill.nextReviewAt <= now) return 'due';
  if (drill.reps >= 3) return 'mastered';
  return 'learning';
}

const MASTERY_LABELS: Record<MasteryLevel, string> = {
  due: 'Due',
  learning: 'Learning',
  mastered: 'Mastered',
};

const STATUS_BADGE: Record<DrillAttemptStatus, { label: string; className: string }> = {
  attempt: { label: 'Attempt', className: 'drill-status-attempt' },
  solved: { label: 'Solved!', className: 'drill-status-solved' },
  failed: { label: 'Not quite — try again', className: 'drill-status-failed' },
};

export function DrillPanel({
  gameDrills,
  deck,
  activeDrill,
  status,
  queueIndex,
  queueTotal,
  sourceTab,
  onSourceTabChange,
  hintTier,
  onHintTierChange,
  onStartDrills,
  onSelectDrill,
  onStartStarterDrills,
  onReveal,
  onSkip,
  onNext,
  onExitDrill,
  onRemoveFromDeck,
  onAskCoachWhy,
  now,
}: DrillPanelProps) {
  const [internalTab, setInternalTab] = useState<DrillSourceTab>(() =>
    gameDrills.length > 0 ? 'game' : 'deck'
  );
  const [selectedMotif, setSelectedMotif] = useState<string | null>(null);
  const [internalHintState, setInternalHintState] = useState<{
    drillId: string;
    tier: 0 | 1 | 2 | 3;
  }>({ drillId: '', tier: 0 });

  const [mountNow] = useState(() => Date.now());
  const activeTab = sourceTab ?? internalTab;
  const referenceNow = now ?? mountNow;

  const handleTabChange = (next: DrillSourceTab) => {
    setInternalTab(next);
    onSourceTabChange?.(next);
  };

  const dueDrills = useMemo(() => getDueDrills(deck, referenceNow), [deck, referenceNow]);

  const deckStats = useMemo(() => {
    let mastered = 0;
    for (const item of deck) {
      if (getMasteryLevel(item, referenceNow) === 'mastered') {
        mastered++;
      }
    }
    return {
      due: dueDrills.length,
      mastered,
      total: deck.length,
    };
  }, [deck, dueDrills.length, referenceNow]);

  const weakestMotifs = useMemo(() => getWeakestMotifs(deck).slice(0, 4), [deck]);

  const activeMotifFilter = useMemo(() => {
    if (!selectedMotif) return null;
    return deck.some((item) => item.motifs.includes(selectedMotif)) ? selectedMotif : null;
  }, [deck, selectedMotif]);

  const filteredDeck = useMemo(() => {
    if (!activeMotifFilter) return deck;
    return deck.filter((item) => item.motifs.includes(activeMotifFilter));
  }, [deck, activeMotifFilter]);

  const effectiveHintTier: 0 | 1 | 2 | 3 =
    hintTier !== undefined
      ? hintTier
      : activeDrill && internalHintState.drillId === activeDrill.id
      ? internalHintState.tier
      : 0;

  const handleCycleHint = () => {
    if (!activeDrill || effectiveHintTier >= 3) return;
    const nextTier = (effectiveHintTier + 1) as 1 | 2 | 3;
    if (onHintTierChange) {
      onHintTierChange(nextTier);
    } else {
      setInternalHintState({ drillId: activeDrill.id, tier: nextTier });
    }
  };

  const handleStartStarter = () => {
    if (onStartStarterDrills) {
      onStartStarterDrills();
    } else {
      onStartDrills([...STARTER_DRILLS], 'deck');
    }
  };

  const handleSelectItem = (drill: DrillItem, source: DrillSourceTab, list: DrillItem[]) => {
    if (onSelectDrill) {
      onSelectDrill(drill);
    } else {
      const idx = list.findIndex((item) => item.id === drill.id);
      const ordered = idx >= 0 ? [...list.slice(idx), ...list.slice(0, idx)] : [drill];
      onStartDrills(ordered, source);
    }
  };

  const activeHintText =
    activeDrill && effectiveHintTier !== 0 ? getDrillHint(activeDrill, effectiveHintTier) : null;

  return (
    <div className="drill-panel">
      {/* Segmented switcher */}
      <div className="drill-tabs" role="tablist" aria-label="Drill source">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'game'}
          className={`drill-tab-btn ${activeTab === 'game' ? 'active' : ''}`}
          onClick={() => handleTabChange('game')}
        >
          This Game ({gameDrills.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'deck'}
          className={`drill-tab-btn ${activeTab === 'deck' ? 'active' : ''}`}
          onClick={() => handleTabChange('deck')}
        >
          My Deck (Due {deckStats.due})
        </button>
      </div>

      {/* Active Drill Card */}
      {activeDrill ? (
        <div className="drill-active-card" aria-label="Active drill">
          <div className="drill-active-header">
            <span className="drill-side-badge">{sideToMoveLabel(activeDrill.fen)}</span>
            {queueIndex !== undefined && queueTotal !== undefined && queueTotal > 0 && (
              <span className="drill-queue-progress">
                {queueIndex + 1} / {queueTotal}
              </span>
            )}
            <span
              className={`drill-status-badge ${STATUS_BADGE[status].className}`}
              role="status"
              aria-live="polite"
            >
              {status === 'solved' && <FaCheck />} {STATUS_BADGE[status].label}
            </span>
          </div>

          <p className="drill-prompt-text">
            {activeDrill.playedSan
              ? `Find a better move than ${activeDrill.playedSan}`
              : 'Find the best tactic'}
          </p>

          {(activeDrill.openingName || activeDrill.phase) && (
            <div className="drill-meta-row">
              {activeDrill.openingName && (
                <span className="drill-meta-pill">{activeDrill.openingName}</span>
              )}
              {activeDrill.phase && (
                <span className="drill-meta-pill">{formatMotifLabel(activeDrill.phase)}</span>
              )}
            </div>
          )}

          {activeHintText && (
            <div className="drill-hint-box" role="status" aria-live="polite">
              <span className="drill-hint-tier">Hint {effectiveHintTier}/3:</span> {activeHintText}
            </div>
          )}

          <div className="drill-controls-row">
            <button
              type="button"
              className="btn-secondary drill-hint-btn"
              onClick={handleCycleHint}
              disabled={effectiveHintTier >= 3 || status === 'solved'}
            >
              <FaLightbulb />{' '}
              {effectiveHintTier === 0
                ? 'Hint (1/3)'
                : effectiveHintTier === 1
                ? 'Next Hint (2/3)'
                : effectiveHintTier === 2
                ? 'Final Hint (3/3)'
                : 'Hint (3/3)'}
            </button>
            <button
              type="button"
              className="btn-secondary drill-reveal-btn"
              onClick={onReveal}
              disabled={status === 'solved'}
            >
              <FaEye /> Reveal
            </button>
            <button type="button" className="btn-secondary drill-skip-btn" onClick={onSkip}>
              <FaStepForward /> Skip
            </button>
          </div>

          <div className="drill-footer-actions">
            <button type="button" className="btn-primary drill-next-btn" onClick={onNext}>
              Next Drill <FaArrowRight />
            </button>
            {onAskCoachWhy && (
              <button
                type="button"
                className="btn-secondary drill-ask-coach-btn"
                onClick={() => onAskCoachWhy(activeDrill)}
              >
                <FaRobot /> Ask Coach Why
              </button>
            )}
            {onExitDrill && (
              <button
                type="button"
                className="btn-secondary drill-exit-btn"
                onClick={onExitDrill}
              >
                Exit
              </button>
            )}
          </div>
        </div>
      ) : (
        /* Idle / Overview State */
        <div className="drill-overview">
          {/* Deck Stats */}
          <div className="drill-stats-grid" aria-label="Deck statistics">
            <div className="drill-stat-card">
              <span className="drill-stat-value">{deckStats.due}</span>
              <span className="drill-stat-label">Due</span>
            </div>
            <div className="drill-stat-card">
              <span className="drill-stat-value">{deckStats.mastered}</span>
              <span className="drill-stat-label">Mastered</span>
            </div>
            <div className="drill-stat-card">
              <span className="drill-stat-value">{deckStats.total}</span>
              <span className="drill-stat-label">Total</span>
            </div>
          </div>

          {/* Weakness Profile bar */}
          {weakestMotifs.length > 0 && (
            <div className="drill-weakness-bar" role="group" aria-label="Weakness profile filters">
              {weakestMotifs.map((entry, idx) => {
                const label = formatMotifLabel(entry.motif);
                const isSelected = activeMotifFilter === entry.motif;
                return (
                  <button
                    key={entry.motif}
                    type="button"
                    className={`drill-weakness-pill ${isSelected ? 'active' : ''}`}
                    aria-pressed={isSelected}
                    onClick={() => {
                      if (isSelected) {
                        setSelectedMotif(null);
                      } else {
                        setSelectedMotif(entry.motif);
                        if (activeTab !== 'deck') {
                          handleTabChange('deck');
                        }
                      }
                    }}
                    title={`${entry.total} drills, ${entry.lapses} lapses`}
                  >
                    {idx === 0 ? `Drill weakest: ${label}` : `${label} (${entry.total})`}
                  </button>
                );
              })}
            </div>
          )}

          {activeTab === 'game' ? (
            <div className="drill-tab-body" role="tabpanel" aria-label="This game drills">
              {gameDrills.length > 0 ? (
                <>
                  <button
                    type="button"
                    className="btn-primary drill-cta-btn"
                    onClick={() => onStartDrills(gameDrills, 'game')}
                  >
                    <FaPlay /> Start Game Drills ({gameDrills.length})
                  </button>
                  <div className="drill-list">
                    {gameDrills.map((item) => (
                      <div key={item.id} className="drill-list-item">
                        <button
                          type="button"
                          className="drill-item-select"
                          onClick={() => handleSelectItem(item, 'game', gameDrills)}
                        >
                          <div className="drill-item-title">
                            {item.playedSan
                              ? `Better than ${item.playedSan}`
                              : 'Find the best tactic'}
                          </div>
                          <div className="drill-item-sub">
                            <span>{sideToMoveLabel(item.fen)}</span>
                            {item.grade && (
                              <span className={`drill-grade-tag grade-${item.grade}`}>
                                {GRADE_TEXT[item.grade]}
                              </span>
                            )}
                          </div>
                        </button>
                      </div>
                    ))}
                  </div>
                </>
              ) : (
                <div className="drill-empty-state">
                  <p>No mistakes extracted from this game yet. Run Analyze Game or try starter tactics.</p>
                  <button
                    type="button"
                    className="btn-primary drill-cta-btn"
                    onClick={handleStartStarter}
                  >
                    <FaPlay /> Practice Starter Tactics
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="drill-tab-body" role="tabpanel" aria-label="My deck drills">
              <div className="drill-cta-stack">
                {activeMotifFilter && filteredDeck.length > 0 ? (
                  <button
                    type="button"
                    className="btn-primary drill-cta-btn"
                    onClick={() => onStartDrills(filteredDeck, 'deck')}
                  >
                    <FaPlay /> Drill {formatMotifLabel(activeMotifFilter)} ({filteredDeck.length})
                  </button>
                ) : dueDrills.length > 0 ? (
                  <button
                    type="button"
                    className="btn-primary drill-cta-btn"
                    onClick={() => onStartDrills(dueDrills, 'deck')}
                  >
                    <FaPlay /> Start Due Drills ({dueDrills.length})
                  </button>
                ) : deck.length > 0 ? (
                  <button
                    type="button"
                    className="btn-primary drill-cta-btn"
                    onClick={() => onStartDrills(deck, 'deck')}
                  >
                    <FaPlay /> Practice All Deck ({deck.length})
                  </button>
                ) : null}

                {(deck.length === 0 || dueDrills.length === 0) && (
                  <button
                    type="button"
                    className={deck.length === 0 ? 'btn-primary drill-cta-btn' : 'btn-secondary drill-cta-btn'}
                    onClick={handleStartStarter}
                  >
                    <FaPlay /> Practice Starter Tactics
                  </button>
                )}
              </div>

              {filteredDeck.length > 0 ? (
                <div className="drill-list">
                  {filteredDeck.map((item) => {
                    const mastery = getMasteryLevel(item, referenceNow);
                    return (
                      <div key={item.id} className="drill-list-item">
                        <button
                          type="button"
                          className="drill-item-select"
                          onClick={() => handleSelectItem(item, 'deck', filteredDeck)}
                        >
                          <div className="drill-item-title">
                            {item.playedSan
                              ? `Better than ${item.playedSan}`
                              : item.openingName || 'Tactical Drill'}
                          </div>
                          <div className="drill-item-sub">
                            <span>{sideToMoveLabel(item.fen)}</span>
                            {item.motifs[0] && (
                              <span className="drill-motif-tag">
                                {formatMotifLabel(item.motifs[0])}
                              </span>
                            )}
                          </div>
                        </button>
                        <span className={`drill-mastery-badge mastery-${mastery}`}>
                          {MASTERY_LABELS[mastery]}
                        </span>
                        {onRemoveFromDeck && (
                          <button
                            type="button"
                            className="drill-remove-btn"
                            onClick={() => onRemoveFromDeck(item.id)}
                            aria-label={`Remove drill ${item.playedSan ?? item.openingName ?? 'tactical drill'} from deck`}
                            title="Remove from deck"
                          >
                            <FaTrash />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="drill-empty-copy">
                  {activeMotifFilter
                    ? `No drills match ${formatMotifLabel(activeMotifFilter)}.`
                    : 'Your mistake deck is empty. Save mistakes after analyzing a game or practice starter tactics.'}
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
