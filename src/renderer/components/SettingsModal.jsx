import React, { useEffect, useState } from 'react';
import { SPIDERMAN_ASSETS } from '../utils/assetsMetadata';
import { soundSynth } from '../utils/audioSynth';

const TABS = [
  { id: 'timers', label: 'Timers' },
  { id: 'character', label: 'Spider-Man' },
  { id: 'audio', label: 'Audio' },
  { id: 'system', label: 'System' },
  { id: 'stats', label: 'Stats' },
];

const SOUND_SLOTS = [
  { id: 'reminder', label: 'Reminder sound', defaultDesc: 'Web-shoot' },
  { id: 'drink', label: 'Celebration sound', defaultDesc: 'Fanfare and drop' },
  { id: 'snooze', label: 'Snooze sound', defaultDesc: 'Playful sigh' },
];

function SliderSetting({ title, description, valueLabel, ...inputProps }) {
  return (
    <div className="setting-row setting-row--stacked">
      <div className="setting-row-head">
        <span className="setting-title">{title}</span>
        <span className="setting-value">{valueLabel}</span>
      </div>
      <input type="range" className="range" aria-label={title} {...inputProps} />
      {description && <p className="setting-desc">{description}</p>}
    </div>
  );
}

function ToggleSetting({ title, description, checked, onChange }) {
  return (
    <label className="setting-row">
      <span className="setting-text">
        <span className="setting-title">{title}</span>
        {description && <span className="setting-desc">{description}</span>}
      </span>
      <input type="checkbox" checked={checked} onChange={onChange} />
    </label>
  );
}

