// The render worker for a dev server that moves the viewer's modules (Vite's dependency optimizer): the worker file does
// not move with them, but this module does, and it knows its own address. The page imports it for `url` and starts a
// worker from it; in the worker it loads the render worker from the engine's own chunks (engineClient.js, makeWorker).
export const url = import.meta.url;
if (typeof document === 'undefined' && typeof self !== 'undefined') {
  /** @type {MessageEvent[]} what the page sends before the engine is loaded */
  const early = [];
  self.onmessage = (e) => { early.push(e); };
  import('./engine.worker.js').then(
    () => { for (const e of early) /** @type {any} */ (self).onmessage(e); },
    (err) => setTimeout(() => { throw err; }), // the page's worker.onerror: it renders on the main thread instead
  );
}
