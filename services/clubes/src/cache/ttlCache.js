// Caché en memoria del proceso con caducidad por entrada y tamaño máximo: al llenarse, sale la
// que lleva más tiempo sin usarse. Se pierde al reiniciar y no se comparte entre réplicas
// (decisión del 2026-12-16 en docs/clubes/README.md).
class TtlCache {
  constructor({ maxEntries }) {
    this.maxEntries = maxEntries;
    this.entries = new Map();
  }

  // Devuelve undefined si no está o ha caducado; así se puede guardar null como valor.
  get(key) {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    this.entries.delete(key);
    if (entry.expiresAt <= Date.now()) return undefined;
    this.entries.set(key, entry); // el Map guarda el orden de inserción: pasa a ser la más reciente
    return entry.value;
  }

  set(key, value, ttlMs) {
    this.entries.delete(key);
    this.entries.set(key, { value, expiresAt: Date.now() + ttlMs });
    if (this.entries.size > this.maxEntries) this.entries.delete(this.entries.keys().next().value);
  }

  clear() {
    this.entries.clear();
  }
}

module.exports = TtlCache;
