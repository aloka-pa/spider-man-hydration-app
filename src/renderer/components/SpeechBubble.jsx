import React from 'react';

/**
 * SpeechBubble Component
 * Solid, minimal speech bubble whose pointer faces Spider-Man based on his pose.
 */
export default function SpeechBubble({
  quote = 'Hey! Drink some water.',
  onDrink,
  onSnooze,
  onOpenSettings,
  isReacting = false,
  reactionText = null,
  snoozeDuration = 5,
  isDarkMode = false,
  pointerDirection = 'top', // 'top' | 'bottom' | 'right' | 'left'
}) {
  const direction = ['top', 'bottom', 'left', 'right'].includes(pointerDirection) ? pointerDirection : 'top';

  return (
    <div
      className={`bubble animate-bubble-pop ${isDarkMode ? 'bubble--dark' : ''}`}
      role="dialog"
      aria-label="Hydration reminder"
    >
      <span className={`bubble-arrow bubble-arrow--${direction}`} aria-hidden="true" />

      <div className="bubble-header">
        <span className="bubble-eyebrow">Spider-Man</span>
        {onOpenSettings && (
          <button type="button" onClick={onOpenSettings} className="btn-link" title="Open settings">
            Settings
          </button>
        )}
      </div>

      {isReacting && reactionText ? (
        <p className="bubble-text bubble-text--reaction" aria-live="polite">
          {reactionText}
        </p>
      ) : (
        <p className="bubble-text">{quote}</p>
      )}

      {!isReacting && (
        <div className="bubble-actions">
          <button type="button" onClick={onDrink} className="btn btn-primary btn-grow">
            I drank water
          </button>
          <button type="button" onClick={onSnooze} className="btn btn-secondary">
            Snooze {snoozeDuration} min
          </button>
        </div>
      )}
    </div>
  );
}
