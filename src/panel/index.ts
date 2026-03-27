import browser from 'webextension-polyfill';
import type {
    CallFrame,
    ExecutionState,
    GameObjectNode,
    GameObjectType,
    ObjectDetails,
    TyranoState,
} from '../types/tyrano';

const tabId = browser.devtools.inspectedWindow.tabId;
const port = browser.runtime.connect({ name: `devtools:${tabId}` });

// ── Tree open-state preservation ──────────────────────────────────────────────

/**
 * Snapshot which tree nodes are currently expanded, keyed by their selector.
 * Called before wiping the container so user-collapsed nodes stay closed.
 */
function captureOpenState(container: HTMLElement): Set<string> {
    const open = new Set<string>();
    container.querySelectorAll<HTMLDetailsElement>('details[open]').forEach((det) => {
        const sel = det.querySelector<HTMLElement>('[data-highlight-selector]')?.dataset
            .highlightSelector;
        if (sel) open.add(sel);
    });
    return open;
}

// null = first render (fall back to node.visible)
let savedOpenState: Set<string> | null = null;

// ── Selector helpers ──────────────────────────────────────────────────────────

function nodeSelector(node: GameObjectNode): string {
    switch (node.type) {
        case 'layer':
            return `#tyrano_base .${node.name}_fore`;
        case 'character':
            return `#tyrano_base .tyrano_chara.${node.name}`;
        case 'image':
            return `#tyrano_base img[src*="${node.name}"]`;
        case 'background':
            return node.layerName ? `#tyrano_base .${node.layerName}_fore` : '#tyrano_base';
    }
}

// ── Tree rendering ────────────────────────────────────────────────────────────

function typeBadge(type: string): string {
    return `<span class="type-badge type-${type}">${type}</span>`;
}

function buildNodeEl(node: GameObjectNode): HTMLElement {
    const selector = nodeSelector(node);
    const hidden = !node.visible;
    const hiddenClass = hidden ? ' node-hidden' : '';
    const detail = node.face ?? node.src ?? '';

    const label =
        `${typeBadge(node.type)}` +
        `<span class="node-name">${node.name}</span>` +
        (detail ? `<span class="node-detail">${detail}</span>` : '');

    function setHighlightAttrs(el: HTMLElement) {
        el.dataset.highlightSelector = selector;
        el.dataset.highlightType = node.type;
        el.dataset.highlightName = node.name;
    }

    if (node.children && node.children.length > 0) {
        const details = document.createElement('details');
        // Preserve user's open/closed choice; fall back to visible on first render
        details.open = savedOpenState ? savedOpenState.has(selector) : node.visible;
        details.className = hiddenClass;

        const summary = document.createElement('summary');
        summary.innerHTML = label;
        setHighlightAttrs(summary);
        // Prevent the default toggle so our delegated click handler fires first
        summary.addEventListener('click', (e) => {
            e.preventDefault();
            details.open = !details.open;
        });
        details.appendChild(summary);

        for (const child of node.children) details.appendChild(buildNodeEl(child));
        return details;
    }

    const leaf = document.createElement('div');
    leaf.className = `tree-leaf${hiddenClass}`;
    leaf.innerHTML = label;
    setHighlightAttrs(leaf);
    return leaf;
}

function renderTree(nodes: GameObjectNode[]): void {
    const container = document.getElementById('scene-tree')!;

    // Capture before wiping
    savedOpenState = captureOpenState(container);

    container.innerHTML = '';

    if (nodes.length === 0) {
        container.innerHTML = '<span style="color:#6c7086">No layers with content found.</span>';
        return;
    }

    for (const node of nodes) container.appendChild(buildNodeEl(node));
}

// ── Inspector ─────────────────────────────────────────────────────────────────

