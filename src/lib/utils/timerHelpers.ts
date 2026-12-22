// Helper ringan untuk timer Node/Browser dan listener visibilitas tab/window (`document.hidden`).

export function unrefTimer(timer: unknown): void {
  if (timer && typeof (timer as { unref?: () => void }).unref === 'function') {
    (timer as { unref: () => void }).unref();
  }
}

export interface VisibilityObserver {
  bind(): void;
  unbind(): void;
}

export function createVisibilityObserver(onChange: (hidden: boolean) => void): VisibilityObserver {
  let bound = false;

  const handler = () => {
    if (typeof document === 'undefined') return;
    onChange(Boolean(document.hidden));
  };

  return {
    bind() {
      if (bound || typeof document === 'undefined') return;
      document.addEventListener('visibilitychange', handler);
      bound = true;
    },
    unbind() {
      if (!bound || typeof document === 'undefined') return;
      document.removeEventListener('visibilitychange', handler);
      bound = false;
    },
  };
}
