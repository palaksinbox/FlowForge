/**
 * Subscribes to a Server-Sent Events endpoint under /api. The session cookie is sent automatically.
 * Returns a function that closes the stream.
 */
export type StreamHandlers<T> = {
  onMessage: (data: T) => void;
  /** The server said there will be no more changes. */
  onDone?: () => void;
  /** The connection failed. EventSource retries by itself; use this to start a fallback. */
  onError?: () => void;
};

export function openEventStream<T>(path: string, handlers: StreamHandlers<T>): () => void {
  if (typeof EventSource === 'undefined') {
    handlers.onError?.();
    return () => {};
  }

  const source = new EventSource(`/api${path}`, { withCredentials: true });
  source.onmessage = (e) => {
    try {
      handlers.onMessage(JSON.parse(e.data) as T);
    } catch {
      // ignore a malformed frame; the next one carries the full state again
    }
  };
  source.addEventListener('done', () => {
    source.close();
    handlers.onDone?.();
  });
  source.onerror = () => handlers.onError?.();

  return () => source.close();
}
