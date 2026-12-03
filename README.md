# Bit

A tiny 3D robot that lives on your Mac desktop. Bit floats in the corner of your screen, follows your cursor with its eyes, and speaks up when something needs your attention: reminders you set, water and stretch breaks, and the end of a focus session.

<img src="docs/screenshot.png" alt="Bit with his usual eyes, happy, in love, and winking" width="720">

## Features

- **Always on your desktop.** A transparent, always-on-top window that shows on every Space. Empty parts of the window let clicks through to whatever is underneath.
- **Alive.** Bit breathes, blinks at random, and turns its head and eyes toward your cursor anywhere on screen.
- **A personality of its own.** While you work, Bit looks around, winks, squints happily, tilts its head, bounces, stretches and hums along in its headphones. It gets curious when your cursor comes close, makes heart eyes when you hover over it, and goes dizzy if you shake the mouse. Leave the mouse alone and it gets drowsy, yawns and falls asleep (sooner at night); move it and Bit wakes with a start.
- **Reminders.** One-time, daily or weekday reminders. When one is due, Bit's ears twitch while a message "loads" on its screen, it leans in, taps its screen, and shows a speech bubble with Done and Snooze. You also get a macOS notification.
- **Breaks.** Optional water (every 90 minutes) and stretch (every hour) nudges.
- **Focus.** A 15, 25 or 50 minute focus timer shown on Bit's face, with a small celebration at the end.
- **Sits where you work.** Bit perches on the top edge of the window you are using and hops over when you switch windows. Drag him somewhere else and that becomes his corner for a while.
- **Quiet during full screen.** When a video, slides or a game goes full screen, Bit peeks over the bottom edge for a moment and then hides; moving the mouse brings him back up to peek, like the video controls. When a reminder comes in, he peeks back up with a white dot by his head; click him to read the whole message. Turn peeking off and he stays hidden, with only the Mac notification. Coding apps such as VS Code and Terminal don't count as full screen (the list is `WORK_APPS` in `src/main/fullscreen.js`).
- **Moves like a character.** Arriving, he climbs up from behind the edge he stands on (a window's top edge or the bottom of the screen): peeks over, looks around, grabs the edge, pulls himself up and step-hops onto it, slowly and gently. Going away to hide, he waves bye and sinks back down; just switching spots (or ducking out of a full-screen video), he slips down without the goodbye.
- **Can stay out of sight.** Turn on "Hide until something is due" and Bit only pops up when he has something to tell you.
- **Menu bar.** Next reminder at a glance, quick actions, and an "Open at login" toggle.

## Getting started

Requirements: macOS and Node.js 20 or newer.

```bash
git clone https://github.com/PranaviGuttikonda/desk-bit.git
cd desk-bit
npm install
npm start
```

Bit appears in the bottom-right corner of your screen.

To let Bit hide while a full-screen app is in front, macOS needs to allow it to read window states: **System Settings > Privacy & Security > Accessibility**, then turn on the app you started Bit from (Terminal, VS Code, or Bit itself once built). The menu bar icon links straight there.

- Drag Bit to move it. It remembers where you leave it.
- Click Bit (or the **+** button) to open the panel and add reminders.
- Use the menu bar icon to hide Bit, start a focus session or quit.

Build a standalone app:

```bash
npm run dist
```

The `.dmg` lands in `dist/`. The build is unsigned, so the first time you open it, right-click the app and choose **Open**.

Run the tests:

```bash
npm test
```

## How it works

Bit is an [Electron](https://www.electronjs.org/) app with a [three.js](https://threejs.org/) renderer.

| Process | Responsibility |
| --- | --- |
| Main (`src/main`) | Window, menu bar, notifications, scheduling, saving data |
| Preload (`src/preload`) | A small bridge between the page and the main process |
| Renderer (`src/renderer`) | The 3D robot, its animations and the reminder panel |

**Scheduling lives in the main process**, so reminders fire even while the window is hidden. `Scheduler` checks every five seconds, in order: a finished focus session, a due reminder, then break nudges. Only one alert is open at a time.

**Click-through.** The window ignores the mouse by default and forwards pointer movement to the page. The page raycasts against the robot and checks whether the pointer is over a control, and only then asks the main process to accept clicks.

**The face is a canvas texture.** Expressions and notification icons are drawn in 2D every frame and mapped onto the screen mesh, so adding a new expression is a few lines in `face.js`.

**Animation** is a small state machine in `animator.js`. Every joint eases toward a target pose each frame, and a notification is a timeline in seconds: signal, lean in, gesture, ease back.

## Project structure

```
src/
  main/
    main.js          window, tray, notifications, IPC
    scheduler.js     reminders, breaks, focus timer
    store.js         JSON persistence in the app's data folder
  preload/
    preload.js       contextBridge API exposed as window.bit
  renderer/
    index.html
    styles.css
    app.js           scene setup, panel UI, click-through, dragging
    bit/
      model.js       the 3D model built from rounded boxes
      face.js        screen expressions and icons
      animator.js    breathing, blinking, gestures
      behavior.js    personality: sleepiness, reactions, idle acts
assets/              app and menu bar icons
test/                scheduler tests (node:test)
```

## Roadmap

- GitHub notifications: CI passing or failing, review requests
- Calendar events as reminders
- More expressions and idle animations

## License

MIT
