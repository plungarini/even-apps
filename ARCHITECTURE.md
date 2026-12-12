# Even Apps – Architecture Guide

> **Read-only reference.** This is the rule for how every app in `apps/` is organised. Agents and humans
> follow it; nobody edits it without Pietro's explicit instruction. Reference implementation: `apps/quiet-minutes`.
> Repo mechanics (submodules, git flow, manifest, SDK) live in `CLAUDE.md`. This file is only about **code layout**.

## 1. The goal

Open an app's folder and understand it by walking the tree, without opening files. Every file has **one
scope**, every folder is a **module** with a clear job, and nothing is a monolith.

- A file answers one question ("how does Breathe draw a frame?"), not five.
- Anything you would describe with "and" is two files.
- A new person (or agent) finds where a change goes from the folder names alone.

## 2. Size limits

| Thing | Target | Hard cap |
| --- | --- | --- |
| File | up to 150 lines | 250 lines. Past it, split by concern before adding more. |
| Function | up to 30 lines | 60 lines |
| React component | up to 100 lines | 150 lines |
| CSS file | up to 150 lines | 250 lines, one file per component or concern |
| Test file | up to 200 lines | 300 lines, one file per module or behaviour |

Data tables (colour tokens, copy, lookup tables) may exceed the cap if they hold no logic.

## 3. Layers and the dependency rule

Code is split into layers by **what it is allowed to touch**. A layer may import only from the layers
listed after "may import". Never the other way round.

| Layer | Folder | What it is | May import |
| --- | --- | --- | --- |
| Shared rules | `server/shared/` (or `shared/`) | Types, constants and pure helpers used by both the phone app and the Worker | nothing |
| Core | `src/core/` | The domain: state machine, data model, rules. **Pure TypeScript**: no DOM, no SDK, no `fetch`, no timers | shared |
| Features | `src/<feature>/` (e.g. `src/games/`) | Pluggable units that the core offers to the user. Pure, like core | shared, core types |
| Net | `src/net/` | `fetch`, WebSockets, queues | shared |
| Glasses | `src/glasses/` | Everything that talks to the G2 through the SDK, plus the text/layout of each glasses page | shared, core, features |
| Phone | `src/phone/` | The WebView UI (React or plain DOM) | shared, core, features, glasses (read-only views) |
| App | `src/app/` | The composition root: builds the objects above and wires them together | everything |
| Entry | `src/main.ts(x)` | Starts the app. No logic | app, phone |

Why: the core and the features can be unit tested with no browser, no bridge and no fake SDK. If a
test needs `vi.stubGlobal('window')` to test logic, the logic is in the wrong layer.

## 4. Folder template

```
<app>/
├── app.json  index.html  package.json  vite.config.ts  tsconfig.json
├── server/                          Backend (only if the app has one), same rules inside (see §9)
├── src/
│   ├── main.tsx                     Entry only
│   ├── app/                         Composition root
│   │   ├── start.ts                 Builds and wires everything, returns the running app
│   │   ├── bridge.ts                Finds the Even bridge, falls back to browser storage
│   │   ├── dev-params.ts            ?clock= ?game= and other dev-only switches
│   │   └── index.ts
│   ├── core/                        Domain, pure
│   │   ├── <module>/                One folder per concept (controller, data, rotation …)
│   │   │   ├── types.ts             Types and constants of this module
│   │   │   ├── <concern>.ts         One file per concern
│   │   │   └── index.ts             Barrel: the module's public surface
│   ├── <feature>/                   e.g. games/. One sub-folder per unit (see §5)
│   ├── glasses/
│   │   ├── screens/                 One file per glasses page: turns state into text
│   │   ├── render/                  Turns text into SDK containers and sends them
│   │   ├── input/                   Raw SDK events into app gestures
│   │   ├── connect.ts               Binds bridge, controller, renderer
│   │   └── index.ts
│   ├── phone/
│   │   ├── App.tsx                  Shell only: tabs and layout
│   │   ├── screens/<screen>/        One folder per tab or screen: the screen + its parts + its CSS
│   │   ├── components/              Reusable pieces used by two or more screens
│   │   └── styles/                  Tokens and base styles. Component CSS lives next to its component
│   └── net/
├── tests/                           Mirrors src/ (see §8)
└── public/                          icon.svg, widget/, screenshots/
```

Folders that do not apply to an app are simply absent. A tiny app (one screen, no backend) may collapse
`app/` into `main.ts`, but still follows the same naming and the size limits.

## 5. Features: one folder per unit

When an app offers interchangeable units (games, exercises, widgets, cards, providers), each unit gets
**its own folder** with the same file set. Adding a unit means adding a folder and one line in the registry.

```
games/
├── types.ts                  The Game contract every unit implements
├── index.ts                  Registry: the list of units + lookup. The only file edited when adding one
└── breathe/
    ├── config.ts             Static facts: id, name, tagline, copy, gestures, flags. No logic
    ├── engine.ts             State and rules: time and input go in, state comes out. Pure
    ├── hud.ts                Glasses text for this unit: state in, lines out. Pure
    ├── ui.tsx                (only if it needs its own phone UI, rare)
    └── index.ts              Assembles config + engine + hud into the unit and exports it
```

