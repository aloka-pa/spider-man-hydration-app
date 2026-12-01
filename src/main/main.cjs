const { app, BrowserWindow, screen, ipcMain, Tray, Menu, nativeImage, powerMonitor } = require('electron');
const path = require('path');
const fs = require('fs');

let mainWindow = null;
let tray = null;
let presenceCheckInterval = null;
let isPaused = false;

// Overlay window mode: 'compact' (only the countdown pill) or 'full' (Spider-Man / dialogs visible).
// Starts 'full' so the welcome entrance has room; the renderer switches modes from then on.
let overlayMode = 'full';
let compactSize = { width: 240, height: 56 };
// Where the user dragged the pill, relative to the work area's top-left corner
let pillPosition = { x: 0, y: 0 };

// System presence: 'active' | 'idle' | 'locked' | 'suspended'.
// Sent to the renderer only when it changes, so there is no IPC traffic while you work.
const IDLE_THRESHOLD_SECONDS = 300;
const PRESENCE_CHECK_MS = 10000;
let presence = 'active';
let isSuspended = false;
let isLocked = false;

const isDev = process.env.NODE_ENV !== 'production' && !app.isPackaged;

// Production Logging
const userDataPath = app.getPath('userData');
const logFilePath = path.join(userDataPath, 'app.log');
const settingsFilePath = path.join(userDataPath, 'settings.json');
const soundsDirPath = path.join(userDataPath, 'sounds');

// Ensure directories exist
try {
  if (!fs.existsSync(soundsDirPath)) {
    fs.mkdirSync(soundsDirPath, { recursive: true });
  }
} catch (e) {}

function log(message) {
  const timestamp = new Date().toISOString();
  const entry = `[${timestamp}] ${message}\n`;
  try {
    fs.appendFileSync(logFilePath, entry, 'utf8');
  } catch (err) {}
  if (isDev) {
    console.log(`[LOG] ${message}`);
  }
}

log('Application starting...');

// Default Settings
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

// Settings Persistence Helpers
function loadStoredSettings() {
  try {
    if (fs.existsSync(settingsFilePath)) {
      const raw = fs.readFileSync(settingsFilePath, 'utf8');
      const parsed = JSON.parse(raw);
      return { ...DEFAULT_SETTINGS, ...parsed };
    }
  } catch (err) {
    log(`Failed to read settings: ${err.message}`);
  }
  return DEFAULT_SETTINGS;
}

function saveStoredSettings(settings) {
  try {
    const existing = loadStoredSettings();
    const merged = { ...existing, ...settings };
    fs.writeFileSync(settingsFilePath, JSON.stringify(merged, null, 2), 'utf8');
    log('Settings successfully saved to userData');
    return merged;
  } catch (err) {
    log(`Failed to save settings: ${err.message}`);
    return settings;
  }
}

// Single Instance Lock
const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  log('Another instance already running. Exiting secondary instance.');
  app.quit();
} else {
  app.on('second-instance', () => {
    log('Second instance attempted to launch. Bringing main window to front.');
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
      mainWindow.webContents.send('open-settings');
    }
  });
}

// Overlay Window Sizing
// While Spider-Man is hidden the window shrinks to the countdown pill in the top-left corner,
// so Windows no longer composites a full-screen transparent layer all day.
function getOverlayBounds(mode) {
  const area = screen.getPrimaryDisplay().workArea;
  if (mode === 'compact') {
    const width = Math.min(area.width, Math.max(80, Math.ceil(compactSize.width)));
    const height = Math.min(area.height, Math.max(32, Math.ceil(compactSize.height)));
    // Keep the pill on screen even if the resolution or taskbar changed since it was placed
    const x = Math.round(Math.min(Math.max(0, pillPosition.x), area.width - width));
    const y = Math.round(Math.min(Math.max(0, pillPosition.y), area.height - height));
    return { x: area.x + x, y: area.y + y, width, height };
  }
  return { x: area.x, y: area.y, width: area.width, height: area.height };
}

