import React, { useState } from 'react';

export default function OnboardingModal({ isOpen, onComplete, initialSettings }) {
  const [intervalMin, setIntervalMin] = useState(initialSettings?.reminderIntervalMinutes || 25);
  const [startWithWindows, setStartWithWindows] = useState(initialSettings?.startWithWindows ?? true);

  if (!isOpen) return null;

  const handleGetStarted = (e) => {
    if (e) e.stopPropagation();
    onComplete({
      reminderIntervalMinutes: intervalMin,
      startWithWindows,
      firstLaunch: false,
    });
  };

  const handleMouseEnter = () => {
    if (window.electronAPI?.setIgnoreMouseEvents) {
      window.electronAPI.setIgnoreMouseEvents(false);
    }
  };

  return (
    <div className="modal-backdrop interactive" onMouseEnter={handleMouseEnter} onClick={handleGetStarted}>
      <div
        className="modal-card modal-card--narrow interactive"
        role="dialog"
        aria-modal="true"
        aria-labelledby="onboarding-title"
        onClick={(e) => e.stopPropagation()}
        onMouseEnter={handleMouseEnter}
      >
        <div className="modal-header">
          <div>
            <h2 id="onboarding-title" className="modal-title">Welcome</h2>
            <p className="modal-subtitle">Your Spider-Man hydration companion</p>
          </div>
          <button type="button" onClick={handleGetStarted} className="btn btn-ghost btn-sm">
            Skip
          </button>
        </div>

        <div className="modal-body">
          <p className="modal-lead">
            Spider-Man will drop in while you work to remind you to drink water. You can change
            everything later from the tray menu or the Settings button.
          </p>

          <div className="setting-row setting-row--stacked">
            <div className="setting-row-head">
              <span className="setting-title">Reminder interval</span>
              <span className="setting-value">{intervalMin} min</span>
            </div>
            <input
              type="range"
              className="range"
              aria-label="Reminder interval"
              min="10"
              max="60"
              step="5"
              value={intervalMin}
              onChange={(e) => setIntervalMin(Number(e.target.value))}
            />
          </div>

          <label className="setting-row">
            <span className="setting-text">
              <span className="setting-title">Start with Windows</span>
              <span className="setting-desc">Runs quietly in the system tray after you sign in.</span>
            </span>
            <input
              type="checkbox"
              checked={startWithWindows}
              onChange={(e) => setStartWithWindows(e.target.checked)}
            />
          </label>
        </div>

        <div className="modal-footer">
          <button type="button" onClick={handleGetStarted} className="btn btn-primary btn-block">
            Get started
          </button>
        </div>
      </div>
    </div>
  );
}