function renderDetails(details: ObjectDetails): void {
    const empty = document.getElementById('inspector-empty')!;
    const content = document.getElementById('inspector-content')!;
    const header = document.getElementById('inspector-header')!;
    const rows = document.getElementById('inspector-rows')!;

    if (!details.found) {
        empty.textContent = `Element not found: ${details.name}`;
        empty.style.display = '';
        content.style.display = 'none';
        return;
    }

    empty.style.display = 'none';
    content.style.display = '';
    header.innerHTML =
        `${typeBadge(details.nodeType as GameObjectType)} ` +
        `<span class="inspector-name">${details.name}</span>`;

    const field = (k: string, v: string | number) =>
        `<div class="info-row"><span class="key">${k}</span><span class="value">${v}</span></div>`;

    let html = '';
    if (details.x !== undefined) html += field('position', `${details.x}, ${details.y}  (game px)`);
    if (details.width !== undefined) html += field('size', `${details.width} × ${details.height}`);
    if (details.zIndex) html += field('z-index', details.zIndex);
    if (details.opacity) html += field('opacity', details.opacity);
    if (details.tagName) html += field('element', `&lt;${details.tagName}&gt;`);
    if (details.src) html += field('src', `<span class="inspector-path">${details.src}</span>`);
    rows.innerHTML = html;
}

// ── Script viewer ────────────────────────────────────────────────────────────

let loadedScriptFilename: string | null = null;
let loadedScriptLines: string[] = [];
let pendingScenario: string | null = null; // scenario requested but not yet loaded
let currentScriptLine: number | null = null;
// Track the last line we actually scrolled to — only scroll when line changes
let lastAutoScrolledLine: number | null = null;

function classifyKsLine(text: string): string {
    const t = text.trimStart();
    if (t.startsWith(';')) return 'ks-comment';
    if (t.startsWith('*')) return 'ks-label';
    if (t.startsWith('[') || t.includes('[')) return 'ks-tag';
    return '';
}

function renderScriptLines(): void {
    const container = document.getElementById('script-lines')!;
    const emptyEl = document.getElementById('script-lines-empty')!;

    if (loadedScriptLines.length === 0) {
        emptyEl.style.display = '';
        return;
    }
    emptyEl.style.display = 'none';

    // Full re-render (only called when script file changes)
    container.querySelectorAll('.script-line').forEach((el) => el.remove());

    const frag = document.createDocumentFragment();
    for (let i = 0; i < loadedScriptLines.length; i++) {
        const lineNum = i + 1;
        const text = loadedScriptLines[i];

        const div = document.createElement('div');
        div.className = 'script-line';
        div.dataset.line = String(lineNum);

        const numSpan = document.createElement('span');
        numSpan.className = 'script-line-num';
        numSpan.textContent = String(lineNum);

        const textSpan = document.createElement('span');
        textSpan.className = 'script-line-text ' + classifyKsLine(text);
        textSpan.textContent = text;

        div.appendChild(numSpan);
        div.appendChild(textSpan);
        frag.appendChild(div);
    }
    container.appendChild(frag);

    // Apply current line highlight after building DOM
    updateScriptHighlight(currentScriptLine);
}

function updateScriptHighlight(line: number | null): void {
    currentScriptLine = line;
    const container = document.getElementById('script-lines')!;

    container.querySelectorAll<HTMLElement>('.script-line.current').forEach((el) => {
        el.classList.remove('current');
    });

    if (line == null) return;

    const lineEl = container.querySelector<HTMLElement>(`.script-line[data-line="${line}"]`);
    if (!lineEl) return;
    lineEl.classList.add('current');

    // Auto-scroll only when the line actually changes — don't fight manual scrolling
    if (line !== lastAutoScrolledLine) {
        lastAutoScrolledLine = line;
        lineEl.scrollIntoView({ block: 'nearest' });
    }
}

function syncScriptViewer(scenario: string, line: number | null): void {
    document.getElementById('script-filename')!.textContent = scenario;

    if (scenario !== loadedScriptFilename) {
        // New scenario — request the file from the content script
        if (scenario !== pendingScenario) {
            pendingScenario = scenario;
            loadedScriptFilename = null;
            loadedScriptLines = [];
            // Clear stale lines
            document
                .getElementById('script-lines')!
                .querySelectorAll('.script-line')
                .forEach((el) => el.remove());
            document.getElementById('script-lines-empty')!.style.display = '';
            port.postMessage({ type: 'REQUEST_SCRIPT', filename: scenario });
        }
        // Hold off on highlighting until content arrives
        currentScriptLine = line;
        return;
    }

    updateScriptHighlight(line);
}