function applyOverlayBounds() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const target = getOverlayBounds(overlayMode);
  const current = mainWindow.getBounds();
  if (
    current.x === target.x &&
    current.y === target.y &&
    current.width === target.width &&
    current.height === target.height
  ) {
    return;
  }
  mainWindow.setBounds(target, false);
}

function createOverlayWindow() {
  const { x, y, width, height } = getOverlayBounds('full');

  mainWindow = new BrowserWindow({
    width,
    height,
    x,
    y,
    transparent: true,
    frame: false,
    alwaysOnTop: true,
    hasShadow: false,
    resizable: false,
    fullscreenable: false,
    skipTaskbar: true, // Clean background utility living in system tray
    icon: path.join(__dirname, '../../build/icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      nodeIntegration: false,
      contextIsolation: true,
      // Keeps the reminder punctual. The renderer now wakes about once a minute
      // instead of every second, so leaving throttling off costs almost nothing.
      backgroundThrottling: false,
    },
  });

  mainWindow.setAlwaysOnTop(true, 'screen-saver', 1);
  mainWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });

  const distPath = app.isPackaged
    ? path.join(app.getAppPath(), 'dist/index.html')
    : path.join(__dirname, '../../dist/index.html');

  if (isDev && process.env.VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else if (isDev) {
    mainWindow.loadURL('http://localhost:5173').catch(() => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.loadFile(distPath);
      }
    });
  } else {
    mainWindow.loadFile(distPath);
  }

  mainWindow.webContents.on('did-finish-load', () => {
    log('Main window finished loading');
    // Sync state the renderer may have missed (e.g. after a reload)
    mainWindow.webContents.send('toggle-pause', isPaused);
    mainWindow.webContents.send('presence-status', presence);
  });

  // Start click-through; the hit test below re-enables clicks over Spider-Man and the pill
  mouseCaptured = false;
  mainWindow.setIgnoreMouseEvents(true, { forward: true });
  updateMouseHandling();

  mainWindow.on('closed', () => {
    stopHitTesting();
    mainWindow = null;
  });
}

// Build and update System Tray
function updateTrayMenu() {
  if (!tray) return;

  const contextMenu = Menu.buildFromTemplate([
    { label: 'Spider-Man Hydration', enabled: false },
    { type: 'separator' },
    {
      label: 'Log a drink',
      click: () => {
        if (mainWindow) mainWindow.webContents.send('action-drink');
      },
    },
    {
      label: 'Show reminder now',
      click: () => {
        if (mainWindow) mainWindow.webContents.send('trigger-reminder');
      },
    },
    {
      label: 'Settings',
      click: () => {
        if (mainWindow) mainWindow.webContents.send('open-settings');
      },
    },
    { type: 'separator' },
    {
      label: isPaused ? 'Resume reminders' : 'Pause reminders',
      click: () => {
        isPaused = !isPaused;
        log(`Hydration reminders ${isPaused ? 'paused' : 'resumed'}`);
        if (mainWindow) mainWindow.webContents.send('toggle-pause', isPaused);
        updateTrayMenu();
      },
    },
    { type: 'separator' },
    {
      label: 'Exit',
      click: () => {
        log('User initiated exit from System Tray');
        app.quit();
      },
    },
  ]);

  tray.setContextMenu(contextMenu);
}

