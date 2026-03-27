/**
 * Injected into the page context (not a content script).
 * Has direct access to window.TYRANO but no browser extension APIs.
 * Communicates with the content script via window.postMessage.
 */
(function () {
    const SRC_OUT = '__tyranodebug'; // injected → content
    const SRC_CMD = '__tyranodebug_cmd'; // content → injected

    let stepMode = false;
    // When true, the next nextOrder call proceeds instead of pausing.
    // Reset to false immediately after use.
    let stepAllowed = false;

    function postOut(data: Record<string, unknown>) {
        window.postMessage({ source: SRC_OUT, ...data }, '*');
    }

    function getKag(): any {
        return (window as any).TYRANO?.kag;
    }

    function install(): boolean {
        const kag = getKag();
        // Wait until ftag exists AND ftag.kag has been set by init_game
        if (!kag?.ftag?.nextOrder) return false;
        if (!kag.ftag.kag) return false;

        // Store without bind so we forward the original 'this' (the ftag instance)
        // when calling original.call(this) inside the wrapper.
        const ogKagNextOrder: (this: unknown) => void = kag.ftag.nextOrder;

        kag.ftag.nextOrder = function (this: unknown) {
            if (stepMode && !stepAllowed) {
                // Paused — halt the execution chain
                (window as any).__tyranodebug_stepping = true;
                postOut({ type: 'STEP_PAUSED' });
                return;
            }
            stepAllowed = false;
            (window as any).__tyranodebug_stepping = stepMode;
            ogKagNextOrder.call(this);
        };

        /*
        // Debugging of the call stack to understand so I could fix drop to frame.
        type Stack = {
            index : number;
            storage:  string;
            auto_next: boolean;
            caller : any,
        };
        const myStack:Stack[] = [];
        const ogKag_tag_call: (this: unknown, pm: any) => void = kag.tag.call.start;
        kag.tag.call.start = function(this: any, pm: any) {

            console.info("doing call start", this, pm);

            myStack.push(
                {
                    index : this.kag.ftag.current_order_index as number,
                    storage:  this.kag.stat.current_scenario as string,
                    auto_next: pm.auto_next as boolean,
                    caller : pm,
                }
            );

            const stackTrace = [];
            for(let i = 0; i < myStack.length; i++){
                const stck = myStack[i];
                stackTrace.push(`frame ${stck.storage} ${stck.index} calls to ${stck.caller.target}`);
            }
            console.info(stackTrace.join("\n"));
            ogKag_tag_call.call(this, pm);
        };
        */

        window.addEventListener('message', (e: MessageEvent) => {
            if (e.source !== window || e.data?.source !== SRC_CMD) return;
            handleCommand(e.data);
        });

        (window as any).__tyranodebug_installed = true;
        postOut({ type: 'INSTALLED' });
        return true;
    }

    function handleCommand(data: any) {
        const kag = getKag();
        if (!kag) return;

        switch (data.type as string) {
            case 'STEP': {
                if (!stepMode) {
                    // Enter step mode then execute one step
                    stepMode = true;
                }
                stepAllowed = true;
                (window as any).__tyranodebug_stepping = false;
                kag.ftag.nextOrder();
                break;
            }
            case 'PAUSE': {
                stepMode = true;
                (window as any).__tyranodebug_stepping = true;
                // The execution chain will halt on the next nextOrder call.
                // If the game is waiting on [s] or [l], nothing happens until
                // the player interacts — which is fine.
                postOut({ type: 'STEP_PAUSED' });
                break;
            }
            case 'RESUME': {
                stepMode = false;
                stepAllowed = true;
                (window as any).__tyranodebug_stepping = false;
                // Re-kick the execution chain (it was halted by our wrapper)
                kag.ftag.nextOrder();
                break;
            }
            case 'DROP_FRAME': {
                const frameIndex = data.frameIndex as number;
                const stack: any[] = kag.stat?.stack?.call;
                console.info('got stack: ', stack);
                if (!Array.isArray(stack) || frameIndex < 0 || frameIndex >= stack.length) return;

                const frame = stack[frameIndex];

                // Remove this frame and all frames above it (more recent calls)
                kag.stat.stack.call = stack.slice(0, frameIndex);

                // Jump to the return address stored in the frame - 1.
                // nextOrderWithIndex(index, storage) sets current_order_index=index,
                // then calls nextOrder() which increments to index+1 and executes
                // array_tag[index+1], this will be the [call] method again.
                stepMode = false;
                stepAllowed = false;
                (window as any).__tyranodebug_stepping = false;
                kag.ftag.nextOrderWithIndex(frame.index - 1, frame.storage);
                break;
            }
        }
    }

    // Try to install immediately; if TYRANO isn't ready yet, poll.
    if (!install()) {
        const interval = setInterval(() => {
            if (install()) clearInterval(interval);
        }, 500);
    }
})();
