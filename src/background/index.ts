import browser from 'webextension-polyfill';

// tabId → open DevTools panel port
const devtoolsPorts = new Map<number, browser.Runtime.Port>();

browser.runtime.onInstalled.addListener(() => {
    console.log('[tyranodebug] Extension installed');
});

// DevTools panel connects here with name "devtools:<tabId>"
browser.runtime.onConnect.addListener((port) => {
    const match = port.name.match(/^devtools:(\d+)$/);
    if (!match) return;

    const tabId = parseInt(match[1], 10);
    devtoolsPorts.set(tabId, port);
    port.onDisconnect.addListener(() => devtoolsPorts.delete(tabId));

    port.onMessage.addListener((message) => {
        if (message.type === 'REQUEST_TYRANO_STATE') {
            browser.tabs
                .sendMessage(tabId, { type: 'REQUEST_TYRANO_STATE' })
                .then((response) =>
                    port.postMessage({ type: 'TYRANO_STATE', payload: response?.payload ?? null })
                )
                .catch(() => port.postMessage({ type: 'TYRANO_STATE', payload: null }));
        }

        if (message.type === 'HIGHLIGHT_OBJECT') {
            browser.tabs
                .sendMessage(tabId, message)
                .then((details) => port.postMessage({ type: 'OBJECT_DETAILS', payload: details }))
                .catch(() =>
                    port.postMessage({
                        type: 'OBJECT_DETAILS',
                        payload: { found: false, name: message.name, nodeType: message.nodeType },
                    })
                );
        }

        if (message.type === 'DEBUG_COMMAND') {
            browser.tabs.sendMessage(tabId, message).catch(() => {});
        }

        if (message.type === 'REQUEST_SCRIPT') {
            browser.tabs
                .sendMessage(tabId, message)
                .then((result) => port.postMessage({ type: 'SCRIPT_CONTENT', payload: result }))
                .catch(() =>
                    port.postMessage({
                        type: 'SCRIPT_CONTENT',
                        payload: { filename: message.filename, text: null },
                    })
                );
        }
    });
});

// Forward periodic state pushes from the content script to the open panel
browser.runtime.onMessage.addListener((message, sender) => {
    if (message.type !== 'TYRANO_STATE' || !sender.tab?.id) return;
    devtoolsPorts.get(sender.tab.id)?.postMessage(message);
});
