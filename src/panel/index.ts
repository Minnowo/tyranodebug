import browser from 'webextension-polyfill';
import type { GameObjectNode, GameObjectType, TyranoState } from '../types/tyrano';

const tabId = browser.devtools.inspectedWindow.tabId;
const port = browser.runtime.connect({ name: `devtools:${tabId}` });

// ── Rendering helpers ─────────────────────────────────────────────────────────

function typeBadge(type: GameObjectType): string {
    return `<span class="type-badge type-${type}">${type}</span>`;
}

function buildNodeEl(node: GameObjectNode): HTMLElement {
    const hidden = !node.visible;
    const hiddenClass = hidden ? ' node-hidden' : '';
    const detail = node.face ?? node.src ?? '';

    if (node.children && node.children.length > 0) {
        const details = document.createElement('details');
        details.open = node.visible;
        details.className = hiddenClass;

        const summary = document.createElement('summary');
        summary.innerHTML =
            `${typeBadge(node.type)}` +
            `<span class="node-name">${node.name}</span>` +
            (detail ? `<span class="node-detail">${detail}</span>` : '');
        details.appendChild(summary);

        for (const child of node.children) {
            details.appendChild(buildNodeEl(child));
        }
        return details;
    }

    const leaf = document.createElement('div');
    leaf.className = `tree-leaf${hiddenClass}`;
    leaf.innerHTML =
        `${typeBadge(node.type)}` +
        `<span class="node-name">${node.name}</span>` +
        (detail ? `<span class="node-detail">${detail}</span>` : '');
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
