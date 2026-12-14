// Immutable document store with snapshot history. No timers: gesture boundaries are explicit,
// so a slider drag is one undo step and the module stays free of Date/DOM.

export function createStore(initial, { limit = 200 } = {}) {
  let state = initial;
  let past = [];
  let future = [];
  let gesture = null;
  const listeners = new Set();

  const emit = () => listeners.forEach((fn) => fn(state));

  return {
    get: () => state,

    /** fn(state) -> next state (must not mutate). `gesture` coalesces consecutive edits. */
    update(fn, { gesture: g = null, history = true } = {}) {
      const next = fn(state);
      if (next === state) return;
      if (history) {
        if (!(g && g === gesture)) {
          past.push(state);
          if (past.length > limit) past.shift();
        }
        future = [];
        gesture = g;
      }
      state = next;
      emit();
    },

    endGesture() { gesture = null; },

    undo() {
      if (!past.length) return;
      future.push(state);
      state = past.pop();
      gesture = null;
      emit();
    },

    redo() {
      if (!future.length) return;
      past.push(state);
      state = future.pop();
      gesture = null;
      emit();
    },

    /** Replace state and clear history (new project, import). */
    reset(next) {
      state = next;
      past = [];
      future = [];
      gesture = null;
      emit();
    },

    canUndo: () => past.length > 0,
    canRedo: () => future.length > 0,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  };
}

export function deepFreeze(obj) {
  if (obj && typeof obj === 'object' && !Object.isFrozen(obj)) {
    Object.freeze(obj);
    for (const k of Object.keys(obj)) deepFreeze(obj[k]);
  }
  return obj;
}
