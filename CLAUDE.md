# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

**tyranodebug** is a Firefox/Chrome browser extension for debugging TyranoScript games running in the browser. TyranoScript games expose a global `window.TYRANO` object at runtime — the extension reads game state from it via a content script.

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
  background/        # Service worker — relays content → popup messages
  content/           # Injected into all pages — polls TYRANO.kag.stat and pushes updates
  popup/             # Extension popup UI — requests state and renders it
```

`webpack.config.js` accepts `--env browser=chrome|firefox` and merges `base.json` with the browser-specific override into `dist/<browser>/manifest.json` at build time.

`web-ext build` (Mozilla's official tool) is run automatically as part of `build:firefox` to produce the distributable ZIP in `web-ext-artifacts/`.

## TyranoScript API

TyranoScript games expose:
- `window.TYRANO.kag.stat.f` — user game variables (`f.*`)
- `window.TYRANO.kag.stat.sf` — persistent save-file variables (`sf.*`)
- `window.TYRANO.kag.stat.tf` — temporary variables (`tf.*`)
- `window.TYRANO.kag.stat.current_scenario` / `current_label` — current position in the script
- `window.TYRANO.kag.doJumpScenario(scenario, label)` — jump to a scene
- `window.TYRANO.kag.embScript(expr)` — evaluate a TyranoScript expression

## Notes

- Icon files (`src/icons/icon16.png`, `icon48.png`, `icon128.png`) are referenced in the manifest but not yet created — add them before publishing.
- The content script polls every 1 second; live updates are forwarded background → popup via `runtime.sendMessage`.
