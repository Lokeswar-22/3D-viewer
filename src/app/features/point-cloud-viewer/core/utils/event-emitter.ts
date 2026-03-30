/**
 * Typed synchronous event emitter. No Angular or RxJS dependency.
 */

type Listener<T> = (data: T) => void;

export class TypedEventEmitter<TEvents extends Record<string, unknown>> {
  private readonly _listeners = new Map<keyof TEvents, Set<Listener<never>>>();

  /**
   * Subscribe to an event. Returns an unsubscribe function.
   */
  on<K extends keyof TEvents>(
    event: K,
    listener: Listener<TEvents[K]>,
  ): () => void {
    let set = this._listeners.get(event);
    if (!set) {
      set = new Set();
      this._listeners.set(event, set);
    }
    set.add(listener as Listener<never>);
    return () => this.off(event, listener);
  }

  /**
   * Remove a specific listener for an event.
   */
  off<K extends keyof TEvents>(
    event: K,
    listener: Listener<TEvents[K]>,
  ): void {
    const set = this._listeners.get(event);
    if (set) {
      set.delete(listener as Listener<never>);
      if (set.size === 0) {
        this._listeners.delete(event);
      }
    }
  }

  /**
   * Emit an event synchronously. All registered listeners are called in insertion order.
   */
  emit<K extends keyof TEvents>(event: K, data: TEvents[K]): void {
    const set = this._listeners.get(event);
    if (set) {
      // Iterate over a snapshot to allow listeners to remove themselves.
      for (const listener of [...set]) {
        (listener as Listener<TEvents[K]>)(data);
      }
    }
  }

  /**
   * Remove all listeners for all events.
   */
  removeAllListeners(): void {
    this._listeners.clear();
  }
}