// ── Execution UI ──────────────────────────────────────────────────────────────

function sendDebugCommand(command: string, extra?: Record<string, unknown>): void {
    port.postMessage({ type: 'DEBUG_COMMAND', command, ...extra });
}

function renderExecution(exec: ExecutionState): void {
    const statusBadge = document.getElementById('status-badge')!;
    const execStatus = document.getElementById('exec-status')!;
    const tagBox = document.getElementById('current-tag-box')!;
    const callStackEl = document.getElementById('call-stack')!;
    const textLogEl = document.getElementById('text-log')!;
    const btnPause = document.getElementById('btn-pause') as HTMLButtonElement;
    const btnStep = document.getElementById('btn-step') as HTMLButtonElement;
    const btnResume = document.getElementById('btn-resume') as HTMLButtonElement;

    const isStepping = exec.isStepping;

    // Badge
    if (isStepping) {
        statusBadge.classList.add('stepping');
    } else {
        statusBadge.classList.remove('stepping');
    }

    // Status text + button states
    execStatus.textContent = isStepping ? 'paused' : 'running';
    execStatus.className = isStepping ? 'stepping' : '';
    btnPause.disabled = isStepping;
    btnStep.disabled = !isStepping;
    btnResume.disabled = !isStepping;

    // Current tag
    if (exec.currentTag && isStepping) {
        const { name, line, pm } = exec.currentTag;
        const pmStr = Object.entries(pm)
            .map(([k, v]) => `${k}=${JSON.stringify(v)}`)
            .join(' ');
        tagBox.textContent = `[${name}${pmStr ? ' ' + pmStr : ''}]${line !== undefined ? `  (line ${line + 1})` : ''}`;
        tagBox.style.display = '';
    } else {
        tagBox.style.display = 'none';
    }

    // Call stack (most recent frame = current scenario at top, then callers below)
    callStackEl.innerHTML = '';
    if (exec.callStack.length === 0) {
        callStackEl.innerHTML = '<span style="color:#6c7086">—</span>';
    } else {
        // Show current position (not in the stack) + frames in reverse order
        for (let i = exec.callStack.length - 1; i >= 0; i--) {
            const frame = exec.callStack[i];
            const div = document.createElement('div');
            div.className = 'stack-frame';
            div.innerHTML =
                `<span class="frame-scenario">${frame.storage}</span>` +
                (frame.caller && frame.caller['target']
                    ? `<span class="frame-target">${frame.caller['target']}</span>`
                    : '') +
                `<span class="frame-index">called@${frame.calling_line_number + 1} (tag_idx=${frame.index})</span>` +
                `<span class="frame-drop" data-frame-index="${i}">drop here</span>`;
            callStackEl.appendChild(div);
        }
    }

    // Text log
    textLogEl.innerHTML = '';
    if (exec.backlog.length === 0) {
        textLogEl.innerHTML = '<span style="color:#6c7086">—</span>';
    } else {
        for (const entry of [...exec.backlog].reverse()) {
            const div = document.createElement('div');
            div.className = 'log-entry';
            div.textContent = entry;
            textLogEl.appendChild(div);
        }
    }
}

// ── Pause updates ─────────────────────────────────────────────────────────────

let updatesPaused = false;

function togglePauseUpdates(): void {
    updatesPaused = !updatesPaused;
    const btn = document.getElementById('pause-updates-btn')!;
    btn.textContent = updatesPaused ? 'Resume Updates' : 'Pause Updates';
    btn.classList.toggle('paused', updatesPaused);
}

// ── State rendering ───────────────────────────────────────────────────────────

