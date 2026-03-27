/**
 * TyranoScript global runtime types.
 * The `TYRANO` object is injected into the page by TyranoScript games.
 */

export interface CallFrame {
    /** the line number of the tag that calls to this frame */
    calling_line_number: number;
    /** current_order_index at the time of the [call] — return address */
    index: number;
    /** Scenario file to return to */
    storage: string;
    /** Parameters of the [call] tag that created this frame */
    caller?: Record<string, unknown>;
}

export interface TyranoStat {
    /** User-defined game variables (f.*) */
    f: Record<string, unknown>;
    /** Current scenario file name */
    current_scenario: string;
    /** Current line number within the scenario */
    current_line: number;
    /** Whether the engine is waiting for user input */
    is_wait: boolean;
    /** Whether the engine is stopped */
    is_stop: boolean;
    /** Whether skip mode is active */
    is_skip: boolean;
    /** Whether auto mode is active */
    is_auto: boolean;
    /** The current message text being displayed */
    current_message_str: string;
    /** Character definitions keyed by character name */
    charas: Record<string, TyranoCharaDef>;
    /** Call/macro stacks */
    stack: {
        call: CallFrame[];
        macro: Array<{ index: number; storage: string; pm: Record<string, unknown> }>;
        if: unknown[];
    };
    /** True when [s] or stronglyStop() has halted the engine */
    is_strong_stop: boolean;
}

export interface TyranoCharaDef {
    /** Character identifier */
    name: string;
    /** Current face image filename */
    storage: string;
    /** Whether the character is currently shown ("true" | "false") */
    is_show: string;
    /** Layer name the character is placed on */
    layer: string;
}

export interface TyranoVariable {
    /** Persistent save-file variables (sf.*) */
    sf: Record<string, unknown>;
    /** Temporary variables reset each session (tf.*) */
    tf: Record<string, unknown>;
}

export interface TyranoFtag {
    nextOrder(): void;
    nextOrderWithIndex(index: number, scenarioFile?: string): void;
    /** All parsed tags for the currently loaded scenario */
    array_tag: Array<{ name: string; line?: number; pm: Record<string, unknown> }>;
    /** Index of the last-executed tag (next tag is at index + 1) */
    current_order_index: number;
}

export interface TyranoKag {
    stat: TyranoStat;
    variable: TyranoVariable;
    ftag: TyranoFtag;
    tmp: {
        /** Current canvas scale factor applied by TyranoScript's fit/fix mode */
        base_scale: number;
        [key: string]: unknown;
    };
    /** Jump to a scenario file and optional label */
    doJumpScenario(scenario: string, label?: string): void;
    /** Evaluate a TyranoScript expression string */
    embScript(script: string): unknown;
    stronglyStop(): void;
    cancelStrongStop(): void;
}

export interface TyranoNamespace {
    kag: TyranoKag;
}

// ── Scene tree ──────────────────────────────────────────────────────────────

export type GameObjectType = 'layer' | 'character' | 'image' | 'background';

export interface GameObjectNode {
    type: GameObjectType;
    /** Layer name ("base", "0", "message0") or asset filename */
    name: string;
    visible: boolean;
    /** Filename of the asset displayed (image src or bg url) */
    src?: string;
    /** Current face/expression filename for characters */
    face?: string;
    zIndex?: number;
    /** Parent layer name — set on non-layer nodes so the panel can build a selector */
    layerName?: string;
    children?: GameObjectNode[];
}

// ── Inspector ─────────────────────────────────────────────────────────────────

export interface ObjectDetails {
    nodeType: string;
    name: string;
    found: boolean;
    tagName?: string;
    /** Game-space coordinates (corrected for TyranoScript canvas scaling) */
    x?: number;
    y?: number;
    width?: number;
    height?: number;
    zIndex?: string;
    opacity?: string;
    /** Asset path for images, characters, and backgrounds */
    src?: string;
}

// ── Execution state ──────────────────────────────────────────────────────────

export interface CurrentTag {
    name: string;
    line?: number;
    pm: Record<string, unknown>;
}

export interface ExecutionState {
    isStepping: boolean;
    callStack: CallFrame[];
    currentTag: CurrentTag | null;
    backlog: string[];
}

// ── Top-level state ──────────────────────────────────────────────────────────

export interface TyranoState {
    stat: TyranoStat;
    variable: TyranoVariable;
    scene: GameObjectNode[];
    execution: ExecutionState;
}

declare global {
    interface Window {
        TYRANO?: TyranoNamespace;
        /** Firefox Xray wrapper escape hatch — exposes real page globals */
        wrappedJSObject?: Window & { TYRANO?: TyranoNamespace };
    }
}
