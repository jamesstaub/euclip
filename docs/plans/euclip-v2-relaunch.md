# Euclip v2 relaunch plan

Written 2026-11-22, revised the same day with the owner's answers. Companion to `euclip-v2-code-and-ui.md` (how the app works) and `cracked-up-and-euclip-v2.md` (the library). This document reviews where v2 stands, names what must be fixed before a public launch, and orders the work after it.

The comparison with other tools in section 3 is from general knowledge and was not re-checked against their current releases.

## 1. Where v2 stands

`client-v2` is a client-only Ember app of about 26,000 lines with 481 passing tests. It has declared controls, step grids with generators, per-step lanes, a waveform editor with slicing, a synth editor, a signal chain that edits the script, a sound browser on the v1 library, a phone layout, and one project kept in the browser.

The owner has been using it and testing it on real devices. Coverage in Safari and Firefox should still be confirmed against the owner's findings before launch.

The model is sound and distinctive: structure in code, values in the project, controls declared by the script, and every UI edit of structure written back as code. Nothing in this plan changes that.

v1 is deprecated. There are no v1 projects to preserve and no conversion. The Rails app stays as the server and gains the `/v2` API.

## 2. Critical issues

### Must fix before anyone outside uses it

| Issue | Why it is critical | Fix |
|---|---|---|
| **One project, in one browser, with no way out** | There is no export, no import and no second project. Clearing site data loses everything. | Project file export and import, several local projects, and a visible "saved" state, before any cloud work. |
| **A script can freeze the tab** | Code runs as it is typed. `while (true)` hangs the page, and the endless-loop guard was never built. | A loop guard in script execution (instrumented loops or a time budget), with recovery to the last good version. |
| **cracked-up is a file link** | `"cracked-up": "file:../../cracked-up"` cannot be deployed. cracked-up is on GitHub, but both repos have unpushed work (46 commits in the library). | Push both. Until cracked-up is published, the deploy build must work from a git dependency or a packed tarball. Once stable, publish it to npm under a version, install it properly in Euclip in place of the file link, pin it, and keep the stored `crackedUpVersion` meaningful. |
| **Free-tier read costs** | Sounds are served from a storage bucket. Without limits on reads, bucket egress from the free tier, or from a scraper, can run up costs. | READ limits on storage, as designed in section 6 (signed URLs, rate limits, a daily byte budget for anonymous use, long cache lifetimes, a CDN). |

Audio output is not limited. A feedback delay or a widened range can be very loud, and users proceed at their own risk. No limiter is planned.

### Structural

- **Three files carry too much.** `app/audio/runner.ts` is 3,156 lines, `waveform/editor.gts` 2,431 and `signal-chain-pane.gts` 2,036. The runner holds building, stored values, per-step listeners, sync, lanes, sources and silence. Split it by concern before adding MIDI, snapshots and recording, all of which would land there.
- **v1 client code is still in the code base.** Done in Phase 0. The Rails app stays as the server.
- **Tests.** Lost browser tests are not a concern. The rule from now on: every new feature adds tests to the suite in the repo, and the suite runs in CI.
- **Scripts run in the page.** That is right for your own code. It is not acceptable for anyone else's. Opening a shared project must never run its script with access to the page, the session or the API. The library's sandbox exists; the app does not use it yet. This gates every sharing feature (section 6).
- **Stored values grow without bound.** Values are kept for nodes that no longer exist so undo can restore them. Add pruning on save, and a size budget for the document. Snapshots keep values for removed controls on purpose (section 6a), so the budget must count them.
- **The design doc is long and layered.** It records decisions in the order they were made, including reversed ones. Rewrite it as a current description plus a short decision log.

### Usability

- **Concept load.** A newcomer meets units, glide, per step, lanes, generators, source versus processors, seq versus signal, and four kinds of menu. There is no first-run path. Hints are all behind "?".
- **No undo or redo buttons**, and none at all on a phone. These are to be built, in the project toolbar (section 5).
- **Errors are for coders.** A non-coder who breaks a script through the UI sees a "!" on the Script button and nothing they can act on.
- **Icons carry too much.** The chain toolbar has ten similar icons with labels only on hover. A separate design pass will address the signal-chain toolbar icons later.
- **No arrangement.** Everything is one loop. There is no way to chain patterns or build a song. See section 6a.
- **Accessibility has had no pass** beyond names on controls.

### Scale

- Performance was measured with four tracks. Set a budget (for example 16 tracks, 4 lanes each, signal view, on a mid-range phone) and test against it.
- Most rows re-render on every project revision. This was the cause of the menu bug; it will show up again as tracks grow.

## 3. Where it sits among peers

