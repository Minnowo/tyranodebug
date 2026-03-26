import browser from 'webextension-polyfill';
import type { TyranoState } from '../types/tyrano';

const tabId = browser.devtools.inspectedWindow.tabId;
const port = browser.runtime.connect({ name: `devtools:${tabId}` });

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

    const { stat, variable } = state;
    const isActive = !stat.is_stop && !stat.is_wait;

    noTyrano.style.display = 'none';
    gameInfo.style.display = '';
    badge.textContent = stat.is_skip ? 'skipping' : stat.is_auto ? 'auto' : isActive ? 'active' : 'idle';
    badge.classList.toggle('active', isActive);

    document.getElementById('current-scenario')!.textContent = stat.current_scenario || '—';
    document.getElementById('current-line')!.textContent = String(stat.current_line ?? '—');

    renderVars('vars-container', 'no-vars', stat.f, 'f');
    renderVars('sf-container', 'no-sf', variable.sf, 'sf');
}

function renderVars(containerId: string, emptyId: string, vars: Record<string, unknown>, prefix: string): void {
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

function requestState(): void {
    port.postMessage({ type: 'REQUEST_TYRANO_STATE' });
}

// Receive state pushes (both on-demand responses and periodic updates)
port.onMessage.addListener((message) => {
    if (message.type === 'TYRANO_STATE') {
        renderState((message as { type: string; payload: TyranoState | null }).payload);
    }
});

document.addEventListener('DOMContentLoaded', () => {
    requestState();
    document.getElementById('refresh-btn')!.addEventListener('click', requestState);
});
