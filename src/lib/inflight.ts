/** Share one in-flight promise so interval + event callers cannot double-fetch. */
export function createInFlightCoalescer<T>() {
  let inflight: Promise<T> | null = null;
  return (run: () => Promise<T>): Promise<T> => {
    if (inflight) return inflight;
    inflight = run().finally(() => {
      inflight = null;
    });
    return inflight;
  };
}

/** Ignore a second submit while the first is still running. */
export function createSubmitGuard() {
  let busy = false;
  return {
    tryEnter(): boolean {
      if (busy) return false;
      busy = true;
      return true;
    },
    leave(): void {
      busy = false;
    },
    get inFlight(): boolean {
      return busy;
    },
  };
}
