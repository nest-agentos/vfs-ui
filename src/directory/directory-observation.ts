export interface DirectoryObservation {
    subscribe(invalidate: () => void): () => void;
    isVisible?(): boolean;
    onError?(error: unknown): void;
}

/** Observe a host-owned source only while this view is mounted. */
export function observeDirectory(element: HTMLElement, source: DirectoryObservation, refresh: () => Promise<void>): () => void {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = source.subscribe(() => {
        clearTimeout(timer);
        timer = setTimeout(() => {
            if (source.isVisible?.() === false || !element.isConnected || element.closest('[hidden]')) return;
            void refresh().catch(error => source.onError?.(error));
        }, 30);
    });
    return () => {clearTimeout(timer); stop();};
}
