const { contextBridge, ipcRenderer } = require('electron');

// Registers a listener and returns a function that removes it,
// so the renderer can subscribe once and clean up without leaking listeners.
function subscribe(channel, handler) {
  const listener = (_event, ...args) => handler(...args);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld('electronAPI', {
  // Settings & Storage IPC
  getSettings: () => ipcRenderer.invoke('get-settings'),
  saveSettings: (settings) => ipcRenderer.invoke('save-settings', settings),
  getLoginItemSettings: () => ipcRenderer.invoke('get-login-item-settings'),
  setLoginItemSettings: (enabled) => ipcRenderer.invoke('set-login-item-settings', enabled),
  saveCustomAudio: (soundType, base64Data, extension) =>
    ipcRenderer.invoke('save-custom-audio', soundType, base64Data, extension),

  // Window & Mouse Forwarding
  setIgnoreMouseEvents: (ignore, options) => {
    ipcRenderer.send('set-ignore-mouse-events', ignore, options);
  },
  // 'compact' shrinks the window to the countdown pill; 'full' restores the full overlay
  setOverlayMode: (mode, size) => {
    ipcRenderer.send('set-overlay-mode', mode, size);
  },
  // Moves the pill (and the compact window) while it is dragged
  setPillPosition: (position) => {
    ipcRenderer.send('set-pill-position', position);
  },
  closeApp: () => {
    ipcRenderer.send('close-app');
  },
  // Main process asks whether something clickable is under the cursor (window coordinates)
  onHitTest: (callback) => subscribe('hit-test', (point) => callback(point)),
  sendHitTestResult: (overClickable) => {
    ipcRenderer.send('hit-test-result', !!overClickable);
  },

  // Event Listeners from Main Process / System Tray (each returns an unsubscribe function)
  onTriggerReminder: (callback) => subscribe('trigger-reminder', (forcedAnim) => callback(forcedAnim)),
  onOpenSettings: (callback) => subscribe('open-settings', () => callback()),
  onDrinkWater: (callback) => subscribe('action-drink', () => callback()),
  onSnoozeReminder: (callback) => subscribe('action-snooze', () => callback()),
  onPresenceStatus: (callback) => subscribe('presence-status', (state) => callback(state)),
  onTogglePause: (callback) => subscribe('toggle-pause', (paused) => callback(paused)),
});