function createTray() {
  const iconPath = path.join(__dirname, '../../build/icon.png');
  let trayIcon;

  if (fs.existsSync(iconPath)) {
    trayIcon = nativeImage.createFromPath(iconPath).resize({ width: 20, height: 20 });
  } else {
    // Vector fallback icon
    const svgIcon = `
      <svg width="32" height="32" viewBox="0 0 32 32" xmlns="http://www.w3.org/2000/svg">
        <circle cx="16" cy="16" r="14" fill="#8a1c2b"/>
        <ellipse cx="16" cy="16" rx="10" ry="12" fill="#6e1522"/>
        <path d="M 10 14 C 11 11 14 11 14 16 C 14 18 10 18 10 14 Z" fill="#ffffff" stroke="#0f172a" stroke-width="1.2"/>
        <path d="M 22 14 C 21 11 18 11 18 16 C 18 18 22 18 22 14 Z" fill="#ffffff" stroke="#0f172a" stroke-width="1.2"/>
      </svg>
    `;
    trayIcon = nativeImage.createFromBuffer(Buffer.from(svgIcon)).resize({ width: 20, height: 20 });
  }

  tray = new Tray(trayIcon);
  tray.setToolTip('Spider-Man Hydration Reminder');

  updateTrayMenu();

  tray.on('double-click', () => {
    if (mainWindow) mainWindow.webContents.send('open-settings');
  });

  log('System tray initialized');
}

// System Idle, Lock & Sleep/Wake Monitoring
function computePresence() {
  if (isSuspended) return 'suspended';
  if (isLocked) return 'locked';
  try {
    const state = powerMonitor.getSystemIdleState(IDLE_THRESHOLD_SECONDS);
    if (state === 'locked') return 'locked';
    if (state === 'idle') return 'idle';
  } catch (err) {}
  return 'active';
}

function updatePresence() {
  const next = computePresence();
  if (next === presence) return;
  presence = next;
  log(`Presence changed: ${presence}`);
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('presence-status', presence);
  }
}

function startSystemMonitoring() {
  if (presenceCheckInterval) clearInterval(presenceCheckInterval);

  // Cheap local check; IPC is only sent when the presence state actually changes.
  presenceCheckInterval = setInterval(updatePresence, PRESENCE_CHECK_MS);

  powerMonitor.on('suspend', () => {
    log('System entered sleep/suspend. Pausing timers.');
    isSuspended = true;
    updatePresence();
  });

  powerMonitor.on('resume', () => {
    log('System resumed from sleep. Resuming timers.');
    isSuspended = false;
    updatePresence();
  });

  powerMonitor.on('lock-screen', () => {
    isLocked = true;
    updatePresence();
  });

  powerMonitor.on('unlock-screen', () => {
    isLocked = false;
    updatePresence();
  });

  // Keep the overlay aligned when resolution, scaling or taskbar position changes
  screen.on('display-metrics-changed', applyOverlayBounds);
  screen.on('display-added', applyOverlayBounds);
  screen.on('display-removed', applyOverlayBounds);
}

// IPC Handlers
ipcMain.handle('get-settings', () => {
  return loadStoredSettings();
});

ipcMain.handle('save-settings', (_event, settings) => {
  return saveStoredSettings(settings);
});

ipcMain.handle('get-login-item-settings', () => {
  return app.getLoginItemSettings(loginItemTarget()).openAtLogin;
});

// What Windows runs at login. When running from source (not installed), electron.exe
// needs the app folder as an argument, otherwise it opens an empty default window.
// Electron writes the entry unquoted, so quote the folder in case it contains spaces.
function loginItemTarget() {
  const args = app.isPackaged ? ['--hidden'] : [`"${app.getAppPath()}"`, '--hidden'];
  return { path: process.execPath, args };
}

ipcMain.handle('set-login-item-settings', (_event, enabled) => {
  log(`Setting Windows login auto-start: ${enabled}`);
  app.setLoginItemSettings({
    openAtLogin: !!enabled,
    ...loginItemTarget(),
  });
  return app.getLoginItemSettings(loginItemTarget()).openAtLogin;
});

ipcMain.handle('save-custom-audio', (_event, soundType, base64Data, extension) => {
  try {
    const fileName = `${soundType}_${Date.now()}.${extension || 'mp3'}`;
    const targetPath = path.join(soundsDirPath, fileName);
    const buffer = Buffer.from(base64Data, 'base64');
    fs.writeFileSync(targetPath, buffer);
    log(`Saved custom audio file for ${soundType} at: ${targetPath}`);
    return `file://${targetPath.replace(/\\/g, '/')}`;
  } catch (err) {
    log(`Failed to save custom audio: ${err.message}`);
    return null;
  }
});

