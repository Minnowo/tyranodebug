import browser from 'webextension-polyfill';

browser.runtime.onInstalled.addListener(() => {
    console.log('[tyranodebug] Extension installed');
});

browser.runtime.onMessage.addListener((message, sender) => {
    if (!sender.tab?.id) return;

    if (message.type === 'TYRANO_STATE') {
        // Forward game state to the popup if it's open
        browser.runtime
            .sendMessage({ type: 'TYRANO_STATE_UPDATE', payload: message.payload })
            .catch(() => {
                // Popup may not be open — ignore
            });
    }
});
