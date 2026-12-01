import React, { useState, useEffect, useLayoutEffect, useRef, useCallback } from 'react';
import confetti from 'canvas-confetti';
import SpiderMan from './components/SpiderMan';
import WebLine from './components/WebLine';
import SpeechBubble from './components/SpeechBubble';
import SettingsModal from './components/SettingsModal';
import OnboardingModal from './components/OnboardingModal';
import { soundSynth } from './utils/audioSynth';
import { SPIDERMAN_ASSETS, SNOOZE_REPEAT_QUOTES } from './utils/assetsMetadata';

// Hydration State Machine States
const STATES = {
  IDLE_COUNTING: 'IDLE_COUNTING',
  ENTRANCE: 'ENTRANCE',
  REMINDER_VISIBLE: 'REMINDER_VISIBLE',
  ACTION_REACTING: 'ACTION_REACTING',
  EXIT: 'EXIT',
};

const DEFAULT_QUOTE = 'Hey! Drink some water.';
const MINUTE_MS = 60 * 1000;
// Wait briefly before shrinking the window so back-to-back transitions don't flicker
const COMPACT_DELAY_MS = 400;
// Gap between the pill and the edge of its window/screen
const PILL_INSET = 12;
// Pointer travel needed before a press on the pill counts as a drag instead of a click
const DRAG_THRESHOLD_PX = 4;

const DEFAULT_SETTINGS = {
  reminderIntervalMinutes: 25,
  afterDrinkMinutes: 20,
  snoozeMinutes: 5,
  scale: 1.0,
  enableSound: true,
  volume: 0.6,
  pauseWhenIdle: true,
  startWithWindows: false,
  isDarkMode: false,
  firstLaunch: true,
  customSounds: {},
  stats: {
    drinksToday: 0,
    remindersToday: 0,
    streakDays: 1,
    lastDate: new Date().toDateString(),
  },
};

// Shuffling helper ensuring no immediate repetition
function shuffleAssets(assets, lastAssetId = null) {
  const shuffled = [...assets];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  if (lastAssetId && shuffled[0].id === lastAssetId && shuffled.length > 1) {
    const swap = 1 + Math.floor(Math.random() * (shuffled.length - 1));
    [shuffled[0], shuffled[swap]] = [shuffled[swap], shuffled[0]];
  }
  return shuffled;
}

// "18 min" style label; rounds up so it never reads "0 min" before the reminder fires
export function formatMinutes(ms) {
  const minutes = Math.max(1, Math.ceil(ms / MINUTE_MS));
  return `${minutes} min`;
}

// Keep only the screen-position utilities from an asset's container classes.
// Layout direction is derived from the bubble placement instead.
function positionClasses(containerClasses = '') {
  return containerClasses
    .split(/\s+/)
    .filter((c) => /^-?(top|bottom|left|right|translate-x)-/.test(c))
    .join(' ');
}

const LAYOUT_BY_PLACEMENT = {
  left: 'flex-row-reverse items-center gap-3',
  right: 'flex-row items-center gap-3',
  below: 'flex-col items-center',
  above: 'flex-col-reverse items-center',
};

