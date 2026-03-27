import browser from 'webextension-polyfill';
import type {
    CallFrame,
    CurrentTag,
    ExecutionState,
    GameObjectNode,
    ObjectDetails,
    TyranoCharaDef,
    TyranoState,
} from '../types/tyrano';

// Firefox wraps the page window in an Xray sandbox that hides JS globals.
// wrappedJSObject bypasses this and exposes the real page window.
// Chrome doesn't have wrappedJSObject so we fall back to window directly.
const pageWin = window.wrappedJSObject ?? window;

// ── Inject debug script into page context ─────────────────────────────────────

(function injectDebugScript() {
    if (document.getElementById('tyranodebug-injected')) return;
    const s = document.createElement('script');
    s.id = 'tyranodebug-injected';
    s.src = browser.runtime.getURL('injected.js');
    (document.head || document.documentElement).appendChild(s);
    s.remove(); // cleanup DOM after injection
})();

// ── Helpers ───────────────────────────────────────────────────────────────────

function extractFilename(url: string): string {
    if (!url || url.startsWith('data:') || url.startsWith('blob:')) return '(inline)';
    return url.split('/').pop()?.split('?')[0]?.split('#')[0] ?? url;
}

function isElVisible(el: HTMLElement): boolean {
    return (
        el.getAttribute('l_visible') !== 'false' &&
        el.style.display !== 'none' &&
        el.style.visibility !== 'hidden'
    );
}

// ── Scene tree ────────────────────────────────────────────────────────────────

