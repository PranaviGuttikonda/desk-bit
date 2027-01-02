# Bit

A tiny 3D robot that lives on your Mac desktop. Bit floats in the corner of your screen, follows your cursor with its eyes, and speaks up when something needs your attention: reminders you set, classes about to start, Canvas due dates, GitHub reviews and CI, water and stretch breaks, and the end of a focus session.

<img src="docs/bit-demo.gif" alt="Bit looking around, winking, hopping, making heart eyes and humming along" width="720">

<img src="docs/screenshot.png" alt="Bit with his usual eyes, happy, in love, and winking" width="720">

## Features

- **Always on your desktop.** A transparent, always-on-top window that shows on every Space. Empty parts of the window let clicks through to whatever is underneath.
- **Alive.** Bit breathes, blinks at random, and turns its head and eyes toward your cursor anywhere on screen.
- **A personality of its own.** While you work, Bit looks around, winks, squints happily, tilts its head, bounces, stretches and hums along in its headphones. It gets curious when your cursor comes close, makes heart eyes when you hover over it, and goes dizzy if you shake the mouse. Leave the mouse alone and it gets drowsy, yawns and falls asleep (sooner at night); move it and Bit wakes with a start.
- **Reminders.** One-time, daily or weekday reminders. When one is due, Bit's ears twitch while a message "loads" on its screen, it leans in, taps its screen, and shows a speech bubble with Done and Snooze. You also get a macOS notification.
- **Call him anytime.** Press **Option + Shift + B** (or click him while he peeks) and Bit climbs all the way up with the Ask tab open, even over a full-screen video or slides. Close the panel and he goes back to peeking.
- **Talk to him.** Double-tap the **right Option** key (or press **Option + Shift + Space**, or the mic button in the Ask tab) and just say it. Bit shows what he hears as you talk, stops listening when you pause, and reads the answer out loud with your Mac's voice. Speech recognition runs on your Mac whenever your language supports it.
- **Ask him things.** Bit has a chat in his panel that runs on Apple's on-device model, so it is free, private and works offline. Ask "what's due this week?" or "what's next today?" and he answers from your reminders, calendars and GitHub. Say "remind me to submit Lab 7 tomorrow at 9" or "help me focus for 25 minutes" and he does it. His screen shows thinking dots while he works on an answer.
- **Classes and due dates.** Add a calendar link from Canvas, Google Calendar, Outlook or iCloud and Bit gives you a heads-up 10 minutes before each class or event, and reminds you about assignments the evening before and 2 hours before they are due. Everything coming up shows in one list in the panel.
- **GitHub.** Connect a token and Bit tells you about review requests, mentions, assignments and CI results, with an Open button that takes you to the pull request.
- **Grooves to your music.** While Spotify or Apple Music is playing, Bit nods along on the beat with little notes floating on his screen, and doesn't doze off mid-song. The players don't share a song's tempo, so he keeps a steady 104 BPM groove. The first time, macOS asks whether Bit may see what they're playing. Turn it off in Settings.
- **Weather.** Add your city in Settings and Bit checks the forecast (from Open-Meteo, no account needed). Ask him "What's the weather?", "Will it rain today?" or "Do I need a jacket?", and the current conditions sit in his menu bar menu. About half an hour before your first class he tells you what to grab: a jacket, boots, an umbrella. The morning briefing includes the weather too.
- **Battery buddy.** At 15% battery he looks worried and asks for the charger, again at 5%, and says thanks when you plug in. A dying battery gets through even during a focus session.
- **Morning briefing.** The first time Bit sees you each day (between 5 AM and 5 PM), he pops up with a short summary built from your real calendar: what's left today and what's due in the next two days. Turn it off in Settings.
- **Focus buddy.** During a focus session, if you open YouTube, Instagram, Reddit, WhatsApp and the like, Bit gives you a stern look, shakes his head and says how many minutes are left, at most once every two minutes. Turn it off in Settings.
- **Countdowns.** Add a date to count down to ("Finals", "Trip home") and the nearest one sits next to Bit's menu bar icon ("Finals 9d"), with all of them in the panel and the menu. Within a week, it shows up in the morning briefing too. Past ones clear themselves.
- **Breaks.** Optional water (every 90 minutes) and stretch (every hour) nudges.
- **Focus.** A 15, 25 or 50 minute focus timer shown on Bit's face, with a small celebration at the end.
- **Sits where you work.** Bit perches on the top edge of the window you are using and hops over when you switch windows. Drag him somewhere else and that becomes his corner for a while.
- **Knows when you're watching.** In a full-screen app Bit peeks over the bottom edge and ducks when your cursor comes close. When a video is on (a video player, or a video site like Netflix or YouTube, playing or paused), he sinks out of sight, peeks up for a few seconds when you move the mouse (like the player's own controls), and shows a white dot when a reminder comes in; click him to read it. Leave the video and he's back. Coding apps such as VS Code and Terminal don't count as full screen (the list is `WORK_APPS` in `src/main/fullscreen.js`).
- **Moves like a character.** On the desktop he climbs up from behind the edge he stands on: peeks over, looks around, grabs the edge, pulls himself up and step-hops onto it, slowly and gently. In full screen he rises calmly from the bottom edge of the screen. Going away to hide, he waves bye and sinks back down; just switching spots (or ducking out of a full-screen video), he slips down without the goodbye.
- **Can stay out of sight.** Turn on "Hide until something is due" and Bit only pops up when he has something to tell you.
- **Menu bar.** Next reminder, next class or due date, and the song that's playing at a glance, plus quick actions and an "Open at login" toggle.

