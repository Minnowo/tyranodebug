import browser from 'webextension-polyfill';
import type { TyranoStat, TyranoVariable } from '../types/tyrano';

// Firefox wraps the page window in an Xray sandbox that hides JS globals.
// wrappedJSObject bypasses this and exposes the real page window.
// Chrome doesn't have wrappedJSObject so we fall back to window directly.
const pageWin = window.wrappedJSObject ?? window;

export interface TyranoState {
    stat: TyranoStat;
    variable: TyranoVariable;
}

function getTyranoState(): TyranoState | null {
    const tyrano = pageWin.TYRANO;
    if (!tyrano?.kag?.stat) return null;
    const { stat, variable } = tyrano.kag;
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
        },
        variable: {
            sf: { ...variable.sf },
            tf: { ...variable.tf },
        },
    };
}

function sendState(): void {
    const state = getTyranoState();
    if (!state) return;
    browser.runtime.sendMessage({ type: 'TYRANO_STATE', payload: state }).catch(() => {});
}

// Poll for state changes every second
setInterval(sendState, 1000);

// Respond to explicit requests from the popup (via background)
browser.runtime.onMessage.addListener((message) => {
    if (message.type === 'REQUEST_TYRANO_STATE') {
        return Promise.resolve({ payload: getTyranoState() });
    }
});