function renderState(state: TyranoState | null): void {
    if (updatesPaused) return;
    const noTyrano = document.getElementById('no-tyrano')!;
    const gameInfo = document.getElementById('game-info')!;
    const badge = document.getElementById('status-badge')!;

    if (!state) {
        noTyrano.style.display = '';
        gameInfo.style.display = 'none';
        badge.textContent = 'no game';
        badge.classList.remove('active', 'stepping');
        return;
    }

    const { stat, variable, scene, execution } = state;
    const isActive = !stat.is_stop && !stat.is_wait;

    noTyrano.style.display = 'none';
    gameInfo.style.display = '';

    if (!execution.isStepping) {
        badge.textContent = stat.is_skip
            ? 'skipping'
            : stat.is_auto
              ? 'auto'
              : isActive
                ? 'active'
                : 'idle';
        badge.classList.toggle('active', isActive);
        badge.classList.remove('stepping');
    } else {
        badge.textContent = 'paused';
        badge.classList.remove('active');
        badge.classList.add('stepping');
    }

    document.getElementById('current-scenario')!.textContent = stat.current_scenario || '—';
    document.getElementById('current-line')!.textContent = String(stat.current_line ?? '—');

    if (stat.current_scenario) {
        // stat.current_line is 0-based (parser stores line: i); viewer uses 1-based line numbers
        const displayLine = stat.current_line != null ? stat.current_line + 1 : null;
        syncScriptViewer(stat.current_scenario, displayLine);
    }

    renderTree(scene);
    renderVars('vars-container', 'no-vars', stat.f, 'f');
    renderVars('sf-container', 'no-sf', variable.sf, 'sf');
    renderExecution(execution);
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
        row.innerHTML = `<span class="key">${prefix}.${key}</span><span class="value">${JSON.stringify(value)}</span>`;
        container.appendChild(row);
    }
}

// ── Event delegation for tree clicks ─────────────────────────────────────────

document.addEventListener('click', (e) => {
    // Drop-frame button in call stack
    const dropBtn = (e.target as HTMLElement).closest<HTMLElement>('[data-frame-index]');
    if (dropBtn) {
        e.stopPropagation();
        const idx = parseInt(dropBtn.dataset.frameIndex!, 10);
        sendDebugCommand('DROP_FRAME', { frameIndex: idx });
        return;
    }

    // Scene tree highlight
    const target = (e.target as HTMLElement).closest<HTMLElement>('[data-highlight-selector]');
    if (!target) return;
    port.postMessage({
        type: 'HIGHLIGHT_OBJECT',
        selector: target.dataset.highlightSelector,
        nodeType: target.dataset.highlightType,
        name: target.dataset.highlightName,
    });
});

// ── Execution control buttons ─────────────────────────────────────────────────

document.addEventListener('DOMContentLoaded', () => {
    document
        .getElementById('btn-pause')!
        .addEventListener('click', () => sendDebugCommand('PAUSE'));
    document.getElementById('btn-step')!.addEventListener('click', () => sendDebugCommand('STEP'));
    document
        .getElementById('btn-resume')!
        .addEventListener('click', () => sendDebugCommand('RESUME'));
    document.getElementById('pause-updates-btn')!.addEventListener('click', togglePauseUpdates);
});

// ── Messaging ─────────────────────────────────────────────────────────────────

function requestState(): void {
    port.postMessage({ type: 'REQUEST_TYRANO_STATE' });
}

port.onMessage.addListener((message) => {
    if (message.type === 'TYRANO_STATE') {
        renderState((message as { type: string; payload: TyranoState | null }).payload);
    }
    if (message.type === 'OBJECT_DETAILS') {
        renderDetails((message as { type: string; payload: ObjectDetails }).payload);
    }
    if (message.type === 'SCRIPT_CONTENT') {
        const { filename, text } = (
            message as { type: string; payload: { filename: string; text: string | null } }
        ).payload;
        if (!text) return;
        loadedScriptFilename = filename;
        loadedScriptLines = text.split('\n');
        lastAutoScrolledLine = null; // reset so first highlight scrolls into view
        renderScriptLines();
    }
});

document.addEventListener('DOMContentLoaded', () => {
    requestState();
    document.getElementById('refresh-btn')!.addEventListener('click', requestState);
});