// Click-through control
// The overlay lets clicks pass through to the desktop except over Spider-Man, the bubble,
// the pill and dialogs. Electron's `forward` option is supposed to deliver mouse movement
// to a click-through window so the page can opt back in, but on Windows it depends on a
// Chromium helper window that is often not created, leaving everything unclickable.
// So the main process decides instead:
//  - compact mode: the window is just the pill, so it always accepts clicks;
//  - full mode: the cursor is checked every HIT_TEST_MS and the page reports whether
//    something clickable is under it. This only runs while Spider-Man or a dialog is up.
const HIT_TEST_MS = 50;
let mouseCaptured = false;
let hitTestInterval = null;

function setMouseCaptured(capture) {
  if (!mainWindow || mainWindow.isDestroyed() || capture === mouseCaptured) return;
  mouseCaptured = capture;
  if (capture) {
    mainWindow.setIgnoreMouseEvents(false);
  } else {
    mainWindow.setIgnoreMouseEvents(true, { forward: true });
  }
}

function hitTestCursor() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const cursor = screen.getCursorScreenPoint();
  const bounds = mainWindow.getBounds();
  const x = cursor.x - bounds.x;
  const y = cursor.y - bounds.y;
  if (x < 0 || y < 0 || x >= bounds.width || y >= bounds.height) {
    setMouseCaptured(false);
    return;
  }
  mainWindow.webContents.send('hit-test', { x, y });
}

function stopHitTesting() {
  if (hitTestInterval) clearInterval(hitTestInterval);
  hitTestInterval = null;
}

function updateMouseHandling() {
  if (overlayMode === 'compact') {
    stopHitTesting();
    setMouseCaptured(true);
  } else if (!hitTestInterval) {
    hitTestInterval = setInterval(hitTestCursor, HIT_TEST_MS);
  }
}

ipcMain.on('hit-test-result', (_event, overClickable) => {
  if (overlayMode === 'full') setMouseCaptured(!!overClickable);
});

// Direct requests from the page (e.g. while a dialog is open). In compact mode the
// window stays clickable regardless.
ipcMain.on('set-ignore-mouse-events', (_event, ignore) => {
  setMouseCaptured(overlayMode === 'compact' ? true : !ignore);
});

function isValidPoint(p) {
  return p && Number.isFinite(p.x) && Number.isFinite(p.y);
}

ipcMain.on('set-overlay-mode', (_event, mode, size) => {
  if (mode !== 'compact' && mode !== 'full') return;
  if (mode === 'compact' && size && Number.isFinite(size.width) && Number.isFinite(size.height)) {
    compactSize = { width: size.width, height: size.height };
  }
  if (isValidPoint(size)) pillPosition = { x: size.x, y: size.y };
  overlayMode = mode;
  applyOverlayBounds();
  updateMouseHandling();
});

// Live updates while the pill is being dragged
ipcMain.on('set-pill-position', (_event, position) => {
  if (!isValidPoint(position)) return;
  pillPosition = { x: position.x, y: position.y };
  if (overlayMode === 'compact') applyOverlayBounds();
});

ipcMain.on('close-app', () => {
  log('Close app requested');
  app.quit();
});

// App Lifecycle
if (gotTheLock) {
  app.whenReady().then(() => {
    // Check auto-start initial status
    const stored = loadStoredSettings();
    if (stored.startWithWindows) {
      app.setLoginItemSettings({
        openAtLogin: true,
        ...loginItemTarget(),
      });
    }

    createOverlayWindow();
    createTray();
    startSystemMonitoring();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createOverlayWindow();
      }
    });
  });

  app.on('window-all-closed', () => {
    if (presenceCheckInterval) clearInterval(presenceCheckInterval);
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });

  app.on('before-quit', () => {
    log('Application shutting down gracefully.');
  });
}
