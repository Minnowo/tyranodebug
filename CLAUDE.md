# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

**tyranodebug** is a Firefox/Chrome browser extension for debugging TyranoScript games running in the browser. TyranoScript games expose a global `window.TYRANO` object at runtime — the extension reads game state from it via a content script and an injected page-context script.

## Commands

```bash
npm run build:chrome       # Build for Chrome → dist/chrome/
npm run build:firefox      # Build for Firefox → dist/firefox/ + web-ext-artifacts/*.zip
npm run dev:chrome         # Watch mode for Chrome
npm run dev:firefox        # Watch mode for Firefox
npm run lint               # ESLint
npm run lint:fix           # ESLint with auto-fix
npm run format             # Prettier
npm run type-check         # tsc --noEmit (no emit, type errors only)
```

## Architecture

```
src/
  _manifest/
    base.json        # Shared MV3 manifest (Chrome-compatible)
    chrome.json      # Chrome-specific overrides (currently empty)
    firefox.json     # Firefox-specific overrides (gecko ID, min version)
  types/
    tyrano.d.ts      # TyranoScript global runtime types (TYRANO, TyranoStat, etc.)
  background/        # Service worker (Chrome) / scripts (Firefox) — routes messages
  content/           # Injected into all pages — reads state, injects debug script
  injected/          # debug.ts — runs in PAGE context (not extension sandbox)
  devtools/          # devtools.ts — creates the DevTools panel
  panel/             # DevTools panel UI (HTML + TS)
```

`webpack.config.js` accepts `--env browser=chrome|firefox` and merges `base.json` with the browser-specific override into `dist/<browser>/manifest.json` at build time.

`web-ext build` (Mozilla's official tool) is run automatically as part of `build:firefox` to produce the distributable ZIP in `web-ext-artifacts/`.

## Message flow

```
Panel  ──port──▶  Background  ──tabs.sendMessage──▶  Content  ──postMessage──▶  Injected (page)
Panel  ◀──port──  Background  ◀──runtime.sendMessage─  Content  ◀──postMessage──  Injected (page)
```

- Panel connects to background via a named port (`devtools:<tabId>`)
- Debug commands (STEP, PAUSE, RESUME, DROP_FRAME) travel the full chain
- State is pushed from content → background → panel every 1 second, plus immediately on STEP_PAUSED

## TyranoScript internals

- `window.TYRANO.kag.stat.f` — user game variables (`f.*`)
- `window.TYRANO.kag.variable.sf` / `.tf` — persistent / temporary variables
- `window.TYRANO.kag.stat.current_scenario`, `current_line` — current position
- `window.TYRANO.kag.stat.stack.call` — call stack frames `{index, storage, caller}`; pushed by `[call]`, popped by `[return]`; `index` is the `current_order_index` to return to
- `window.TYRANO.kag.variable.tf['system'].backlog` — array of HTML strings (text log)
- `window.TYRANO.kag.ftag.nextOrder()` — advances to the next tag; ALL tag handlers call this when done
- `window.TYRANO.kag.ftag.array_tag` — parsed tags for the current scenario; next tag is at `current_order_index + 1`
- `window.TYRANO.kag.ftag.nextOrderWithIndex(index, scenarioFile)` — jump to a specific tag index (optionally in another file)
- `window.TYRANO.kag.doJumpScenario(scenario, label)` — jump to a scene
- `window.TYRANO.kag.embScript(expr)` — evaluate a TyranoScript expression
- `tyrano.plugin.kag.ftag` is the **prototype**; `TYRANO.kag.ftag` is the **instance** created in `init_game`. The prototype has `kag: null` — the instance gets `kag` set after creation.

## Firefox Xray wrapper rules

Firefox content scripts run in an Xray sandbox that hides page JS globals. Key rules:

1. **Read page globals via `wrappedJSObject`**: `const pageWin = window.wrappedJSObject ?? window`
2. **Never call content-script Array methods on page-context arrays** — `.map()`, `.slice()`, `.filter()`, spread (`...`) all throw `Permission denied to access object`. Use `for` loops with explicit index or `for...in` loops instead.
3. **Primitive copies are safe**: `String(val)`, `Number(val)`, and reading scalar properties all work fine.
4. **Function wrapping requires an injected script**: You cannot replace functions on `wrappedJSObject` reliably — inject a `<script src=browser.runtime.getURL(...)>` element instead (the script runs in page context with full access).

## Injected script (`src/injected/debug.ts`)

Runs in page context. Wraps `TYRANO.kag.ftag.nextOrder` to implement step-through execution.

**Important implementation notes:**
- Install only after `kag.ftag.kag` is non-null (guard: `if (!kag.ftag.kag) return false`) — the ftag prototype has `kag: null`; the instance gets `kag` set by `init_game`, but the interval could fire before that.
- Use `original.call(this)` — **not** `original.bind(kag.ftag)()` — to forward the live `this` (the ftag instance) to the original function. Using `bind` at install time captures a stale reference.
- Step mode: `stepMode = true` halts on every `nextOrder` call; `stepAllowed = true` lets exactly one call through before halting again.
- Communicates via `window.postMessage` with markers `__tyranodebug` (out) and `__tyranodebug_cmd` (in).
- Exposes `window.__tyranodebug_stepping` (boolean) so the content script can include step state in polled snapshots.

## Notes

- Icon files (`src/icons/icon16.png`, `icon48.png`, `icon128.png`) are referenced in the manifest but not yet created — add them before publishing.
- Firefox MV3 background must use `scripts: [...]` not `service_worker` (requires Firefox 128+); this is handled by `firefox.json` override.
- The content script polls every 1 second; live updates are forwarded background → panel via `runtime.sendMessage`.
