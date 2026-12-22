// Helper caching untuk lazy-load komponen Svelte 5 via dynamic import()
// Menjamin setiap chunk hanya diunduh dan diparse satu kali sepanjang sesi aplikasi.

export type LazyLoader<T = any> = () => Promise<{ default: T }>;

const componentCache = new Map<string, any>();
const promiseCache = new Map<string, Promise<any>>();

/**
 * Mengembalikan komponen jika sudah tersimpan di cache memori, atau `null`.
 */
export function getCachedComponent<T = any>(key: string): T | null {
  return (componentCache.get(key) as T) ?? null;
}

/**
 * Memuat komponen sekali saja dan menyimpan hasilnya di cache memori.
 */
export function loadLazyComponent<T = any>(key: string, loader: LazyLoader<T>): Promise<T> {
  const existing = componentCache.get(key);
  if (existing) {
    return Promise.resolve(existing as T);
  }

  let pending = promiseCache.get(key);
  if (!pending) {
    pending = loader()
      .then((mod) => {
        const comp = mod.default;
        componentCache.set(key, comp);
        return comp;
      })
      .finally(() => {
        promiseCache.delete(key);
      });
    promiseCache.set(key, pending);
  }

  return pending as Promise<T>;
}