### Shortcuts

| Keys | What it does |
| --- | --- |
| Option + Shift + B | Bring Bit up with the Ask tab open, even over a full-screen app |
| Double-tap right Option | Talk to Bit; double-tap again to stop listening early |
| Option + Shift + Space | The same, as a backup |

## Getting started

Requirements: macOS and Node.js 20 or newer. The assistant also needs macOS 26 with Apple Intelligence (see below).

```bash
git clone https://github.com/PranaviGuttikonda/desk-bit.git
cd desk-bit
npm install
npm start
```

Bit appears in the bottom-right corner of your screen.

### Permissions

macOS asks for each of these the first time Bit needs it. They apply to the app you run Bit from (Terminal or VS Code while developing, Bit itself once built), so a fresh build may ask again.

| Permission | Why |
| --- | --- |
| Accessibility | See which app is in front and whether it is in full screen |
| Automation: System Events, Google Chrome or Safari | Read the front browser tab, to tell a video site apart from other full-screen pages |
| Automation: Spotify or Music | See whether music is playing, and play, pause or skip when you ask |
| Microphone and Speech Recognition | Talk to Bit |
| Input Monitoring | Notice a double tap of the right Option key. Bit only watches modifier keys and whether any other key was pressed, never what you type |

Accessibility is under **System Settings > Privacy & Security > Accessibility**; the menu bar icon links straight there.

### Using Bit

- Drag Bit to move it. It remembers where you leave it.
- Click Bit (or the **+** button) to open the panel and add reminders.
- Use the menu bar icon to hide Bit, start a focus session or quit.

### Turning on the assistant

The chat uses Apple's Foundation Models framework, so it needs a Mac with Apple silicon, macOS 26 or newer, Apple Intelligence turned on (System Settings > Apple Intelligence & Siri), and Xcode 26 to build the helper once:

```bash
npm run build:ai
npm start
```

This compiles `native/BitAI` into a small command-line helper, `bit-ai`. Bit starts it in the background and talks to it over stdin and stdout. Without it, everything else works and the Ask tab explains what is missing.

### Connecting your calendars and GitHub

Open the panel and go to **Connect**.

- **Canvas:** in Canvas, open Calendar and click **Calendar Feed** at the bottom right. Copy the link and paste it into Bit.
- **Google Calendar:** Settings, choose the calendar, then copy **Secret address in iCal format**.
- **Outlook:** Settings, Calendar, Shared calendars, **Publish a calendar**, then copy the ICS link.
- **GitHub:** create a classic token with only the `notifications` scope (the panel has a link that fills this in) and paste it. Fine-grained tokens can't read notifications yet.

