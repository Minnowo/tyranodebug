import browser from 'webextension-polyfill';
import type { GameObjectNode, GameObjectType, TyranoState } from '../types/tyrano';

const tabId = browser.devtools.inspectedWindow.tabId;
const port = browser.runtime.connect({ name: `devtools:${tabId}` });

// ── Selector helpers ──────────────────────────────────────────────────────────

/**
 * Returns a CSS selector that uniquely identifies the DOM element for a given
 * scene node so the content script can find and highlight it.
 */
function nodeSelector(node: GameObjectNode): string {
    switch (node.type) {
        case 'layer':
            return `#tyrano_base .${node.name}_fore`;
        case 'character':
            return `#tyrano_base .tyrano_chara.${node.name}`;
        case 'image':
            // Match by filename fragment in the src attribute
            return `#tyrano_base img[src*="${node.name}"]`;
        case 'background':
            // The background is a CSS property — highlight the parent layer div
            return node.layerName ? `#tyrano_base .${node.layerName}_fore` : '#tyrano_base';
    }
}

// ── Tree rendering ────────────────────────────────────────────────────────────

function typeBadge(type: GameObjectType): string {
    return `<span class="type-badge type-${type}">${type}</span>`;
}

function buildNodeEl(node: GameObjectNode): HTMLElement {
    const hidden = !node.visible;
    const hiddenClass = hidden ? ' node-hidden' : '';
    const detail = node.face ?? node.src ?? '';
    const selector = nodeSelector(node);

    const attrs =
        `data-highlight-selector="${selector}" ` +
        `data-highlight-type="${node.type}" ` +
        `data-highlight-name="${node.name}"`;

    const label =
        `${typeBadge(node.type)}` +
        `<span class="node-name">${node.name}</span>` +
        (detail ? `<span class="node-detail">${detail}</span>` : '');

    if (node.children && node.children.length > 0) {
        const details = document.createElement('details');
        details.open = node.visible;
        details.className = hiddenClass;

        const summary = document.createElement('summary');
        summary.innerHTML = label;
        summary.setAttribute('data-highlight-selector', selector);
        summary.setAttribute('data-highlight-type', node.type);
        summary.setAttribute('data-highlight-name', node.name);
        // Suppress the default <details> toggle so click goes to highlight
        summary.addEventListener('click', (e) => {
            e.preventDefault();
            details.open = !details.open;
        });
        details.appendChild(summary);

        for (const child of node.children) {
            details.appendChild(buildNodeEl(child));
        }
        return details;
    }

    const leaf = document.createElement('div');
    leaf.className = `tree-leaf${hiddenClass}`;
    leaf.innerHTML = label;
    leaf.setAttribute('data-highlight-selector', selector);
    leaf.setAttribute('data-highlight-type', node.type);
    leaf.setAttribute('data-highlight-name', node.name);
    return leaf;
}

function renderTree(nodes: GameObjectNode[]): void {
    const container = document.getElementById('scene-tree')!;
    container.innerHTML = '';

    if (nodes.length === 0) {
        container.innerHTML = '<span style="color: #6c7086">No layers with content found.</span>';
        return;
    }

    for (const node of nodes) {
        container.appendChild(buildNodeEl(node));
    }
}

// ── Highlight on click ────────────────────────────────────────────────────────

document.addEventListener('click', (e) => {
    const target = (e.target as HTMLElement).closest<HTMLElement>('[data-highlight-selector]');
    if (!target) return;

    port.postMessage({
        type: 'HIGHLIGHT_OBJECT',
        selector: target.dataset.highlightSelector,
        nodeType: target.dataset.highlightType,
        name: target.dataset.highlightName,
    });
});

// ── State rendering ───────────────────────────────────────────────────────────

function renderState(state: TyranoState | null): void {
    const noTyrano = document.getElementById('no-tyrano')!;
    const gameInfo = document.getElementById('game-info')!;
    const badge = document.getElementById('status-badge')!;

    if (!state) {
        noTyrano.style.display = '';
        gameInfo.style.display = 'none';
        badge.textContent = 'no game';
        badge.classList.remove('active');
        return;
    }

    const { stat, variable, scene } = state;
    const isActive = !stat.is_stop && !stat.is_wait;

    noTyrano.style.display = 'none';
    gameInfo.style.display = '';
    badge.textContent = stat.is_skip ? 'skipping' : stat.is_auto ? 'auto' : isActive ? 'active' : 'idle';
    badge.classList.toggle('active', isActive);

    document.getElementById('current-scenario')!.textContent = stat.current_scenario || '—';
    document.getElementById('current-line')!.textContent = String(stat.current_line ?? '—');

    renderTree(scene);
    renderVars('vars-container', 'no-vars', stat.f, 'f');
    renderVars('sf-container', 'no-sf', variable.sf, 'sf');
}

function renderVars(
    containerId: string,
    emptyId: string,
    vars: Record<string, unknown>,
    prefix: string
): void {
    const container = document.getElementById(containerId)!;
    const empty = document.getElementById(emptyId)!;
    const entries = Object.entries(vars);

    container.querySelectorAll('.var-row').forEach((el) => el.remove());

    if (entries.length === 0) {
        empty.style.display = '';
        return;
    }

    empty.style.display = 'none';
    for (const [key, value] of entries) {
        const row = document.createElement('div');
        row.className = 'info-row var-row';
        row.innerHTML = `
            <span class="key">${prefix}.${key}</span>
            <span class="value">${JSON.stringify(value)}</span>
        `;
        container.appendChild(row);
    }
}

// ── Messaging ─────────────────────────────────────────────────────────────────

function requestState(): void {
    port.postMessage({ type: 'REQUEST_TYRANO_STATE' });
}

port.onMessage.addListener((message) => {
    if (message.type === 'TYRANO_STATE') {
        renderState((message as { type: string; payload: TyranoState | null }).payload);
    }
});

document.addEventListener('DOMContentLoaded', () => {
    requestState();
    document.getElementById('refresh-btn')!.addEventListener('click', requestState);
});
