// When several callers ask for the same thing at the same moment, only the first one does the work and
// the others wait for its answer. Nothing is kept once the work ends: remembering answers is the job of
// each caller's own cache.
//
// Share finished values only, never a fetch Response: its body can be read just once.

export interface SingleFlight<T> {
  /** Runs `work`, or joins the run already under way for `key`. A failure reaches everyone waiting. */
  run(key: string, work: () => Promise<T>): Promise<T>;
  /** How many different keys are being worked on now. */
  size(): number;
}

export function createSingleFlight<T>(): SingleFlight<T> {
  const inFlight = new Map<string, Promise<T>>();
  return {
    run(key, work) {
      const current = inFlight.get(key);
      if (current) return current;
      // The async wrapper turns a synchronous throw into a rejection, so the entry is always cleared.
      const started = (async () => work())().finally(() => {
        if (inFlight.get(key) === started) inFlight.delete(key);
      });
      inFlight.set(key, started);
      return started;
    },
    size: () => inFlight.size,
  };
}
