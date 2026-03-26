/**
 * TyranoScript global runtime types.
 * The `TYRANO` object is injected into the page by TyranoScript games.
 */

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
}

export interface TyranoVariable {
    /** Persistent save-file variables (sf.*) */
    sf: Record<string, unknown>;
    /** Temporary variables reset each session (tf.*) */
    tf: Record<string, unknown>;
}

export interface TyranoKag {
    stat: TyranoStat;
    variable: TyranoVariable;
    /** Jump to a scenario file and optional label */
    doJumpScenario(scenario: string, label?: string): void;
    /** Evaluate a TyranoScript expression string */
    embScript(script: string): unknown;
}

export interface TyranoNamespace {
    kag: TyranoKag;
}

export interface TyranoState {
    stat: TyranoStat;
    variable: TyranoVariable;
}

declare global {
    interface Window {
        TYRANO?: TyranoNamespace;
        /** Firefox Xray wrapper escape hatch — exposes real page globals */
        wrappedJSObject?: Window & { TYRANO?: TyranoNamespace };
    }
}
