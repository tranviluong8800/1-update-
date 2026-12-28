export interface YouTubeIframeApiWindow<TApi extends { Player?: unknown }> {
  YT?: TApi;
  onYouTubeIframeAPIReady?: (() => void) | null;
}

export interface YouTubeIframeApiScript {
  src: string;
  async: boolean;
  parentNode?: object | null;
  onerror: ((event: Event) => unknown) | null;
  remove(): void;
}

export interface YouTubeIframeApiDocument {
  querySelector(selector: string): YouTubeIframeApiScript | null;
  createElement(tagName: 'script'): YouTubeIframeApiScript;
  head: {
    appendChild(script: YouTubeIframeApiScript): unknown;
  };
}

/**
 * Creates a single-flight YouTube IFrame API loader.
 * Failed attempts are retried a bounded number of times; an exhausted attempt
 * is discarded so a later play request can start a fresh load.
 */
export function createYouTubeIframeApiLoader<TApi extends { Player?: unknown }>(
  timeoutMs = 9000,
  maxAttempts = 1,
) {
  let pendingPromise: Promise<TApi | null> | null = null;

  return function load(
    windowLike: YouTubeIframeApiWindow<TApi>,
    documentLike: YouTubeIframeApiDocument,
  ): Promise<TApi | null> {
    if (windowLike.YT?.Player) return Promise.resolve(windowLike.YT);
    if (pendingPromise) return pendingPromise;

    const attemptLimit = Math.max(1, Math.floor(maxAttempts));
    const retryDelayMs = Math.min(250, Math.max(50, timeoutMs / 10));

    const runSingleAttempt = (): Promise<TApi | null> => new Promise<TApi | null>((resolve) => {
      let settled = false;
      let timeoutId: ReturnType<typeof setTimeout> | null = null;
      let script: YouTubeIframeApiScript | null = null;
      const previousReady = windowLike.onYouTubeIframeAPIReady;

      const restoreReadyHandler = () => {
        if (windowLike.onYouTubeIframeAPIReady === handleReady) {
          windowLike.onYouTubeIframeAPIReady = previousReady;
        }
      };

      const finish = (api: TApi | null) => {
        if (settled) return;
        settled = true;
        if (timeoutId !== null) clearTimeout(timeoutId);
        resolve(api);
      };

      const handleReady = () => {
        try {
          previousReady?.();
        } catch {
          // A third-party ready callback must not block our loader.
        }
        const api = windowLike.YT?.Player ? windowLike.YT : null;
        restoreReadyHandler();
        finish(api);
      };

      windowLike.onYouTubeIframeAPIReady = handleReady;
      timeoutId = setTimeout(() => {
        const api = windowLike.YT?.Player ? windowLike.YT : null;
        // Always restore the previous global callback when this attempt settles,
        // including the fallback case where YT.Player appeared without our ready event.
        restoreReadyHandler();
        if (!api) {
          // Remove a script which never completed so a later attempt can retry.
          try { script?.remove(); } catch { /* Ignore a detached script. */ }
        }
        finish(api);
      }, Math.max(1, timeoutMs));

      try {
        script = documentLike.querySelector('script[src*="youtube.com/iframe_api"]');
        if (!script) {
          script = documentLike.createElement('script');
          script.src = 'https://www.youtube.com/iframe_api';
          script.async = true;
        }
        script.onerror = () => {
          try { script?.remove(); } catch { /* Ignore a detached script. */ }
          restoreReadyHandler();
          finish(null);
        };
        if (!script.parentNode) {
          documentLike.head.appendChild(script);
        }
      } catch {
        try { script?.remove(); } catch { /* Ignore setup cleanup failures. */ }
        restoreReadyHandler();
        finish(null);
      }
    });

    let attempt!: Promise<TApi | null>;
    attempt = (async () => {
      for (let index = 0; index < attemptLimit; index += 1) {
        const api = await runSingleAttempt();
        if (api?.Player) return api;
        if (index + 1 < attemptLimit) {
          await new Promise<void>((resolve) => setTimeout(resolve, retryDelayMs));
        }
      }
      return null;
    })();

    pendingPromise = attempt;
    void attempt.then((api) => {
      if (!api && pendingPromise === attempt) pendingPromise = null;
    });
    return attempt;
  };
}
