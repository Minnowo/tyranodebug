
# tyranodebug

**tyranodebug** is a Firefox/Chrome browser extension for debugging TyranoScript games running in the browser.
TyranoScript games expose a global `window.TYRANO` object at runtime - the extension reads game state from it via a content script and an injected page-context script.

## Commands

```bash
npm run build:chrome       # Build for Chrome -> dist/chrome/
npm run build:firefox      # Build for Firefox -> dist/firefox/ + web-ext-artifacts/*.zip
npm run dev:chrome         # Watch mode for Chrome
npm run dev:firefox        # Watch mode for Firefox
npm run lint               # ESLint
npm run lint:fix           # ESLint with auto-fix
npm run format             # Prettier
npm run type-check         # tsc --noEmit (no emit, type errors only)
```