Calendar links are private, so treat them like passwords. Bit keeps them in its data file on your Mac and stores the GitHub token encrypted with your macOS keychain.

Build a standalone app:

```bash
npm run dist
```

This builds the AI helper too. The `.dmg` lands in `dist/`, or copy the app straight into Applications:

```bash
rm -rf /Applications/Bit.app && cp -R dist/mac-arm64/Bit.app /Applications/
```

The build is unsigned, so the first time you open it, right-click the app and choose **Open**. To see its log, run `/Applications/Bit.app/Contents/MacOS/Bit` from a terminal.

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

**Scheduling lives in the main process**, so reminders fire even while the window is hidden. `Scheduler` checks every five seconds, in order: a finished focus session, a due reminder, an alert from a connection, then break nudges. Only one alert is open at a time.

**The assistant.** `bit-ai` (Swift) keeps one `LanguageModelSession` and reads one JSON request per line. Before each question, Bit adds a short summary of your schedule (`describeSchedule` in `assistant.js`), sized for the on-device model's small context window. The model can call two tools, `addReminder` and `startFocus`; the helper only describes the action, and the main process checks it before doing anything. Conversations reset after 10 quiet minutes, or when they outgrow the context window.

**Connections.** `Connections` downloads each calendar feed every 15 minutes, expands repeating events (weekly class schedules) with a small iCalendar reader in `ical.js`, and checks every 30 seconds for heads-ups that are due. Each heads-up fires once and is skipped if it is more than 20 minutes late, so waking the laptop doesn't replay a day of alerts. Canvas assignments are recognized by their event IDs. GitHub is polled with `If-Modified-Since` at the interval GitHub asks for.

**Full screen.** `fullscreen.js` asks System Events, about every 0.7 seconds, whether the front app has a window in full screen (the `AXFullScreen` attribute; window sizes can't tell on Macs with a notch). It waits for two matching answers before switching. `video.js` then decides whether a video is on: a video player app, a video site in the front browser tab (Chrome and Safari report the tab's title and address), or the front app keeping the display awake for playback. In full screen Bit's window never hides: it stays at the screen's edge and he sinks below it, because a window shown again over a full-screen app can briefly land in the wrong place.

**Smooth entrances.** Whenever Bit's window has to appear or move to a new spot, it is invisible until the page reports that his starting pose has been drawn there, so an old frame never flashes up first.

**Click-through.** The window ignores the mouse by default and forwards pointer movement to the page. The page raycasts against the robot and checks whether the pointer is over a control, and only then asks the main process to accept clicks.

**The face is a canvas texture.** Expressions and notification icons are drawn in 2D every frame and mapped onto the screen mesh, so adding a new expression is a few lines in `face.js`.

**Animation** is a small state machine in `animator.js`. Every joint eases toward a target pose each frame, and a notification is a timeline in seconds: signal, lean in, gesture, ease back.

## Project structure

```
src/
  main/
    main.js          window, tray, notifications, IPC
    scheduler.js     reminders, breaks, focus timer
    connections.js   calendar feeds, Canvas due dates, GitHub notifications
    ical.js          reads .ics calendar feeds, including repeating events
    assistant.js     runs the on-device AI helper and builds its context
    buddy.js         morning briefing and focus-buddy rules
    music.js         notices when Spotify or Apple Music is playing
    video.js         tells a playing video apart from other full-screen apps
    weather.js       forecast for your city and what-to-bring advice
    battery.js       battery level and when to ask for the charger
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
native/
  BitAI/             Swift helper: Apple's on-device model and speech recognition
  fake-bit-ai.js     stand-in helper used by the tests
assets/              app and menu bar icons
test/                unit tests (node:test)
```

## Roadmap

- Read the macOS Calendar app directly, without a link
- Canvas announcements and grades
- More expressions and idle animations

## License

MIT