export default function App() {
  const [appState, setAppState] = useState(STATES.IDLE_COUNTING);
  const appStateRef = useRef(appState);
  appStateRef.current = appState;
  const [currentAsset, setCurrentAsset] = useState(SPIDERMAN_ASSETS[0]);
  const [currentQuote, setCurrentQuote] = useState(DEFAULT_QUOTE);
  const [reactionText, setReactionText] = useState(null);
  const [reactionType, setReactionType] = useState(null);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isOnboardingOpen, setIsOnboardingOpen] = useState(false);

  // Pause sources are tracked separately so one can never clear another
  // (previously waking from sleep also cleared a pause set from the tray).
  const [userPaused, setUserPaused] = useState(false);
  const [presence, setPresence] = useState('active'); // 'active' | 'idle' | 'locked' | 'suspended'

  // Consecutive snooze count to trigger cute concerned reactions
  const snoozeCountRef = useRef(0);
  const assetQueueRef = useRef([]);
  const lastAssetIdRef = useRef(null);
  const pillRef = useRef(null);

  const [settings, setSettings] = useState(() => {
    try {
      const saved = localStorage.getItem('spiderman_hydration_settings');
      return saved ? { ...DEFAULT_SETTINGS, ...JSON.parse(saved) } : DEFAULT_SETTINGS;
    } catch {
      return DEFAULT_SETTINGS;
    }
  });

  const [stats, setStats] = useState(() => {
    try {
      const today = new Date().toDateString();
      if (settings.stats) {
        if (settings.stats.lastDate === today) return settings.stats;
        return {
          drinksToday: 0,
          remindersToday: 0,
          streakDays: (settings.stats.streakDays || 1) + 1,
          lastDate: today,
        };
      }
      return { drinksToday: 0, remindersToday: 0, streakDays: 1, lastDate: today };
    } catch {
      return { drinksToday: 0, remindersToday: 0, streakDays: 1, lastDate: new Date().toDateString() };
    }
  });

  // Clock-based countdown.
  // While running, `dueAt` holds the timestamp of the next reminder and the remaining time is
  // derived from the system clock. While stopped, `dueAt` is null and `remainingMs` holds the
  // frozen remaining time. Nothing ticks every second.
  const [timer, setTimer] = useState(() => ({
    dueAt: null,
    remainingMs: settings.reminderIntervalMinutes * MINUTE_MS,
  }));
  const [now, setNow] = useState(() => Date.now());

  // Draggable pill. Position is the pill window's offset from the work area's top-left corner.
  const [pillPos, setPillPos] = useState(() => settings.pillPosition || { x: 0, y: 0 });
  const pillPosRef = useRef(pillPos);
  pillPosRef.current = pillPos;
  const [isCompactWindow, setIsCompactWindow] = useState(false);
  const [isDraggingPill, setIsDraggingPill] = useState(false);
  const dragRef = useRef(null);
  const suppressPillClickRef = useRef(false);

  const isAway =
    presence === 'suspended' ||
    (settings.pauseWhenIdle && (presence === 'idle' || presence === 'locked'));
  const isRunning = appState === STATES.IDLE_COUNTING && !userPaused && !isAway;
  const remainingMs = timer.dueAt !== null ? Math.max(0, timer.dueAt - now) : timer.remainingMs;

  // Load persistent settings from Electron backend on launch
  useEffect(() => {
    async function loadBackendSettings() {
      if (window.electronAPI?.getSettings) {
        try {
          const backendSettings = await window.electronAPI.getSettings();
          if (backendSettings) {
            setSettings((prev) => ({ ...prev, ...backendSettings }));
            if (backendSettings.stats) setStats(backendSettings.stats);
            if (backendSettings.pillPosition) setPillPos(backendSettings.pillPosition);
            if (backendSettings.firstLaunch) {
              setIsOnboardingOpen(true);
            }
          }
        } catch (e) {}
      }
    }
    loadBackendSettings();
  }, []);

  // Sound settings sync
  useEffect(() => {
    soundSynth.setSettings(settings.enableSound, settings.volume);
  }, [settings.enableSound, settings.volume]);

  // Persist settings handler
  const handleUpdateSettings = useCallback((updates) => {
    setSettings((prev) => {
      const updated = { ...prev, ...updates };
      localStorage.setItem('spiderman_hydration_settings', JSON.stringify(updated));
      if (window.electronAPI?.saveSettings) {
        window.electronAPI.saveSettings(updated);
      }
      return updated;
    });
  }, []);

  // Persist stats handler
  const updateStats = useCallback(
    (drinkDelta = 0, reminderDelta = 0) => {
      setStats((prev) => {
        const today = new Date().toDateString();
        const updated = {
          drinksToday: Math.max(0, prev.drinksToday + drinkDelta),
          remindersToday: Math.max(0, prev.remindersToday + reminderDelta),
          streakDays: prev.streakDays,
          lastDate: today,
        };
        handleUpdateSettings({ stats: updated });
        return updated;
      });
    },
    [handleUpdateSettings]
  );

  const handleResetStats = () => {
    const fresh = {
      drinksToday: 0,
      remindersToday: 0,
      streakDays: 1,
      lastDate: new Date().toDateString(),
    };
    setStats(fresh);
    handleUpdateSettings({ stats: fresh });
  };

  // Restart the countdown with a new duration. The start/stop effect below
  // resumes it as soon as the timer is allowed to run.
  const resetTimer = useCallback((minutes) => {
    setTimer({ dueAt: null, remainingMs: minutes * MINUTE_MS });
    setNow(Date.now());
  }, []);

  // Start or freeze the countdown whenever its running condition changes
  useEffect(() => {
    if (isRunning && timer.dueAt === null) {
      const t = Date.now();
      setTimer((prev) => (prev.dueAt === null ? { dueAt: t + prev.remainingMs, remainingMs: prev.remainingMs } : prev));
      setNow(t);
    } else if (!isRunning && timer.dueAt !== null) {
      const t = Date.now();
      setTimer((prev) =>
        prev.dueAt === null ? prev : { dueAt: null, remainingMs: Math.max(0, prev.dueAt - t) }
      );
      setNow(t);
    }
  }, [isRunning, timer.dueAt]);

  // Get next asset from shuffled queue (guarantees variety and no repeats)
  const getNextAsset = useCallback((forcedAssetId = null) => {
    if (forcedAssetId) {
      const found = SPIDERMAN_ASSETS.find((a) => a.id === forcedAssetId);
      if (found) return found;
    }
    if (assetQueueRef.current.length === 0) {
      assetQueueRef.current = shuffleAssets(SPIDERMAN_ASSETS, lastAssetIdRef.current);
    }
    const next = assetQueueRef.current.shift();
    lastAssetIdRef.current = next.id;
    return next;
  }, []);

  // Trigger Spider-Man appearance
  const triggerReminder = useCallback(
    (forcedAssetId = null) => {
      // The ref guard blocks double triggers before React has re-rendered
      if (appState !== STATES.IDLE_COUNTING || appStateRef.current !== STATES.IDLE_COUNTING) return;
      appStateRef.current = STATES.ENTRANCE;

      const chosenAsset = getNextAsset(forcedAssetId);
      setCurrentAsset(chosenAsset);

      // Choose quote based on snooze history and asset
      let quote;
      if (snoozeCountRef.current >= 2) {
        quote = SNOOZE_REPEAT_QUOTES[Math.floor(Math.random() * SNOOZE_REPEAT_QUOTES.length)];
      } else {
        const quotes = chosenAsset.quotes || [DEFAULT_QUOTE];
        quote = quotes[Math.floor(Math.random() * quotes.length)];
      }
      setCurrentQuote(quote);
      setReactionText(null);
      setReactionType(null);

      // Sound design based on entrance (custom or procedural)
      soundSynth.playReminder(settings.customSounds?.reminder?.data);
      if (chosenAsset.naturalPose === 'diagonal-swing') {
        setTimeout(() => soundSynth.playWebSwing(), 180);
      }

      // Restore the full-size overlay before the entrance renders
      window.electronAPI?.setOverlayMode?.('full');
      setAppState(STATES.ENTRANCE);
      updateStats(0, 1);

      // Entrance animation duration before speech bubble pops
      const entranceDurations = {
        'hanging-tasm': 1200,
        'standing-mcu': 1100,
        'diagonal-swing': 1300,
        'crouch-realistic': 1100,
        'wall-cling': 1600,
        'hanging-mcu': 1200,
        'hanging-comic': 1200,
      };
      const duration = entranceDurations[chosenAsset.id] || 1200;

      setTimeout(() => {
        setAppState(STATES.REMINDER_VISIBLE);
        soundSynth.playBubblePop();
      }, duration);
    },
    [appState, getNextAsset, updateStats, settings.customSounds]
  );

  // Reminder due: show Spider-Man and queue the next regular interval
  const handleDue = useCallback(() => {
    triggerReminder();
    resetTimer(settings.reminderIntervalMinutes);
  }, [triggerReminder, resetTimer, settings.reminderIntervalMinutes]);

  // "I drank water" action. From the tray it also works while Spider-Man is hidden.
  const handleDrink = () => {
    if (appState === STATES.IDLE_COUNTING) {
      updateStats(1, 0);
      snoozeCountRef.current = 0;
      soundSynth.playDrinkSuccess(settings.customSounds?.drink?.data);
      resetTimer(settings.afterDrinkMinutes);
      return;
    }
    if (appState !== STATES.REMINDER_VISIBLE) return;

    setAppState(STATES.ACTION_REACTING);
    setReactionType('drink');
    setReactionText(currentAsset.drinkReaction || "That's my human! Stay hydrated.");

    soundSynth.playDrinkSuccess(settings.customSounds?.drink?.data);
    try {
      confetti({
        particleCount: 50,
        spread: 60,
        origin: { x: 0.82, y: 0.4 },
        colors: ['#8a1c2b', '#b23345', '#e8dfe0', '#ffffff'],
        disableForReducedMotion: true,
      });
    } catch {}

    updateStats(1, 0);
    snoozeCountRef.current = 0;

    // Directional Exit matching asset's entrance
    setTimeout(() => {
      setAppState(STATES.EXIT);
      soundSynth.playWebShoot();

      setTimeout(() => {
        setAppState(STATES.IDLE_COUNTING);
        resetTimer(settings.afterDrinkMinutes);
      }, 750);
    }, 1600);
  };

  // "Snooze" action
  const handleSnooze = () => {
    if (appState !== STATES.REMINDER_VISIBLE) return;

    setAppState(STATES.ACTION_REACTING);
    setReactionType('snooze');
    setReactionText(currentAsset.snoozeReaction || `Fine... ${settings.snoozeMinutes} more minutes.`);

    soundSynth.playSnooze(settings.customSounds?.snooze?.data);
    snoozeCountRef.current += 1;

    // Directional Exit matching asset's entrance
    setTimeout(() => {
      setAppState(STATES.EXIT);
      soundSynth.playWebShoot();

      setTimeout(() => {
        setAppState(STATES.IDLE_COUNTING);
        resetTimer(settings.snoozeMinutes);
      }, 750);
    }, 1300);
  };

  // Latest handlers for long-lived subscriptions (IPC, scheduled timeouts),
  // so they never run stale closures.
  const handlersRef = useRef({});
  handlersRef.current = { triggerReminder, handleDrink, handleSnooze, handleDue };

  // Electron IPC listeners: registered once and removed on unmount.
  // Previously they were re-added on every state change and never removed.
  useEffect(() => {
    const api = window.electronAPI;
    if (!api) return undefined;
    const unsubscribers = [
      api.onTriggerReminder?.((forcedId) => handlersRef.current.triggerReminder(forcedId)),
      api.onOpenSettings?.(() => setIsSettingsOpen(true)),
      api.onDrinkWater?.(() => handlersRef.current.handleDrink()),
      api.onSnoozeReminder?.(() => handlersRef.current.handleSnooze()),
      api.onPresenceStatus?.((state) => setPresence(state || 'active')),
      api.onTogglePause?.((paused) => setUserPaused(!!paused)),
    ];
    return () => unsubscribers.forEach((off) => typeof off === 'function' && off());
  }, []);

  // Countdown scheduler: wakes only when the displayed minute changes or the reminder is due
  useEffect(() => {
    if (timer.dueAt === null) return undefined;
    const dueAt = timer.dueAt;
    let timeoutId;

    const tick = () => {
      const t = Date.now();
      const remaining = dueAt - t;
      if (remaining <= 0) {
        handlersRef.current.handleDue();
        return;
      }
      setNow(t);
      const untilLabelChanges = remaining % MINUTE_MS || MINUTE_MS;
      timeoutId = setTimeout(tick, Math.min(remaining, untilLabelChanges) + 50);
    };

    tick();
    return () => clearTimeout(timeoutId);
  }, [timer.dueAt]);

  // Instant Test Trigger from Settings Modal
  const handleTriggerTestEntrance = (assetId) => {
    setIsSettingsOpen(false);
    setAppState(STATES.IDLE_COUNTING);
    setTimeout(() => {
      handlersRef.current.triggerReminder(assetId);
    }, 150);
  };

  // Mouse event forwarding management
  const isAnyModalOpen = isSettingsOpen || isOnboardingOpen;

  const handleMouseEnterInteractive = () => {
    if (window.electronAPI?.setIgnoreMouseEvents) {
      window.electronAPI.setIgnoreMouseEvents(false);
    }
  };

  const handleMouseLeaveInteractive = () => {
    // Keep receiving mouse events while the pill is being dragged
    if (dragRef.current) return;
    if (!isAnyModalOpen && window.electronAPI?.setIgnoreMouseEvents) {
      window.electronAPI.setIgnoreMouseEvents(true, { forward: true });
    }
  };

  // Answer the main process's cursor checks while the full overlay is up:
  // clicks are captured over clickable parts, during a pill drag, and while a dialog is open.
  const isAnyModalOpenRef = useRef(isAnyModalOpen);
  isAnyModalOpenRef.current = isAnyModalOpen;
  useEffect(() => {
    const api = window.electronAPI;
    if (!api?.onHitTest) return undefined;
    return api.onHitTest(({ x, y }) => {
      const target = document.elementFromPoint(x, y);
      api.sendHitTestResult(
        isAnyModalOpenRef.current || Boolean(dragRef.current) || Boolean(target?.closest('.interactive'))
      );
    });
  }, []);

  useEffect(() => {
    if (isAnyModalOpen) {
      window.electronAPI?.setIgnoreMouseEvents(false);
    } else if (appState === STATES.IDLE_COUNTING) {
      window.electronAPI?.setIgnoreMouseEvents(true, { forward: true });
    }
  }, [isAnyModalOpen, appState]);

  // Initial welcome entrance on startup
  useEffect(() => {
    const welcomeTimer = setTimeout(() => {
      handlersRef.current.triggerReminder('hanging-tasm');
    }, 800);
    return () => clearTimeout(welcomeTimer);
  }, []);

  const isVisible = appState !== STATES.IDLE_COUNTING;

  // Countdown pill status
  let pillValue;
  let pillTone = '';
  if (userPaused) {
    pillValue = 'Paused';
    pillTone = 'is-muted';
  } else if (appState !== STATES.IDLE_COUNTING) {
    pillValue = 'Now';
    pillTone = 'is-accent';
  } else if (isAway) {
    pillValue = presence === 'suspended' ? 'Paused' : 'Away';
    pillTone = 'is-muted';
  } else {
    pillValue = formatMinutes(remainingMs);
  }

  const pillTitle = userPaused
    ? 'Reminders are paused from the tray menu'
    : isAway
      ? 'Countdown paused while you are away from the computer'
      : 'Show the reminder now';

  // Shrink the window to the pill while Spider-Man and dialogs are hidden
  const needsFullWindow = isVisible || isAnyModalOpen;
  useLayoutEffect(() => {
    const api = window.electronAPI;
    if (!api?.setOverlayMode) return undefined;
    if (needsFullWindow) {
      api.setOverlayMode('full');
      setIsCompactWindow(false);
      return undefined;
    }
    const id = setTimeout(() => {
      const rect = pillRef.current?.getBoundingClientRect();
      const pos = pillPosRef.current;
      api.setOverlayMode(
        'compact',
        rect
          ? { width: rect.width + PILL_INSET * 2, height: rect.height + PILL_INSET * 2, x: pos.x, y: pos.y }
          : { x: pos.x, y: pos.y }
      );
      setIsCompactWindow(true);
    }, COMPACT_DELAY_MS);
    return () => clearTimeout(id);
  }, [needsFullWindow, pillValue]);

  // Keep the pill fully on screen
  const clampPillPosition = (pos) => {
    const rect = pillRef.current?.getBoundingClientRect();
    const width = (rect?.width || 180) + PILL_INSET * 2;
    const height = (rect?.height || 32) + PILL_INSET * 2;
    // In Electron the full overlay matches the work area; in a plain browser use the viewport
    const areaWidth = window.electronAPI ? window.screen.availWidth : window.innerWidth;
    const areaHeight = window.electronAPI ? window.screen.availHeight : window.innerHeight;
    return {
      x: Math.round(Math.min(Math.max(0, pos.x), Math.max(0, areaWidth - width))),
      y: Math.round(Math.min(Math.max(0, pos.y), Math.max(0, areaHeight - height))),
    };
  };

  // Drag the pill anywhere on screen. A short press without movement is still a click.
  const handlePillMouseDown = (e) => {
    if (e.button !== 0) return;
    dragRef.current = { startX: e.screenX, startY: e.screenY, origin: pillPosRef.current, moved: false };

    const onMove = (ev) => {
      const drag = dragRef.current;
      if (!drag) return;
      if (ev.buttons === 0) {
        onUp();
        return;
      }
      const dx = ev.screenX - drag.startX;
      const dy = ev.screenY - drag.startY;
      if (!drag.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;
      if (!drag.moved) {
        drag.moved = true;
        setIsDraggingPill(true);
      }
      const next = clampPillPosition({ x: drag.origin.x + dx, y: drag.origin.y + dy });
      pillPosRef.current = next;
      setPillPos(next);
      window.electronAPI?.setPillPosition?.(next);
    };

    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      const drag = dragRef.current;
      dragRef.current = null;
      if (!drag?.moved) return;
      setIsDraggingPill(false);
      handleUpdateSettings({ pillPosition: pillPosRef.current });
      // Swallow the click that follows this mouseup; reset in case no click arrives
      suppressPillClickRef.current = true;
      setTimeout(() => {
        suppressPillClickRef.current = false;
      }, 0);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const handlePillClickCapture = (e) => {
    if (suppressPillClickRef.current) {
      suppressPillClickRef.current = false;
      e.stopPropagation();
      e.preventDefault();
    }
  };

  const pillOffset = isCompactWindow ? { x: 0, y: 0 } : pillPos;

  // Dynamic animation class based on state and asset
  const getAnimationClass = () => {
    if (appState === STATES.EXIT) {
      return currentAsset.exitClass || 'exit-top-drop';
    }
    if (appState === STATES.ENTRANCE) {
      return currentAsset.entranceClass || 'anim-top-drop';
    }
    return '';
  };

  const placement = currentAsset.bubble.placement;

  return (
    <div className="overlay-viewport relative select-none">
      {/* Countdown pill */}
      {!isAnyModalOpen && (
        <div
          ref={pillRef}
          className={`pill interactive ${isDraggingPill ? 'is-dragging' : ''}`}
          style={{ left: PILL_INSET + pillOffset.x, top: PILL_INSET + pillOffset.y }}
          title="Drag to move"
          onMouseDown={handlePillMouseDown}
          onClickCapture={handlePillClickCapture}
          onMouseEnter={handleMouseEnterInteractive}
          onMouseLeave={handleMouseLeaveInteractive}
        >
          <button
            type="button"
            className="pill-status"
            onClick={() => triggerReminder()}
            title={pillTitle}
          >
            <span className="pill-label">Next</span>
            <span className={`pill-value ${pillTone}`}>{pillValue}</span>
          </button>
          <span className="pill-divider" aria-hidden="true" />
          <button
            type="button"
            className="pill-action"
            onClick={() => setIsSettingsOpen(true)}
            title="Settings and stats"
          >
            Settings
          </button>
        </div>
      )}

      {/* Spider-Man Character & Speech Bubble Overlay */}
      {isVisible && (
        <div
          className={`absolute flex z-40 ${positionClasses(currentAsset.containerClasses)} ${
            LAYOUT_BY_PLACEMENT[placement] || LAYOUT_BY_PLACEMENT.below
          } ${getAnimationClass()}`}
          style={{
            transformOrigin: currentAsset.naturalPose === 'vertical-hang' ? 'top center' : 'center center',
          }}
        >
          {/* Dynamic Web Lines (Only when appropriate for the natural pose) */}
          {currentAsset.web.type === 'vertical-top' && (
            <WebLine length={currentAsset.web.length || 155} opacity={appState === STATES.EXIT ? 0.4 : 1} />
          )}
          {currentAsset.web.type === 'diagonal-corner' && (
            <WebLine
              length={currentAsset.web.length || 200}
              angle={currentAsset.web.angle || 25}
              opacity={appState === STATES.EXIT ? 0.4 : 1}
            />
          )}

          {/* Realistic Spider-Man Character */}
          <div
            className={`relative z-20 flex justify-center interactive cursor-pointer ${
              appState === STATES.REMINDER_VISIBLE ? currentAsset.idleMotionClass || 'animate-breathe' : ''
            }`}
            onMouseEnter={handleMouseEnterInteractive}
            onMouseLeave={handleMouseLeaveInteractive}
          >
            <SpiderMan
              asset={currentAsset}
              scale={settings.scale}
              isReacting={appState === STATES.ACTION_REACTING}
              reactionType={reactionType}
              onClick={() => soundSynth.playWaterDrop()}
            />
          </div>

          {/* Adaptive Speech Bubble */}
          {(appState === STATES.REMINDER_VISIBLE || appState === STATES.ACTION_REACTING) && (
            <div
              className="relative z-30 flex justify-center interactive"
              onMouseEnter={handleMouseEnterInteractive}
              onMouseLeave={handleMouseLeaveInteractive}
            >
              <SpeechBubble
                quote={currentQuote}
                reactionText={reactionText}
                isReacting={appState === STATES.ACTION_REACTING}
                onDrink={handleDrink}
                onSnooze={handleSnooze}
                onOpenSettings={() => setIsSettingsOpen(true)}
                snoozeDuration={settings.snoozeMinutes}
                isDarkMode={settings.isDarkMode}
                pointerDirection={currentAsset.bubble.pointerDirection}
              />
            </div>
          )}
        </div>
      )}

      {/* Settings & Stats Modal */}
      <div onMouseEnter={handleMouseEnterInteractive} onMouseLeave={handleMouseLeaveInteractive}>
        <SettingsModal
          isOpen={isSettingsOpen}
          onClose={() => setIsSettingsOpen(false)}
          settings={settings}
          onUpdateSettings={handleUpdateSettings}
          stats={stats}
          onResetStats={handleResetStats}
          onTriggerTestEntrance={handleTriggerTestEntrance}
          nextReminderLabel={pillValue}
        />

        <OnboardingModal
          isOpen={isOnboardingOpen}
          initialSettings={settings}
          onComplete={(onboardingUpdates) => {
            setIsOnboardingOpen(false);
            handleUpdateSettings({ ...onboardingUpdates, firstLaunch: false });
            if (window.electronAPI?.setIgnoreMouseEvents) {
              window.electronAPI.setIgnoreMouseEvents(true, { forward: true });
            }
          }}
        />
      </div>
    </div>
  );
}