| Tool | What it is best at | Where Euclip differs |
|---|---|---|
| **TidalCycles / Strudel** | Pattern language of great depth; Strudel runs in the browser, shares by link and has a large community. | Euclip is graph-and-control first, not pattern-first. Its step grid is far simpler than Tidal's patterns, and its UI is far richer. |
| **ChucK / WebChucK** | Sample-accurate timing as a language feature; teaching and research. | Euclip hides timing behind sequences and has no comparable language depth. |
| **Sonic Pi** | Teaching, live performance, very gentle start. | Euclip has no curriculum or tutorial yet. |
| **Gibber, Glicol** | Browser live coding with audio graphs; Gibber annotates code with live values. | Closest in spirit. Euclip goes further in turning code into a full control surface. |
| **Estuary, Flok** | Shared live coding in a browser. | Euclip has no collaboration yet. |
| **Audiotool, BandLab, Soundtrap** | Browser DAWs with accounts, publishing and listening. | They have community and no code. Euclip has code and no community. |
| **Bespoke Synth, VCV Rack, Max** | Patching with scripting. | Desktop, patch-first. |

The open position is the one the goal names: **a tool a non-coder can play like a drum machine and a coder can open up completely, with the same project.** Strudel proves the appetite for share-by-link and remix. Audiotool proves listeners will come to a browser music site. Nobody has joined the two with a UI that non-coders can use.

What the leaders have that Euclip lacks: share by link, a gallery of examples, a tutorial, a pattern language, and a community place to talk.

## 4. Order of work

### Phase 0. Make it safe to show

Done:

- The LICENSE file (AGPL-3.0) and a licence note in the README.
- Mute and solo on each track's channel strip.
- The v1 client code is removed, and the build and CI run on `client-v2`.
- The runner is split by concern. Every new feature adds tests to the repo suite, which runs in CI.
- The loop guard.
- Local projects: several projects, export and import as a file, autosave state shown.
- Undo and redo buttons in the project toolbar, including on the phone.
- First-run experience: the welcome, a short guided tour, the in-app script reference and the starter projects.

Still open:

- A check that the Docker build works.
- Safari and Firefox: confirm coverage against the owner's findings, and fix what they show.

### Phase 1. Lock down the feature set

The aim is to finish the instrument and to freeze what other people's projects will depend on, before launch.

- Snapshots (section 6a).
- Arrangement: snapshots placed in time (section 6a).
- Recording: a record button in the transport, a recordings list, and recordings in the sound browser (section 5).
- MIDI: configuration, and MIDI learn and mapping to the UI. Clock later, if it is cheap (section 5).
- The swing dial (section 5).
- [x] (done 2026-12-02: 14 presets in six groups, plus the Sends starter) More New Track presets, built as the same template format that sharing will use later. **Owner's rule (2026-12-02): a track preset never needs the project script or a pool beyond the built-in sounds** (`TrackPreset` has no project-script field; a test builds and plays every preset in the default new project as it is). A track that needs project-level buses or other shared code is a project template (a starter), not a preset. So presets do not send to the default project's `reverb` and `delay` buses; a template that does is a starter.
- Finish the top bar and menu (section 5).
- Audio export of the loop as a WAV, done for real with the library's offline render.
- Freeze the decisions that projects will come to depend on:
  - the script API: function names and options;
  - the pending cracked-up renames: `bus.chain()` becomes send or branch, and `to(null)` becomes detach;
  - whether a pattern mini-language goes in the grid (section 9);
  - the `.euclip` file format (a zip of `project.json` and the sounds, file version 2; version 1 JSON files still import);
  - the snapshot and arrangement model in section 6a, including whether scripts are ever part of it;
  - the track preset format;
  - the signal-chain toolbar icon pass.

### Phase 2. Prepare for launch

- Launch the client-only app at euclip.app on Heroku. It is static files and puts no new load on it. The root address opens the app on a starter project. v1 is retired; there is no v1 path to keep.
- False-door prompts for the features that need accounts (section 7), with a mailing list behind them.
- Privacy-respecting usage counts and error reports, so the false doors and the crash rate can be read.
- Read limits and robots measures for the library and audio paths (section 6), before the library is public.
- cracked-up published to npm once stable, and installed properly in Euclip.
- [x] (done 2026-12-02: checked against the code, not memory) Verify the help content against the final UI: the welcome, the tour, the script reference and the starter projects. The tour now describes the song box, cards against blocks, dragging a card onto the timeline, the channel strip's mute and solo, the two footer tabs and the menu's MIDI; the reference gained the missing options (`unit`, `sequence`, the sampler and synced modes), a Tuning section (`noteToPitch`, `noteToFreq`, `semitonesToSpeed`, `speedToSemitones`, `speedBetween`, `scales`, `chords`), `bus.send()` and `bus.detach()`, and its examples are compiled and the tuning ones run by `tests/unit/help/reference-test.ts`; starter, preset and `?` hint texts corrected. Left for the interface to settle: `select()` has no built-in node parameter to act on yet (the reference says so). Not checked in a real browser: how the tour's longer text sits in its popover on a phone.
- A cross-browser and device pass.
- A performance budget, measured (section 2).
  - 2026-12-02: measured on a desktop; the numbers and proposed budgets are in "Performance budget" below. Phone numbers are still to be taken.
