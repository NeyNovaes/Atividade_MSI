export type Listener<T> = (payload: T) => void;

/**
 * Barramento de eventos tipado (padrão Observer).
 * Um ouvinte com erro não impede os demais de receberem o evento.
 */
export class EventBus<Events extends object> {
  private readonly listeners = new Map<keyof Events, Set<Listener<never>>>();

  on<K extends keyof Events>(type: K, fn: Listener<Events[K]>): () => void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(fn as Listener<never>);
    return () => set.delete(fn as Listener<never>);
  }

  emit<K extends keyof Events>(type: K, payload: Events[K]): void {
    const set = this.listeners.get(type);
    if (!set) return;
    for (const fn of set) {
      try {
        (fn as Listener<Events[K]>)(payload);
      } catch (error) {
        console.error(`[EventBus] ouvinte de "${String(type)}" falhou:`, error);
      }
    }
  }
}