function buildSceneTree(charas: Record<string, TyranoCharaDef>): GameObjectNode[] {
    const tyranoBase = document.getElementById('tyrano_base');
    if (!tyranoBase) return [];

    const nodes: GameObjectNode[] = [];
    const layerEls = Array.from(tyranoBase.querySelectorAll<HTMLElement>('.layer_fore'));

    for (const el of layerEls) {
        const classes = Array.from(el.classList);
        const nameClass = classes.find((c) => c.endsWith('_fore') && c !== 'layer_fore');
        if (!nameClass) continue;
        const layerName = nameClass.slice(0, -5);

        if (layerName === 'layer_event_click') continue;

        const layerVisible = isElVisible(el);
        const zIndex = el.style.zIndex ? parseInt(el.style.zIndex, 10) : undefined;
        const children: GameObjectNode[] = [];

        // Background image (CSS background-image, set by [bg] tag)
        const bgImg = el.style.backgroundImage;
        if (bgImg && bgImg !== 'none') {
            const src = bgImg.replace(/^url\(["']?(.*?)["']?\)$/, '$1');
            children.push({
                type: 'background',
                name: extractFilename(src),
                visible: true,
                src,
                layerName,
            });
        }

        // Characters (.tyrano_chara.{name})
        const charEls = Array.from(el.querySelectorAll<HTMLElement>('.tyrano_chara'));
        for (const charEl of charEls) {
            const charClasses = Array.from(charEl.classList);
            const charName = charClasses.find((c) => c !== 'tyrano_chara') ?? 'unknown';
            const imgEl = charEl.querySelector<HTMLImageElement>('.chara_img');
            const charDef = charas[charName];
            const isShown = charDef ? charDef.is_show === 'true' : isElVisible(charEl);

            children.push({
                type: 'character',
                name: charName,
                visible: isShown,
                face: imgEl ? extractFilename(imgEl.src) : undefined,
                layerName,
            });
        }

        // Standalone images (not inside .tyrano_chara)
        const allImgs = Array.from(el.querySelectorAll<HTMLImageElement>('img'));
        for (const img of allImgs.filter((i) => !i.closest('.tyrano_chara'))) {
            if (!img.src) continue;
            const name = extractFilename(img.src);
            children.push({
                type: 'image',
                name,
                visible: img.style.display !== 'none' && img.style.opacity !== '0',
                src: name,
                layerName,
            });
        }

        if (children.length > 0 || layerVisible) {
            nodes.push({ type: 'layer', name: layerName, visible: layerVisible, zIndex, children });
        }
    }

    return nodes;
}

// ── Execution state snapshot ──────────────────────────────────────────────────

function getExecutionState(): ExecutionState {
    const kag = pageWin.TYRANO?.kag;
    const isStepping: boolean = !!(pageWin as any).__tyranodebug_stepping;

    if (!kag) {
        return { isStepping: false, callStack: [], currentTag: null, backlog: [] };
    }

    // Call stack — use a for loop; .map() on page-context arrays is blocked by Firefox Xray
    const rawStack = kag.stat?.stack?.call;
    const callStack: CallFrame[] = [];
    if (rawStack) {
        for (let i = 0; i < rawStack.length; i++) {
            const f = rawStack[i];
            callStack.push({
                calling_line_number: kag.ftag.array_tag[Number(f.index)]?.line ?? -1,
                index: Number(f.index),
                storage: String(f.storage ?? ''),
                caller: f.caller
                    ? {
                          storage: String(f.caller.storage ?? ''),
                          target: String(f.caller.target ?? ''),
                      }
                    : undefined,
            });
        }
    }

    // Current tag (the one about to be executed next)
    let currentTag: CurrentTag | null = null;
    const ftag = kag.ftag;
    if (ftag?.array_tag) {
        const nextIdx = (ftag.current_order_index ?? -1) + 1;
        const tag = ftag.array_tag[nextIdx];
        if (tag) {
            // Copy pm with a for-in loop instead of spread (Xray-safe)
            const pm: Record<string, unknown> = {};
            if (tag.pm) {
                for (const key in tag.pm) {
                    const val = tag.pm[key];
                    pm[key] = typeof val === 'object' && val !== null ? String(val) : val;
                }
            }
            currentTag = {
                name: String(tag.name ?? ''),
                line: tag.line != null ? Number(tag.line) : undefined,
                pm,
            };
        }
    }

    // Backlog — last 20 entries, strip HTML; avoid .slice()/.map()/.filter() on page arrays
    const rawBacklog = (kag.variable?.tf?.['system'] as any)?.backlog;
    const backlog: string[] = [];
    if (rawBacklog) {
        const start = Math.max(0, rawBacklog.length - 20);
        for (let i = start; i < rawBacklog.length; i++) {
            const text = String(rawBacklog[i])
                .replace(/<[^>]+>/g, '')
                .trim();
            if (text) backlog.push(text);
        }
    }

    return { isStepping, callStack, currentTag, backlog };
}

// ── State snapshot ────────────────────────────────────────────────────────────

function getTyranoState(): TyranoState | null {
    const tyrano = pageWin.TYRANO;
    if (!tyrano?.kag?.stat) return null;
    const { stat, variable } = tyrano.kag;

    const charas: Record<string, TyranoCharaDef> = {};
    if (stat.charas) {
        for (const [name, def] of Object.entries(stat.charas)) {
            charas[name] = {
                name: def.name,
                storage: def.storage,
                is_show: def.is_show,
                layer: def.layer,
            };
        }
    }

    return {
        stat: {
            f: { ...stat.f },
            current_scenario: stat.current_scenario,
            current_line: stat.current_line,
            is_wait: stat.is_wait,
            is_stop: stat.is_stop,
            is_skip: stat.is_skip,
            is_auto: stat.is_auto,
            current_message_str: stat.current_message_str,
            charas,
            stack: { call: [], macro: [], if: [] }, // not serialized into state; use execution.callStack
            is_strong_stop: stat.is_strong_stop,
        },
        variable: { sf: { ...variable.sf }, tf: { ...variable.tf } },
        scene: buildSceneTree(charas),
        execution: getExecutionState(),
    };
}

// ── Highlight overlay ─────────────────────────────────────────────────────────

const TYPE_COLORS: Record<string, string> = {
    layer: '#89b4fa',
    character: '#cba6f7',
    image: '#a6e3a1',
    background: '#fab387',
};

let highlightTimer: ReturnType<typeof setTimeout> | null = null;

function highlightElement(selector: string, type: string, name: string): void {
    // Clear previous
    document.getElementById('tyranodebug-highlight')?.remove();
    if (highlightTimer) clearTimeout(highlightTimer);

    const el = document.querySelector<HTMLElement>(selector);
    if (!el) return;

    const rect = el.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) return;

    const color = TYPE_COLORS[type] ?? '#cdd6f4';

    const overlay = document.createElement('div');
    overlay.id = 'tyranodebug-highlight';
    Object.assign(overlay.style, {
        position: 'fixed',
        top: `${rect.top}px`,
        left: `${rect.left}px`,
        width: `${rect.width}px`,
        height: `${rect.height}px`,
        border: `2px solid ${color}`,
        background: `${color}22`,
        pointerEvents: 'none',
        zIndex: '2147483647',
        boxSizing: 'border-box',
        transition: 'opacity 0.4s',
        opacity: '1',
    });

    const label = document.createElement('div');
    Object.assign(label.style, {
        position: 'absolute',
        top: '3px',
        left: '3px',
        background: color,
        color: '#1e1e2e',
        fontSize: '10px',
        fontFamily: 'system-ui, sans-serif',
        fontWeight: '700',
        padding: '2px 7px',
        borderRadius: '3px',
        whiteSpace: 'nowrap',
    });
    label.textContent = `${type}: ${name}`;
    overlay.appendChild(label);

    document.body.appendChild(overlay);

    highlightTimer = setTimeout(() => {
        overlay.style.opacity = '0';
        setTimeout(() => overlay.remove(), 400);
    }, 2000);
}

// ── Inspector ─────────────────────────────────────────────────────────────────

function toPath(url: string): string {
    try {
        return new URL(url).pathname;
    } catch {
        return url;
    }
}

function getElementDetails(selector: string, type: string, name: string): ObjectDetails {
    const el = document.querySelector<HTMLElement>(selector);
    const base: ObjectDetails = { nodeType: type, name, found: !!el };
    if (!el) return base;

    const tyranoBase = document.getElementById('tyrano_base');
    const baseRect = tyranoBase?.getBoundingClientRect();
    // TyranoScript stores the current canvas scale in kag.tmp.base_scale
    const scale = pageWin.TYRANO?.kag?.tmp?.base_scale ?? 1;
    const rect = el.getBoundingClientRect();

    base.x = Math.round((rect.left - (baseRect?.left ?? 0)) / scale);
    base.y = Math.round((rect.top - (baseRect?.top ?? 0)) / scale);
    base.width = Math.round(rect.width / scale);
    base.height = Math.round(rect.height / scale);

    const cs = getComputedStyle(el);
    const zi = el.style.zIndex || cs.zIndex;
    if (zi && zi !== 'auto') base.zIndex = zi;
    const op = el.style.opacity || cs.opacity;
    if (op && op !== '1') base.opacity = op;
    base.tagName = el.tagName.toLowerCase();

    if (type === 'image' && el instanceof HTMLImageElement) {
        base.src = toPath(el.src);
    } else if (type === 'character') {
        const img = el.querySelector<HTMLImageElement>('.chara_img');
        if (img?.src) base.src = toPath(img.src);
    } else if (type === 'background') {
        const bg = el.style.backgroundImage.replace(/^url\(["']?(.*?)["']?\)$/, '$1');
        base.src = toPath(bg);
    }

    return base;
}

// ── Debug command forwarding ──────────────────────────────────────────────────

function sendDebugCommand(data: Record<string, unknown>): void {
    window.postMessage({ source: '__tyranodebug_cmd', ...data }, '*');
}

// ── Messaging ─────────────────────────────────────────────────────────────────

function sendState(): void {
    const state = getTyranoState();
    if (!state) return;
    browser.runtime.sendMessage({ type: 'TYRANO_STATE', payload: state }).catch(() => {});
}

setInterval(sendState, 1000);

// When the injected script signals a pause, push an immediate state update
window.addEventListener('message', (e: MessageEvent) => {
    if (e.source !== window || e.data?.source !== '__tyranodebug') return;
    if (e.data.type === 'STEP_PAUSED') {
        sendState();
    }
});

browser.runtime.onMessage.addListener((message) => {
    if (message.type === 'REQUEST_TYRANO_STATE') {
        return Promise.resolve({ payload: getTyranoState() });
    }

    if (message.type === 'HIGHLIGHT_OBJECT') {
        const { selector, nodeType, name } = message as {
            type: string;
            selector: string;
            nodeType: string;
            name: string;
        };
        highlightElement(selector, nodeType, name);
        return Promise.resolve(getElementDetails(selector, nodeType, name));
    }

    if (message.type === 'DEBUG_COMMAND') {
        const { command, frameIndex } = message as {
            type: string;
            command: string;
            frameIndex?: number;
        };
        sendDebugCommand({ type: command, frameIndex });
        return Promise.resolve({ ok: true });
    }

    if (message.type === 'REQUEST_SCRIPT') {
        const filename = (message as { type: string; filename: string }).filename;
        // Resolve relative to the game page's base URL (not the extension URL)
        const url = new URL('data/scenario/' + filename, document.baseURI).href;
        return fetch(url)
            .then((r) => (r.ok ? r.text() : Promise.reject(r.status)))
            .then((text) => ({ filename, text }))
            .catch(() => ({ filename, text: null }));
    }
});
