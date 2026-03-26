import browser from 'webextension-polyfill';
import type { GameObjectNode, TyranoCharaDef, TyranoState } from '../types/tyrano';

// Firefox wraps the page window in an Xray sandbox that hides JS globals.
// wrappedJSObject bypasses this and exposes the real page window.
// Chrome doesn't have wrappedJSObject so we fall back to window directly.
const pageWin = window.wrappedJSObject ?? window;

// ── Helpers ──────────────────────────────────────────────────────────────────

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

    // All foreground layers, in DOM order (bottom → top by z-index)
    const layerEls = Array.from(tyranoBase.querySelectorAll<HTMLElement>('.layer_fore'));

    for (const el of layerEls) {
        const classes = Array.from(el.classList);

        // Class pattern: "{name}_fore" e.g. "base_fore", "0_fore", "message0_fore"
        const nameClass = classes.find((c) => c.endsWith('_fore') && c !== 'layer_fore');
        if (!nameClass) continue;
        const layerName = nameClass.slice(0, -5); // strip "_fore"

        // Pure event-capture layers have no visual content
        if (layerName === 'layer_event_click') continue;

        const layerVisible = isElVisible(el);
        const zIndex = el.style.zIndex ? parseInt(el.style.zIndex, 10) : undefined;
        const children: GameObjectNode[] = [];

        // ── Background image (CSS background-image, set by [bg] tag) ──
        const bgImg = el.style.backgroundImage;
        if (bgImg && bgImg !== 'none') {
            const src = bgImg.replace(/^url\(["']?(.*?)["']?\)$/, '$1');
            children.push({
                type: 'background',
                name: extractFilename(src),
                visible: true,
                src,
            });
        }

        // ── Characters ([chara_show] → .tyrano_chara.{name}) ──
        const charEls = Array.from(el.querySelectorAll<HTMLElement>('.tyrano_chara'));
        for (const charEl of charEls) {
            const charClasses = Array.from(charEl.classList);
            const charName = charClasses.find((c) => c !== 'tyrano_chara') ?? 'unknown';

            const imgEl = charEl.querySelector<HTMLImageElement>('.chara_img');
            const charVisible =
                isElVisible(charEl) && charEl.style.opacity !== '0';

            // is_show from JS stat is the authoritative show/hide flag
            const charDef = charas[charName];
            const isShown = charDef ? charDef.is_show === 'true' : charVisible;

            children.push({
                type: 'character',
                name: charName,
                visible: isShown,
                face: imgEl ? extractFilename(imgEl.src) : undefined,
            });
        }

        // ── Standalone images ([image] tag → bare <img> in layer) ──
        const allImgs = Array.from(el.querySelectorAll<HTMLImageElement>('img'));
        const standaloneImgs = allImgs.filter((img) => !img.closest('.tyrano_chara'));
        for (const img of standaloneImgs) {
            if (!img.src) continue;
            children.push({
                type: 'image',
                name: extractFilename(img.src),
                visible: img.style.display !== 'none' && img.style.opacity !== '0',
                src: extractFilename(img.src),
            });
        }

        // Only emit layers that carry content or are visibly active
        if (children.length > 0 || layerVisible) {
            nodes.push({ type: 'layer', name: layerName, visible: layerVisible, zIndex, children });
        }
    }

    return nodes;
}

// ── State snapshot ────────────────────────────────────────────────────────────

function getTyranoState(): TyranoState | null {
    const tyrano = pageWin.TYRANO;
    if (!tyrano?.kag?.stat) return null;
    const { stat, variable } = tyrano.kag;

    // Snapshot primitive fields from charas only — avoids serializing jQuery internals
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
        },
        variable: {
            sf: { ...variable.sf },
            tf: { ...variable.tf },
        },
        scene: buildSceneTree(charas),
    };
}

// ── Messaging ─────────────────────────────────────────────────────────────────

function sendState(): void {
    const state = getTyranoState();
    if (!state) return;
    browser.runtime.sendMessage({ type: 'TYRANO_STATE', payload: state }).catch(() => {});
}

// Poll for state changes every second
setInterval(sendState, 1000);

// Respond to explicit requests forwarded from the background
browser.runtime.onMessage.addListener((message) => {
    if (message.type === 'REQUEST_TYRANO_STATE') {
        return Promise.resolve({ payload: getTyranoState() });
    }
});
