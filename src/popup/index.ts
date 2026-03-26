import browser from 'webextension-polyfill';
import type { TyranoState } from '../content/index';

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
    badge.textContent = stat.is_skip
        ? 'skipping'
        : stat.is_auto
          ? 'auto'
          : isActive
            ? 'active'
            : 'idle';
    badge.classList.toggle('active', isActive);

    document.getElementById('current-scenario')!.textContent = stat.current_scenario || '—';
    document.getElementById('current-line')!.textContent = String(stat.current_line ?? '—');

    const varsContainer = document.getElementById('vars-container')!;
    const noVars = document.getElementById('no-vars')!;
    const entries = Object.entries(stat.f);

    varsContainer.querySelectorAll('.var-row').forEach((el) => el.remove());

    if (entries.length === 0) {
        noVars.style.display = '';
    } else {
        noVars.style.display = 'none';
        for (const [key, value] of entries) {
            const row = document.createElement('div');
            row.className = 'info-row var-row';
            row.innerHTML = `
                <span class="key">f.${key}</span>
                <span class="value">${JSON.stringify(value)}</span>
            `;
            varsContainer.appendChild(row);
        }
    }

    // sf.* variables
    const sfContainer = document.getElementById('sf-container')!;
    const noSf = document.getElementById('no-sf')!;
    const sfEntries = Object.entries(variable.sf);

    sfContainer.querySelectorAll('.var-row').forEach((el) => el.remove());

    if (sfEntries.length === 0) {
        noSf.style.display = '';
    } else {
        noSf.style.display = 'none';
        for (const [key, value] of sfEntries) {
            const row = document.createElement('div');
            row.className = 'info-row var-row';
            row.innerHTML = `
                <span class="key">sf.${key}</span>
                <span class="value">${JSON.stringify(value)}</span>
            `;
            sfContainer.appendChild(row);
        }
    }
}

async function fetchState(): Promise<void> {
    const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
    if (!tab.id) {
        renderState(null);
        return;
    }

    try {
        const response = (await browser.tabs.sendMessage(tab.id, {
            type: 'REQUEST_TYRANO_STATE',
        })) as { payload: TyranoState | null };
        renderState(response?.payload ?? null);
    } catch {
        renderState(null);
    }
}

document.addEventListener('DOMContentLoaded', () => {
    fetchState();
    document.getElementById('refresh-btn')!.addEventListener('click', fetchState);
});

browser.runtime.onMessage.addListener((message) => {
    if (message.type === 'TYRANO_STATE_UPDATE') {
        renderState((message as { type: string; payload: TyranoState }).payload);
    }
});
