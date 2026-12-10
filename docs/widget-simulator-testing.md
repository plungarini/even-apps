# Testing a Dashboard widget in the simulator

The Even Hub simulator has no widget mode, and a hand-drawn HTML mock-up lies about fonts, text widths and clipping.
The reliable check is to feed the widget's own JSON to the **real simulator as real SDK containers** and look at the
glasses frame it draws. `scripts/widget-sim.mjs` does exactly that.

## Run it

From the app folder (needs `npm install` done, so `esbuild` and the simulator binary are in `node_modules`):

```bash
node ../../scripts/widget-sim.mjs                                  # renders defaultData and widget/fixture.json
node ../../scripts/widget-sim.mjs .docs/sim-widget/responses.json  # renders your own responses
node ../../scripts/widget-sim.mjs responses.json --only 0,2 --out .docs/reports/widget
```

It writes one PNG per response and view (`card`, `expanded`) to `.docs/reports/widget/` (gitignored), then you open the
PNGs and judge them. It reads `public/widget/layout.json` and `manifest.json` fresh each run: edit, rerun, look.

`responses.json` is an array of `{ "name": "...", "response": { ... } }`, each `response` shaped like
`defaultData.response`. For a backend-driven widget, write a small throwaway script in the app's `.docs/` that calls
the backend's own response builder for the states you care about (new user, long streak, error, extreme values) and
dumps that array. Bundle it with `node_modules/.bin/esbuild script.ts --bundle --platform=node --format=esm
--outfile=script.mjs` (no `tsx` needed) and run it with `node`.

## What it does

1. Binds each container to its response field through `manifest.bindings` and `responseMap`, as the phone does.
2. Serves a tiny page (local port, random) whose script builds `TextContainerProperty` / `ImageContainerProperty`
   from the layout JSON, calls `createStartUpPageContainer`, then `updateImageRawData` for every image.
3. Launches `evenhub-simulator <url> --automation-port <n>` once per scenario and view, waits for the page's
   `[sw] ready` console line, and saves `GET /api/screenshot/glasses`.
4. Prints any simulator error or non-success image result. Anything but `ok` is a real problem.

Nothing from this lands in the app's `src/`, `tests/` or git. The script lives at the repo root only because it is
generic; app-specific response generators stay in each app's `.docs/`.

## Keep the simulator off the screen (Windows)

The simulator has no headless option and each launch opens windows that take the focus. `widget-sim.mjs`
therefore reruns itself on a separate, never shown Windows desktop through `scripts/hidden-desktop.ps1`;
screenshots through the automation API work there. Pass `--visible` to see the windows.

Any other simulator run (HUD checks, ad hoc scripts) must go the same way. Never launch the simulator
directly on the user's desktop:

```powershell
$env:HIDDEN_CMD = 'node my-sim-script.mjs'; powershell -NoProfile -ExecutionPolicy Bypass -File ..\..\scripts\hidden-desktop.ps1
```

## Gotchas learned the hard way

- **Brightness is `textColor` 0 to 4** (4 default). Use it for hierarchy: dim labels and rules (2), full values. The
  documented widget fields do not list it, but the simulator and `evenhub pack` accept it, and `borderWidth` /
  `paddingLength` too.
- **Line height is 27 px** on the device (the docs say 28). The font is proportional. Measure strings with
  `@evenrealities/pretext` in unit tests rather than guessing.
- **A text container that overflows shows a small scrollbar tick** at its right edge. Keep one-line content on
  one line, and size the container to it (a wrapped rule or an over-long string triggers it).
- **Box-drawing rules**: `─` advances 20 px. 16 of them are 320 px. A rule must fit its container on one line.
- **Initial layout / `defaultData` text is capped at 32 UTF-8 bytes per container**, refreshed text at 512. `─` is
  3 bytes, so a default rule can be at most 10 of them. Keep a short default and let live data replace it.
- **Same container IDs and names in Card and Expanded** so expanding reflows instead of rebuilding. Names may repeat
  across views; one name is bound to one response field, so views cannot have different text for one name.
  Text that must differ per view (a divider rule sized to the view's width) needs its own name per view with the
  same ID (`rule1` / `rule1Wide`), bound to two response fields.
- **`evenhub pack` validates geometry** (every container inside its view: card 352 x 288, expanded 576 x 288). Assert
  the same bounds in a unit test, since the simulator will happily draw outside the view.
- **An empty image container renders as a grey square** on the device. Always fill image containers.
- **Images**: at most 100 x 100 px each, 4 per view; transparency is unlit. The simulator accepts base64 BMP and PNG.
- Do not start a background web server from the shell to serve the page: the script serves its own and exits with it.

## Checklist before calling a widget done

Render both views for: a normal state, the longest text each field can have, the empty/new-user state, any "now"
or error state, and `defaultData` (what shows before the first fetch). Then run `typecheck`, tests, `build` and
`pack` (see ARCHITECTURE.md, Performance).