- An accessibility pass.
  - 2026-12-02: checked, not finished. axe is not installed (and is not to be added without the owner's say), so `tests/helpers/a11y.ts` checks the drawn page for names, roles and states on the wrong element, duplicate ids, dangling references and hidden elements that take focus, in the default project (Sound, Steps, Signal), the Song tab, the project and help menus, the reference, the welcome, the tour, MIDI map mode and the phone layout. Contrast is measured from the tokens in `tests/unit/contrast-test.ts`.
  - Fixed: the song position was a live region that changed every bar (now read on request, not announced); the lane bars have a range, words and Page Up/Down, Home/End; a popup menu gives focus back to its button when an item is chosen; placeholders and the error mark meet 4.5:1; the way out of the code editor (Escape, then Tab) is written in the script reference and tested.
  - Left for the owner: an on step and an off step differ only by colour (1.4:1); a section's snapshot cannot be replaced from the keyboard; the zoomed waveform's overview strip is pointer-only; some step cells and chain buttons are under 44px on a touch screen in narrow rows; the disabled-text greys; screen reader and real-device passes. Details are in the commit messages and the report of this pass.
- The sandbox for files opened from other people (section 6). Importing a `.euclip` file from someone else must not run its script with access to the page.
  - 2026-12-02: import validation is in place, apart from the sandbox (which this item still needs). A document from a file or from storage is held to limits (`project/limits.ts`, `project/sanitise.ts`): numbers are clamped, long lists and texts are cut, and a file with too many tracks, snapshots, sections or samples, a huge script, odd ids or prototype keys is refused.
  - 2026-12-03: sandbox stage 0 is built: a project opened from a `.euclip` file (or the old JSON) opens with its scripts NOT run until the person presses Trust this project. The state lives with the project's record in browser storage (`trusted`), never in the file or the document; `importFile` stores it untrusted whatever the file says, a copy of an untrusted project stays untrusted, and the runner and the audio service refuse to compile or run any text of an untrusted project (design in `euclip-v2-code-and-ui.md`). This makes opening a stranger's file safe; it is not the sandbox, and the item stays open. Remaining: stage 1, the sandboxed runner: an iframe on a separate origin with a CSP and no cookies, using `cracked-up/remote` (`compile` hands the text to it and the runner dispatches the commands it sends back), so that a trusted-by-a-click project, and every shared or collaborative one, runs without the page's privileges; stage 2, hardening: limits on what the sandbox can fetch and spend (CPU, memory, audio nodes), reviewing what the remote protocol lets a script ask the page for, and the share-link flow on top of it. Until stage 1, pressing Trust runs the stranger's code in the page.
  - A sound may come only from `/samples/…`, a clean library path, or a shelf key (`project/sources.ts`); any other source is left out with a message, and the runner checks again before it fetches. An embedded sound must be an audio type with an audio extension.

#### Performance budget (measured 2026-12-02)

Taken on an Apple M3 Mac, Brave 158 (Chromium) headless, the production build for sizes and the development build in the test runner for timings, with an OfflineAudioContext (no sound card). **Headless desktop numbers are not phone numbers**: expect a mid-range phone to be several times slower on the main-thread rows, and nothing here says anything about audio glitches, which need a real device and a real audio context. Sizes are exact; timings are medians of 5 to 10 runs, and anything under about 5 ms is below the floor of the test harness (`settled()` alone takes 5 ms).

| Measure | Today | Proposed budget |
| --- | --- | --- |
| First-load JS (entry + modulepreloads, 6 files) | 1204 KB raw, 355 KB gzip | 400 KB gzip |
| First-load CSS | 120 KB raw, 21 KB gzip | 30 KB gzip |
| Code editor (CodeMirror, 562 KB raw, 187 KB gzip, plus its node catalogue 147 KB / 36 KB) | on demand, not in first load | stays out of first load (checked) |
| Built-in samples fetched at open (7 files) | 512 KB (loop.wav is 353 KB of it); 1.1 MB decoded at 44.1 kHz | 600 KB fetched, 2 MB decoded |
| Boot to default project drawn and scripts run (test browser) | 93 ms (offline context, samples served locally) | 300 ms here; phone to be measured |
| Full `runner.sync()` (every script runs again), 4 / 16 / 32 tracks | 5 / 55 / 190 ms | 16 tracks under 100 ms; 32 under 300 ms |
| One script re-run (`run(track, true)`), 4 / 16 / 32 tracks | 1 / 4 / 8 ms | under 15 ms at 32 tracks |
| Adding the tracks up to 16 / 32 (script run, drawn) | 115 / 290 ms in all | under 500 ms at 32 |
| A control move to the graph and re-render, 4 / 16 / 32 tracks | 5 / 5 / 7 ms (floor 5) | under 16 ms at 32 tracks (one frame) |
| One playhead step drawn, 4 / 32 tracks (43 step grids), 16 and 64 steps | below the 5 ms floor; 30 steps in a row take 4.6 to 5.3 ms each at both sizes | under 4 ms; to be rechecked on a phone |
| DOM nodes, whole page: 4 / 16 / 32 tracks | 551 / 1012 / 1581 (about 35 per track; a step grid is 16 buttons) | under 2500 at 32 tracks |
| A script run 50 to 200 times | node count and connections unchanged; a chain that changes and changes back ends with the same nodes, and disconnects at least as often as it connects | guarded by `tests/unit/audio/rerun-test.ts` |

Guards: `node scripts/check-bundle-budget.mjs` after `npm run build` fails when first-load JS or CSS gzip is over budget or when CodeMirror is in the first load; `tests/unit/audio/rerun-test.ts` fails when a script re-run leaves nodes or connections behind.

What the first load holds: the Ember runtime and its shared chunks (about 425 KB raw, 133 KB gzip), the app, cracked-up (about 190 KB raw by itself, with its `inspect` and `util` parts more) and acorn (136 KB raw, 37 KB gzip; the loop guard and the script reader need it on every run, so it cannot wait). Already on demand: the code editor, the synth editor, the waveform editor.

Found and fine: the animation loops (meters, signal scopes, the waveform cursors) already stop when nothing is visible, the context is not running, or everything has been quiet for a second; none runs while stopped for long. A step does not draw anything for a track that is not on screen, because there is no hidden pane: every row is drawn (no virtual list), and a step moves one counter that the step grids read.

Left, most valuable first (none was a cheap, clear fix, so none was changed):

1. Fetch only the sounds a project uses. `loop.wav` is 353 KB, 69% of the built-in sample bytes and 62% of the decoded memory, and every project fetches and decodes it, used or not. Loading a pool sound when a script first asks for it (the pool already knows which scripts use sounds) or shipping it as mp3 (about 10x smaller) would take first open from 512 KB to roughly 160 to 200 KB. A behaviour change, so it needs the owner's say.
2. A full `sync()` is linear and grows to 190 ms at 32 tracks (6 ms a track): it runs on undo, redo, opening a project and a snapshot recall. On a phone this may be 0.5 to 1 s of frozen page. It runs each script one after the other with a wait between; running only the tracks whose script or values changed (a comparison against what ran last) would make undo of one control cheap.
3. Adding a track at 16 to 32 tracks costs about 18 ms a track in all (the script run, the sync that follows, the drawing); the share that is drawing was below what the harness could resolve, so this is not a measured problem, but section 2's note that most rows re-render on every revision still stands and a per-row revision would be the fix if a phone shows it.
4. The first load is 355 KB gzip of JS, most of it the Ember runtime and the shell. `fflate` (7 KB gzip) could load on the first save or open of a file, but its callers are synchronous, so that is a small change in several places for a small gain. Not measured: what splitting the shell from the engine would do for first paint.

Could not be measured here: audio glitches and dropouts (the scheduler under load with a real context), real phone CPUs and memory, the first paint on a real network, touch response while playing, and garbage-collection pauses (heap size is too coarse in the browser to read a leak from; the guard counts nodes and connections instead).

### Phase 3. Accounts and saving

- Sign-in by email link, Google and GitHub.
- Cloud save, My projects, private and unlisted projects. Uploads move from the browser to the account.
- Project versions and read-only share links that play in the sandbox, with "Remix" making a copy (section 6a).
- Build the `/v2` API and look into Kamal as the alternative to Heroku (section 6). Storage is described in section 6b.

### Phase 4. Community

- A listen page: published projects that play without opening the editor.
- Shared track templates, macros and sound packs, each with an author and a licence.
- Profiles, likes, follows, remix lineage, reporting and moderation.
- An embeddable player.
- A Discourse forum on its own host at a subdomain, signed in through Euclip accounts with DiscourseConnect (section 6).
- Internationalisation: move text out of templates and code into translation files with ember-intl.
- Moderation and takedown before the listen page opens.

### Phase 5. Collaboration and premium

- Realtime editing of one project by several people.
- Premium launches once Phase 3 shows what people use.

## 5. Features to design

**Top bar and menu.** Left: logo and the project name, editable in place (it lost its home when the title left the project bar). Right: a menu button. In the built app this is the project menu, in the app-level bar at the top; that bar holds project-level concerns, which is accepted because it is a better use of space. The menu holds project matters (new, open, duplicate, export file, export audio, share) and personal ones (sign in, My projects, My sounds, MIDI, settings, help). On a phone the menu is the only item beside the logo.

**Project toolbar.** A new project-level toolbar, separate from the signal-chain toolbar. It holds undo and redo, project versions (save a version, browse and restore versions) and the share link (which points at one version). Undo and redo are built (Phase 0); versions and the share link follow with accounts (Phase 3). On a phone the toolbar stays reachable and undo and redo are always visible. The data model behind it is in section 6a.

**Mute and solo.** Each track's channel strip has a mute and a solo button (done, Phase 0). They are stored values, so they belong to the snapshot (section 6a), not to the arrangement.

**Record.** A record button beside Stop. It records the main output from the next bar until stopped, using the library's recorder on the main bus. A recording lands in My sounds under "Recordings", can be named, auditioned, downloaded, and used on a sampler like any sound. Later: record a single track or bus (stems).

**Snapshots.** A snapshot is a named copy of the project's *values* (control values, patterns, lanes, grid options, sound choices), never its scripts, which fits the model exactly. The full design, including recall rules and how snapshots feed arrangement, is in section 6a.

The UI is the owner's direction, and it replaced a first drawer (2026-11-23): the project bar's Seq / Signal toggle gains a third option, Song, and the Song view takes the place of the track rows (so the three options govern one space). It has two regions that look different. The song, a darker inset at the top: a timeline (a bar ruler over blocks whose width is their bar count, each showing its snapshot's letter and its bars), a strip of tools for the selected block that is always there at a fixed height, a Loop / Song switch for what Play does and Repeat as a loop mark at the timeline's end. The snapshots below: cards in a wrapping grid, each with a large letter, a small picture of the steps it holds, its name and a state mark, with Add to song, Update (only while changed) and a menu; track snapshots in a second group headed Tracks. A card-sized New snapshot button is the grid's first item, and Quantise is in a small settings menu at the view's top right. Every creating action carries a word (no bare +). On the phone the timeline and tools come first, then the cards as a single-column list.

**Swing.** A dial on the stepGrid UI, per sequence, stored with the grid's options like the Length dial. Time signature is not planned now; keep it as "later".

**MIDI.** A MIDI panel from the menu: input and output ports, clock in and out, and a table of current mappings. Learn from any control's menu ("Learn MIDI" is already a placeholder there); a mapping is stored with the control's options and jumps on first move, as agreed. Note input plays the selected track's source and can write into the synth's step strip. Mappings are part of the project, with a device profile kept per browser. Web MIDI is not available in Safari or on iOS as far as is known (to be verified), so every MIDI feature must degrade to "not available in this browser".

**New Track presets.** One format for a track template (script, starting values, required sounds, name, author, licence). Built-in presets, the user's own saved templates, and later shared ones are the same thing from three sources. A track-scope snapshot supplies a shareable preset's values (section 6a).

**My projects.** Local first (Phase 0), then the same list backed by the account. Each entry shows name, modified date, a small preview of its pattern, and whether it is saved to the cloud.

**Save to backend.** The project document is already one JSON value with a schema version. The server stores it as a versioned blob with assets (uploads, recordings) in object storage, referenced by content hash. Save is explicit plus autosave; every save keeps a revision so history and "restore" are cheap. Conflicts between two devices are resolved by revision number, with the losing copy kept as a duplicate. A project version (section 6a) is a revision that has been kept on purpose.

**Auth.** Three sign-in methods, settled: a passwordless email link, Google and GitHub. Session in an HTTP-only cookie. The app itself must hold no token that a script could read.

## 6. Architecture for the signed-in experience

**The hard rule.** Your own scripts run in the page, as now. Anything authored by someone else runs in the library's sandbox, in an iframe on a separate origin with no cookies and no network access except the audio it is handed. A shared link opens in the sandbox and does not make sound until the listener presses play. "Remix" copies the project into the listener's own space, where it becomes their code.

This rule must be in place before the first share link ships. It also bounds the cost of an XSS: the session cookie is not readable, and the sandbox origin has nothing to steal.

**Server and hosting.** Keep Rails. The owner pays about $17 a month on Heroku with no active users and is open to moving if there is a good alternative. Decided: stay on Heroku. In Phase 3, when the `/v2` API is built, look into Kamal as the alternative: one or two small virtual servers (for example Hetzner or DigitalOcean), with the Rails app and Postgres deployed by Kamal and Discourse on its own server (its official install is Docker on a host with at least 2 GB of memory). That would likely cost about the same as Heroku today and would also cover the forum. Prices are to be checked at the time. Moving means taking on backups, updates and monitoring that Heroku does now. Add a `/v2` API beside the existing endpoints with: accounts, projects (document blob, versions, visibility, parent for remixes), assets (hash, size, type, owner, licence), templates and macros (same shape as projects, smaller), and later follows, likes and reports. Audio is served from object storage with correct cross-origin headers for the app and the sandbox origins.

**Audio delivery and read limits.** The sample packs are all cleared (original synthesised sound-alikes), so rights are not the issue; cost is. The free tier needs read limits so that bucket egress does not run up costs. Design:

- Audio is served through short-lived signed URLs issued by the Rails API.
- Per-IP and per-account rate limits on issuing them.
- A daily byte budget for anonymous use.
- Long cache lifetimes on the audio, and a CDN in front of the bucket.
- The bucket is not publicly listable.

**Keeping crawlers and bots out.** As far as possible, crawlers and bots are kept out of the file storage and the sound-browser contents:

- `robots.txt` disallows the library API and the audio paths.
- Those responses carry `X-Robots-Tag: noindex`.
- No public bucket listing, signed URLs and rate limiting, as above.
- The library list is fetched by the app only after it loads, and is not in the HTML.

This deters well-behaved and casual crawlers. It does not stop a determined scraper; the rate limits and byte budget are what bound the cost of one.

**Sharing units.** Four things can be published, each with an author, a licence and a version of cracked-up it was written against: a project, a track template, a macro, a sound pack. A registry of these is what turns users into contributors.

**Collaboration.** The document splits cleanly into script text and values. Use a CRDT for both (script text as shared text, values as a shared map), with presence showing who is on which track. Every participant runs every script in the sandbox, since none of the code is solely theirs. This is why the earlier decision stands: the sandbox is for collaboration and sharing, direct execution is for solo work.

**Licensing (decided).** The app will be open source. Money is charged only for services that need operations: cloud storage and hosting.

- **Euclip app: AGPL-3.0.** Anyone hosting a modified version must publish their changes, which protects a project funded by services.
- **cracked-up: stays MIT.**
- **Shared projects and templates** carry a content licence, CC BY or CC0, chosen per shared item at the point of sharing.

The LICENSE file and a README note are done (Phase 0).

**Contributors.** cracked-up is on GitHub and should be the public face for code contributors: published package, contribution guide, issue templates, the docs site, and a documented way to add a node type or a macro.

**Forum.** Discourse (decided), signed in through Euclip accounts with DiscourseConnect, with Euclip's Rails app as the sign-on provider (Phase 4). It is not supported on Heroku, because it needs its own Docker host, so it runs on its own host at a subdomain. Where that host lives is part of the hosting decision above.

**Internationalisation.** In Phase 4, text moves out of templates and code into translation files using ember-intl. From now on, new strings should be written so that they are easy to extract: no sentence building by concatenation.

## 6b. Storage and infrastructure

**Today.** Everything is in the browser. Project documents are JSON objects in IndexedDB, and sounds are blobs in IndexedDB. v2 uses no server storage; the server only serves the read-only sound library.

**Recommendation: no new database.** No DynamoDB or other document store. Use the Postgres the Rails app already has, with the project document in a JSONB column. The reasons:

- A document is small: scripts plus values, tens of kilobytes. Snapshots and the arrangement are inside it, so they need no tables of their own.
- One database keeps accounts, ownership, sharing and documents in one transaction.
- A second data store adds cost and operations for no gain at this size.

**Tables (sketch).**

- `users`.
- `projects`: id, owner, name, visibility, parent_id for remixes, current document (jsonb), updated_at.
- `project_versions`: id, project_id, created_at, label, kind (`autosave`, `named` or `shared`), content_hash, document (jsonb) or a pointer to it.
- `assets`: hash, size, type, owner, licence. The bytes are in object storage, never in Postgres.

**Versions are the only thing that grows.** The rules:

- A version is immutable and identified by a content hash. Identical saves make no new row.
- Keep every named and shared version.
- Thin autosaves, for example keep the last 20, then one a day.
- Gzip the body.
- If version bodies ever outgrow the database plan, move bodies to object storage keyed by hash and keep only the metadata row. Design the column so that is possible: `document` is nullable, beside a `body_url`.
- Check the row and size limits of the Heroku Postgres plan before choosing it. This has not been verified.

**Audio is the real cost, not documents.** User uploads and recordings go to object storage with per-account quotas, signed URLs, and the read limits already described.

**Realtime collaboration (Phase 5)** is the one thing that may need more than Postgres: a websocket service and a CRDT update log. Decide then; nothing in this design blocks it.

**Browser side.** Recordings are large: a minute of 16-bit stereo WAV is about 10 MB. Store recordings as blobs on the "My sounds" shelf, show the storage used, ask the browser for persistent storage, and offer export.

## 6a. Snapshots, arrangement and versions: data model

Four different things, kept separate:

- **Undo** is this session's edit history. It is not stored.
- **Versions** are full immutable copies of the whole project document: scripts, values, snapshots and arrangement. A version is made on save or explicitly. A share link points at one version.
- **Snapshots** are named copies of values only, never scripts.
- **Arrangement** is snapshots placed in time.

### Snapshot

```json
{
  "id": "snap_3",
  "name": "Breakdown",
  "scope": "project",
  "createdAt": "2026-11-22T10:15:00Z",
  "values": {
    "trk_1": {
      "controls": { "cutoff": 820, "gain": 0.7 },
      "patterns": { "kick": [1, 0, 0, 1, 0, 0, 1, 0] },
      "lanes": { "pitch": [0, 0, 7, 0, 5, 0, 3, 0] },
      "grid": { "length": 8, "step": "1/8", "swing": 0.2 },
      "sound": "pack1/kick_03",
      "mute": false,
      "solo": false
    }
  }
}
```

`scope` is `'project'` or a track id. `values` has the same shape as the project's stored values, keyed by track id and then control key: control values, step patterns, lane (per-step) values, grid options (length, step, swing), sound choice, and each track's mute and solo. Tempo is not in a snapshot by default; it belongs to the project.

Recall rules:

- A key the snapshot lacks (a control added since) keeps its present value.
- A key whose control no longer exists is ignored and kept, so it returns if the script does.
- A track added since is untouched.
- A sound choice is preloaded before recall, so recall never waits.
- Recall while playing is quantised to the next bar by default.

A track-scope snapshot is also the basis of a shareable track preset's values.

### Arrangement

One per project to start. Built in Phase 1. A section is `{ id, snapshotId, bars }`; what is muted or soloed in a section comes from its snapshot.

```json
{
  "loop": true,
  "sections": [
    { "id": "sec_1", "snapshotId": "snap_1", "bars": 8 },
    { "id": "sec_2", "snapshotId": "snap_3", "bars": 4 },
    { "id": "sec_3", "snapshotId": "snap_1", "bars": 8 }
  ]
}
```

- Sections refer to snapshots by id. Several sections may reuse one snapshot.
- Deleting a snapshot that sections use asks first.
- Playback walks the sections, recalling each at its bar boundary. Loop mode (no arrangement playing) is today's behaviour.
- Editing values while a section plays edits the live values, not the snapshot, until "update snapshot" is pressed.

### Scripts and sections

Recommended, owner to confirm.

Scripts stay out of snapshots and sections. The reasons:

- Changing a script rebuilds that track's graph, which cuts reverb and delay tails and risks a timing gap exactly on the bar line.
- Values are keyed to controls, so each script copy would need its own values.
- A bug fixed in one copy stays in the others.
- Edits made through the signal-chain UI would have to ask "which copy?".

Per-section logic is given three ways instead:

1. **The script can read the current section.** A read-only `section` object, `{ name, index, bars, bar }`, is available in scripts and on sequence events (`ev.section`), plus `onSection(fn)`, called at each section boundary. With no arrangement playing, `section` is null.
2. **Script variables.** A control bound to no audio parameter, declared by the script (working name `variable(name, opts)`, with the same options as other controls) and read with `value(name)`. Because it is a stored value, snapshots capture it, so "fill on in the chorus" works by snapshot, and also by hand with no arrangement.
3. **Alternate tracks.** Mute is a snapshot value, so two tracks with different scripts can be swapped per section with no rebuild. The cost is CPU for the silent track.

The alternative is to put scripts inside snapshots and sections. That gives full per-section code, at the cost of every problem listed above, and it duplicates what a Version already is: a whole-project state including scripts.

MIDI mappings are not in snapshots. Port settings are per browser, and control mappings are per project, keyed by control.

### Not in the first version

- Automation curves between sections.
- Per-section tempo.
- Several arrangements per project.
- Scripts per section (see "Scripts and sections" above): structure is one thing per project version.

## 7. False doors

Use them where the feature needs an account, and say so plainly. A false door that pretends to fail costs trust.

| Action | What happens at launch | Prompt |
|---|---|---|
| **Save** | Saves locally, for real. | "Saved on this device. Want it on all your devices? Get notified when accounts open." |
| **New project** | Works locally, for real. | None, until a local limit is reached, if one is set. |
| **Upload sounds** | Works locally, for real, with the size limit. | "Kept in this browser. Cloud sound storage is coming." |
| **Export** | WAV of the loop works. | Stems and long renders: "coming, tell me when". |
| **Share** | Not available. | "Sharing by link is coming. Leave your email to be first." |
| **My projects on other devices** | Not available. | The same. |

Count each prompt shown and each sign-up. Those numbers decide the order of Phase 3 and what premium contains.

## 8. Premium

Do not design it in detail yet. Principles: the instrument is free and complete; publishing and listening are free; money is charged only for services that need operations (cloud storage, hosting). Candidates: more cloud storage for sounds and recordings, private projects beyond a small number, version history beyond a few days, stems and long renders, larger collaboration rooms, a custom domain or embed without branding.

## 9. What else

Not in the list given, and needed:

- **Arrangement** (Phase 1): see section 6a. Without it projects stay eight-bar loops and the listen page will be thin.
- **A mixer view**: all channel strips and meters side by side.
- **Time signature**, later. Swing is covered in section 5.
- **Sync**: MIDI clock both ways first; Ableton Link is not available to browsers.
- **Offline use**: install as a web app, with the built-in sounds cached.
- **Keyboard shortcuts and a command palette.**
- **A performance view**: full-screen, large controls, snapshots on pads.
- **Moderation and takedown** before the listen page opens (Phase 4).
- **A pattern mini-language** for step values, if the aim is to be taken seriously by live coders. cracked-up already parses pattern strings; exposing more of that in the grid is cheap.
- **An assistant that writes scripts from a description**, as a later premium candidate. The script API is small and documented, which suits it.

## 10. Decisions still needed from the owner

- **Scripts in snapshots.** The recommendation is no (section 6a, "Scripts and sections"). Confirm.
- **Names** for `section`, `onSection`, `variable` and `value` (working names, section 6a).
- **MIDI clock.** Whether it is in Phase 1 or later.

Hosting stays on Heroku, with Kamal to be looked into in Phase 3 (section 6).

## 11. Stashed TODOs

Set aside on 2026-12-02 to get back to the go-live list. None blocks launch unless marked. Each needs the owner's yes before it is built.

Before the script API freeze (Phase 1):

- [ ] Remove the deprecated cracked-up aliases `bus.chain()` and `to(null)` (now `bus.send()` and `bus.detach()`).
- [ ] A custom `select('scale', { values: [...] })` control, so scale and chord controls show names, not numbers.
- [ ] A sampler gets its stored sound only if the script declares `waveform()`. Decide whether that is right.
- [ ] The `snapshot` / `onSnapshot` script API (on hold by the owner).

Before deploy (Phase 2):

- [ ] Bump the pinned cracked-up commit (`CRACKED_UP_REF`) in the Dockerfile and `.github/workflows/ci.yml`. Needs cracked-up pushed first. **Blocks the Docker build and CI from matching local.**

Sampler (cracked-up):

- [ ] Loop points apply live to sounding voices (today they are read at trigger).
- [ ] A short declick fade on stolen and choked voices (needs a gain node per voice; changes rendered audio).
- [ ] The waveform editor's voices readout may not update for a hit triggered while the transport is stopped.

Sends and buses:

- [ ] Rework sends to leave after the channel strip, so mute and solo silence them; then add reverb and delay send knobs to the default drum tracks.
- [ ] A delay-time control in the default project script.
- [ ] Drum bus preset: the reverb does not follow the bus level.

Small UI:

- [ ] Phone: the Done button's height on the MIDI map bar.
- [ ] Synced controls: lane button hidden or disabled (hidden today).
- [ ] Algorithmic pattern preset: the snapshot edge case (a recall does not re-run the sliders' rewrite of the grid).

Tests:

- [ ] Two one-off failures never reproduced: app-shell "a speed's menu has a sequence sync item"; cracked-up `test/core/display.test.ts` timing.
- [ ] Tests that call `engine.render()` directly still read farbled buffers in Brave; only the `render()` helper copies once.