export default function SettingsModal({
  isOpen,
  onClose,
  settings,
  onUpdateSettings,
  stats,
  onResetStats,
  onTriggerTestEntrance,
  nextReminderLabel,
}) {
  const [activeTab, setActiveTab] = useState('timers');

  // Close on Escape
  useEffect(() => {
    if (!isOpen) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  // Handle custom audio file selection
  const handleAudioUpload = async (event, soundType) => {
    const file = event.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async () => {
      const base64String = reader.result;
      let soundUrl = base64String;

      // In Electron environment, persist file to userData
      if (window.electronAPI?.saveCustomAudio) {
        const rawBase64 = base64String.split(',')[1];
        const ext = file.name.split('.').pop() || 'mp3';
        const savedUrl = await window.electronAPI.saveCustomAudio(soundType, rawBase64, ext);
        if (savedUrl) soundUrl = savedUrl;
      }

      const updatedSounds = {
        ...(settings.customSounds || {}),
        [soundType]: {
          name: file.name,
          data: soundUrl,
        },
      };

      onUpdateSettings({ customSounds: updatedSounds });
    };

    reader.readAsDataURL(file);
  };

  const handleClearCustomAudio = (soundType) => {
    const updatedSounds = { ...(settings.customSounds || {}) };
    delete updatedSounds[soundType];
    onUpdateSettings({ customSounds: updatedSounds });
  };

  const handlePreviewAudio = (soundType) => {
    const customData = settings.customSounds?.[soundType]?.data;
    if (soundType === 'reminder') {
      soundSynth.playReminder(customData);
    } else if (soundType === 'drink') {
      soundSynth.playDrinkSuccess(customData);
    } else if (soundType === 'snooze') {
      soundSynth.playSnooze(customData);
    }
  };

  const handleMouseEnter = () => {
    if (window.electronAPI?.setIgnoreMouseEvents) {
      window.electronAPI.setIgnoreMouseEvents(false);
    }
  };

  return (
    <div className="modal-backdrop interactive" onMouseEnter={handleMouseEnter} onClick={onClose}>
      <div
        className="modal-card interactive"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
        onClick={(e) => e.stopPropagation()}
        onMouseEnter={handleMouseEnter}
      >
        {/* Header */}
        <div className="modal-header">
          <div>
            <h2 id="settings-title" className="modal-title">Spider-Man Hydration</h2>
            <p className="modal-subtitle">Settings</p>
          </div>
          <button type="button" onClick={onClose} className="btn btn-ghost btn-sm">
            Close
          </button>
        </div>

        {/* Tab Navigation */}
        <div className="modal-tabs" role="tablist">
          {TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`modal-tab ${activeTab === tab.id ? 'is-active' : ''}`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Tab Contents */}
        <div className="modal-body">
          {activeTab === 'timers' && (
            <>
              <div className="status-row">
                <span className="status-label">Next reminder</span>
                <span className="status-value">{nextReminderLabel}</span>
              </div>

              <SliderSetting
                title="Reminder interval"
                valueLabel={`${settings.reminderIntervalMinutes} min`}
                description="How often Spider-Man appears to remind you to drink water."
                min="5"
                max="90"
                step="5"
                value={settings.reminderIntervalMinutes}
                onChange={(e) => onUpdateSettings({ reminderIntervalMinutes: Number(e.target.value) })}
              />

              <SliderSetting
                title="After a drink"
                valueLabel={`${settings.afterDrinkMinutes} min`}
                description="Countdown length after you confirm a drink."
                min="5"
                max="60"
                step="5"
                value={settings.afterDrinkMinutes}
                onChange={(e) => onUpdateSettings({ afterDrinkMinutes: Number(e.target.value) })}
              />

              <SliderSetting
                title="Snooze length"
                valueLabel={`${settings.snoozeMinutes} min`}
                description="Countdown length when you snooze a reminder."
                min="1"
                max="15"
                step="1"
                value={settings.snoozeMinutes}
                onChange={(e) => onUpdateSettings({ snoozeMinutes: Number(e.target.value) })}
              />
            </>
          )}

          {activeTab === 'character' && (
            <>
              <SliderSetting
                title="Size"
                valueLabel={`${Math.round(settings.scale * 100)}%`}
                min="0.6"
                max="1.4"
                step="0.05"
                value={settings.scale}
                onChange={(e) => onUpdateSettings({ scale: Number(e.target.value) })}
              />

              <div className="setting-group">
                <div className="setting-group-head">
                  <span className="setting-title">Entrances</span>
                  <span className="setting-desc">Preview any entrance right away.</span>
                </div>
                <ul className="list">
                  {SPIDERMAN_ASSETS.map((asset) => (
                    <li key={asset.id} className="list-row">
                      <img src={asset.src} alt="" className="list-thumb" draggable={false} />
                      <span className="list-name">{asset.name}</span>
                      <button
                        type="button"
                        onClick={() => onTriggerTestEntrance(asset.id)}
                        className="btn btn-secondary btn-sm"
                      >
                        Preview
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            </>
          )}

          {activeTab === 'audio' && (
            <>
              <ToggleSetting
                title="Sound effects"
                checked={settings.enableSound}
                onChange={(e) => onUpdateSettings({ enableSound: e.target.checked })}
              />

              {settings.enableSound && (
                <SliderSetting
                  title="Volume"
                  valueLabel={`${Math.round(settings.volume * 100)}%`}
                  min="0"
                  max="1"
                  step="0.05"
                  value={settings.volume}
                  onChange={(e) => onUpdateSettings({ volume: Number(e.target.value) })}
                />
              )}

              <div className="setting-group">
                <div className="setting-group-head">
                  <span className="setting-title">Custom sounds</span>
                  <span className="setting-desc">Use your own MP3 or WAV files.</span>
                </div>
                <ul className="list">
                  {SOUND_SLOTS.map((item) => {
                    const custom = settings.customSounds?.[item.id];
                    return (
                      <li key={item.id} className="list-row list-row--wrap">
                        <span className="list-text">
                          <span className="list-name">{item.label}</span>
                          <span className="setting-desc">
                            {custom ? `Custom: ${custom.name}` : `Default: ${item.defaultDesc}`}
                          </span>
                        </span>
                        <span className="list-actions">
                          <button
                            type="button"
                            onClick={() => handlePreviewAudio(item.id)}
                            className="btn btn-secondary btn-sm"
                          >
                            Play
                          </button>
                          <label className="btn btn-secondary btn-sm">
                            {custom ? 'Replace' : 'Upload'}
                            <input
                              type="file"
                              accept="audio/*"
                              className="visually-hidden"
                              onChange={(e) => handleAudioUpload(e, item.id)}
                            />
                          </label>
                          {custom && (
                            <button
                              type="button"
                              onClick={() => handleClearCustomAudio(item.id)}
                              className="btn btn-ghost btn-sm"
                            >
                              Reset
                            </button>
                          )}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            </>
          )}

          {activeTab === 'system' && (
            <>
              <ToggleSetting
                title="Start with Windows"
                description="Runs quietly in the system tray after you sign in."
                checked={settings.startWithWindows}
                onChange={async (e) => {
                  const checked = e.target.checked;
                  if (window.electronAPI?.setLoginItemSettings) {
                    await window.electronAPI.setLoginItemSettings(checked);
                  }
                  onUpdateSettings({ startWithWindows: checked });
                }}
              />

              <ToggleSetting
                title="Pause when away"
                description="Holds the countdown while the computer is locked or untouched for 5 minutes."
                checked={settings.pauseWhenIdle}
                onChange={(e) => onUpdateSettings({ pauseWhenIdle: e.target.checked })}
              />
            </>
          )}

          {activeTab === 'stats' && (
            <>
              <div className="stats">
                <div className="stat">
                  <span className="stat-value">{stats?.drinksToday || 0}</span>
                  <span className="stat-label">Drinks today</span>
                </div>
                <div className="stat">
                  <span className="stat-value">{stats?.remindersToday || 0}</span>
                  <span className="stat-label">Reminders today</span>
                </div>
                <div className="stat">
                  <span className="stat-value">{stats?.streakDays ?? 0}</span>
                  <span className="stat-label">Day streak</span>
                </div>
              </div>

              <div className="row-end">
                <button type="button" onClick={onResetStats} className="btn btn-secondary btn-sm">
                  Reset today's stats
                </button>
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="modal-footer">
          <button type="button" onClick={onClose} className="btn btn-primary">
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