Rules:

- `config.ts` has **no logic**. Copy, numbers and flags that someone may want to tweak live here.
- `engine.ts` and `hud.ts` are separate so the rules can be tested without caring how they are drawn,
  and the drawing can be changed without touching the rules.
- A unit never imports another unit. Shared helpers go to `<feature>/shared/`.
- Units never import the controller, the glasses layer or the phone layer.

## 6. Modules and barrels

- A folder with more than two files is a module and has an `index.ts`.
- `index.ts` only re-exports. No logic, no side effects.
- **Outside a module, import only from its barrel** (`from '../core/controller'`), never from a file
  inside it. This is what makes a module movable and its inside free to change.
- Inside a module, import files directly. Avoid cycles: if two files need each other, extract what they
  share into `types.ts` or a third file.
- A class that grows past the caps is split by **concern**, not by line count: keep the class as a thin
  coordinator and move each concern (input routing, clock, lifecycle transitions) to its own file as
  functions that take the class (or a narrow interface of it) as an argument.

## 7. Naming

| Thing | Convention | Example |
| --- | --- | --- |
| Folders and files | kebab-case | `far-gaze/`, `dev-params.ts` |
| React components | PascalCase file named after the component | `ResultCard.tsx` |
| One concern per file, named for the concern | noun or verb phrase | `rotation.ts`, `finish-minute.ts` |
| Types file | `types.ts` | |
| Barrel | `index.ts` | |
| Never | `utils.ts`, `helpers.ts`, `misc.ts`, `common.ts` | Name the concern instead (`dates.ts`, `streak.ts`) |

## 8. Tests

- `tests/` mirrors `src/`: `src/core/controller/input.ts` is tested by `tests/core/controller/input.test.ts`.
- One test file per module or behaviour, split by `describe`. Shared fixtures go in `tests/support/`.
- Pure layers (core, features, shared) are tested directly. Glasses code is tested with a fake bridge.
- A bug fix starts with a test that fails.

## 9. Backend (Cloudflare Worker) layout

Same principles, different layers:

```
server/
├── index.ts                  Builds the app and mounts routes. No handler bodies
├── routes/                   One file per route group (time.ts, minutes.ts, widget.ts, notifications.ts)
├── objects/                  One file per Durable Object class, plus its SQL in its own file
├── lib/                      Rate limiting, hashing, validation, one concern per file
├── shared/                   Types and rules shared with the app. Imported by the app too
└── types.ts                  Env bindings
```

Secrets only in Cloudflare, never in the repo. Code that the Worker imports lives under `server/`, so the
Workers Builds watch path (`server/*`) sees the change.

## 10. CSS

- Tokens (colours, spacing, radii) in one file: `styles/tokens.css`. Base elements in `styles/base.css`.
- A component's styles sit next to it: `ResultCard.tsx` and `result-card.css`.
- Class names carry the app prefix (`qm-`) and the component (`qm-result__title`).
- No inline style objects except for values computed at runtime.

## 11. Before you add or change code

1. Which layer does this belong to? If it needs the DOM or the SDK it is not core.
2. Which existing module owns this concern? Extend it. Only create a module for a new concern.
3. Will the file stay under the cap? If not, split first, then add.
4. Does the new code import only from allowed layers and through barrels?
5. Is there a test next to its counterpart in `tests/`?
6. Run the app's `typecheck`, `test`, `build` and `pack` before calling it done (see section 12).

## 12. Performance and bundle size

The app runs in a phone WebView and talks to the glasses over BLE, so size and speed are part of done.

- Before calling work done, run in order: `tsc` (the app's `typecheck`), `test`, `build`, and `pack`. Then look at
  the output: the sizes Vite prints, and the `.ehpk` that `pack` produces. Compare against the previous build.
- A bundle that grew without a reason is a bug. Find the import that caused it (a whole library for one function,
  an icon set, a duplicated dependency) and fix it, or say why the growth is worth it.
- Prefer small dependencies and tree-shakable imports. Lazy-load screens and code that is not needed at startup.
- Keep BLE traffic small: send only changed regions, one image at a time, no needless rebuilds of the page.
- No work in render or tick loops that could be done once. Keep timers and listeners cleaned up.
- Measure rather than guess: report the before and after size when a change is meant to improve it.

## 13. What is not committed

These are working material, not source. They stay out of git (add them to the app's `.gitignore`):

- `.claude/` and other agent or editor local config.
- `.docs/`: the one gitignored home for plans, research, docs, reports, spike results and every other written
  artifact. Do not scatter them elsewhere in the repo; put them in `.docs/`.
- One-time scripts and scratch files used to test or explore functionality (keep them in `.docs/` or a temp
  folder, never in `src/`, `server/` or `tests/`). A check worth repeating becomes a real test in `tests/`.
- Generated output: `dist/`, `*.ehpk`, `.wrangler/`, logs, `.env` and `.dev.vars`.

## 14. Refactoring rules

- Move and split **without changing behaviour**. Tests stay green at every step; commit moves separately
  from behaviour changes.
- Never leave a re-export shim from an old path "for now". Update the imports.
- Do not combine a refactor with a feature or a fix.
