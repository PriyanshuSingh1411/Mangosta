import "server-only";

// Remembers what the shop pages read from the database for a few seconds,
// so 500 visitors in the same moment cause one database read, not 500.
//
// Only for showing things (products, settings, reviews). Never use it to
// place an order, change stock or in the admin panel: those need the live
// value and read the database directly.

const FRESH_MS = 10_000;
/** While the database can't be reached, show the last value this long. */
const FALLBACK_MS = 5 * 60_000;
const MAX_ENTRIES = 500;

type Entry = { value: unknown; at: number; loading: Promise<unknown> | null };

// On `global` because each page is bundled separately but shares a server.
const store = global as typeof globalThis & { _shortCache?: Map<string, Entry> };
const entries = (store._shortCache ??= new Map<string, Entry>());

/** The value of `load()`, at most 10 seconds old. Don't modify the result. */
export async function remember<T>(key: string, load: () => Promise<T>): Promise<T> {
  const entry = entries.get(key);
  if (entry && entry.at > 0 && Date.now() - entry.at < FRESH_MS) return entry.value as T;
  // Someone is already loading it: wait for the same answer.
  if (entry?.loading) return entry.loading as Promise<T>;

  const loading = load().then(
    (value) => {
      entries.set(key, { value, at: Date.now(), loading: null });
      if (entries.size > MAX_ENTRIES) entries.delete(entries.keys().next().value!);
      return value;
    },
    (error) => {
      if (entry && entry.at > 0 && Date.now() - entry.at < FALLBACK_MS) {
        console.error(`[short cache] Could not refresh "${key}", showing the last value.`, error);
        entries.set(key, { ...entry, loading: null }); // the next request tries again
        return entry.value as T;
      }
      entries.delete(key);
      throw error;
    }
  );
  entries.set(key, { value: entry?.value, at: entry?.at ?? 0, loading });
  return loading;
}
