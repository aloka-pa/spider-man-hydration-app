# Spider-Man Hydration Reminder

**Your friendly neighborhood water break.** Spider-Man swings onto your screen when it's time to drink, then gets out of your way.

<p align="center">
  <img src="src/screenshots/reminder_2.png" width="49%" alt="Spider-Man perched by the countdown pill: You forgot something... WATER." />
  <img src="src/screenshots/success.png" width="49%" alt="Spider-Man hanging upside down with confetti after you log a drink" />
</p>

A small Windows desktop app built with Electron and React.

> **This is my version of [spider-man-hydration](https://github.com/premsaisurisetty-a11y/spider-man-hydration).**
> All credit for the original app goes to its owner. This version fixes these bugs:
>
> - **Countdown stalls.** The idle check paused the timer after only 60 seconds without input. Suspend and resume shared the tray's pause flag. IPC listeners were re-registered on every render and never removed, which leaked listeners and ran stale closures. The timer is now timestamp-based, and the tray pause, idle state and suspend state are tracked separately.
> - **Overlay pinned to the top-left.** The components used Tailwind utility classes, but Tailwind isn't installed, so the positioning classes never existed. The missing utilities are now defined in CSS.
> - **Unclickable buttons.** `setIgnoreMouseEvents({ forward: true })` depends on Chromium's legacy `Chrome_RenderWidgetHostHWND`, which often isn't created on Windows. The main process now hit-tests the cursor against the page itself.
> - **Broken Start with Windows.** When run from source, the login item launched `electron.exe` without the app path, which opened an empty default window. The app folder is now passed, quoted, as an argument.
> - **Daily counters never reset.** Day rollover only ran in the `localStorage` initializer. The stats loaded from `settings.json` then replaced that result without a date check, and `updateStats()` stamped `lastDate` as today without clearing the counts. So "Drinks today" kept growing across days. Stats are now rolled on load, on every update, and by a midnight timer while the app runs.
> - **Frozen day streak.** The streak only increased on a launch-time date change, never in the Electron path, and it counted launches rather than days with a drink. Missed days never reset it. It now tracks `lastDrinkDate`: it goes up on the first drink of a consecutive day and drops to 0 after a gap. Stats saved in the old format are migrated.
> - **"Reset today's stats" wiped the streak.** It now clears only today's counters.
> - **Snooze replies ignored the setting.** Each pose's `snoozeReaction` had "5 minutes" hard-coded, whatever the snooze length was set to. The replies now use a `{mins}` placeholder, filled in from `settings.snoozeMinutes` with the correct singular or plural.
> - **`npm install` failures.** `.npmrc` hard-coded `cache=a:/npm_cache`. That file has been removed.
>
> It also adds a draggable pill, a dark-red redesign, and lower idle cost: the renderer wakes once a minute instead of every second, the window shrinks to the pill when Spider-Man is hidden, and the backdrop blur is gone.

## What it does

- **Countdown pill.** It shows the time until your next reminder. Drag it anywhere on screen.
- **7 entrances.** He drops in, swings in, clings to the wall or peeks out. No pose repeats until all seven have appeared.
- **Notices when you're away.** The countdown pauses while your PC is locked or asleep, or you haven't touched it for 5 minutes.
- **Tray menu.** Log a drink, show a reminder now, pause, open Settings, or exit.
- **Stats.** Tracks glasses logged and your daily streak. You can also upload your own sounds.
- **Light on your PC.** While he's hidden, the window is just the pill and wakes about once a minute.

## Setup

You need **Windows 10 or 11**, [Node.js](https://nodejs.org) 18 or newer (the LTS version is fine), and [Git](https://git-scm.com).

1. **Fork** this repo on GitHub, then clone your fork:

   ```powershell
   git clone https://github.com/<your-username>/spider-man-hydration-app.git
   cd spider-man-hydration-app
   ```

2. **Install dependencies:**

   ```powershell
   npm install
   ```

3. **Run it:**

   ```powershell
   npm start
   ```

   This is development mode: the app reloads when you edit the code in `src/`.

To run it without the dev server:

```powershell
npm run build
npx electron .
```

To build a Windows installer, run `npm run dist:win`. The installer is written to `release/`.

<p align="center">
  <img src="src/screenshots/reminder.png" width="49%" alt="Spider-Man swinging in from the top corner" />
  <img src="src/screenshots/reminder_4.png" width="49%" alt="Spider-Man swinging in with another reminder" />
</p>

## Using it

| To do this | Do this |
| :--- | :--- |
| Move the pill | Drag it |
| Get a reminder now | Click **Next** on the pill |
| Change timers, size, sound or startup | Click **Settings** on the pill |
| Log a drink, pause or quit | Right-click the tray icon |

**Start with Windows:** turn it on in Settings > System. If you run the app from source, keep the cloned folder where it is, because the startup entry points to it.

## Your data

Settings, stats and uploaded sounds are stored in `%APPDATA%\spider-man-hydration-reminder\`. To reset everything, delete that folder.

## Troubleshooting

- **Your changes don't show up, or the app won't open.** Only one copy can run at a time. Right-click the tray icon, choose **Exit**, then start it again.
- **`npm start` hangs.** Something else is already using port 5173. Close it, usually another Vite dev server, and try again.

## Project layout

```text
src/main/       Electron main process: window, tray, startup, idle detection
src/renderer/   React interface: pill, Spider-Man, speech bubble, settings
build/          App icons
```

<p align="center">
  <img src="src/screenshots/reminder_3.png" width="49%" alt="Spider-Man clinging to the wall: Come on, just one big gulp!" />
  <img src="src/screenshots/snooze_3.png" width="49%" alt="Spider-Man after you snooze: Fine... 5 minutes." />
</p>

---

Fan project for personal use. Spider-Man is a trademark of Marvel. This project is not affiliated with or endorsed by Marvel or Sony.
