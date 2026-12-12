// Cache of node:sqlite prepared statements, one map per connection.
//
// Hot paths call db.prepare(sql) on every read or write. Compiling the same
// SQL each time is wasted work. The cache is keyed by the SQL text and lives
// only as long as that DatabaseSync is open: close() drops it, so a later
// connection cannot be handed a statement whose database is already closed.
//
// A StatementSync has a single cursor. Re-entering the same statement while
// iterate() is in progress raises "column index out of range". While a cached
// statement is iterating, prepare() compiles a fresh one for the inner call.

const caches = new WeakMap();

// Some SQL is built at run time (IN lists of variable length, column names): the
// number of distinct texts is bounded in practice but not by construction. Keep the
// most recently used statements only.
export const STATEMENT_CACHE_MAX = 500;

function trackIterate(slot, inner) {
  slot.busy += 1;
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    slot.busy -= 1;
  };
  return {
    next() {
      try {
        const step = inner.next();
        if (step.done) release();
        return step;
      } catch (error) {
        release();
        throw error;
      }
    },
    return(value) {
      release();
      return typeof inner.return === "function" ? inner.return(value) : { done: true, value };
    },
    throw(error) {
      release();
      if (typeof inner.throw === "function") return inner.throw(error);
      throw error;
    },
    [Symbol.iterator]() {
      return this;
    },
  };
}

function expose(slot) {
  return new Proxy(slot.stmt, {
    get(target, prop, receiver) {
      if (prop === "iterate") return (...args) => trackIterate(slot, target.iterate(...args));
      const value = Reflect.get(target, prop, receiver);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

/** Cache prepare() on this connection. A second call does not wrap it again. */
export function cachePreparedStatements(database, { max = STATEMENT_CACHE_MAX } = {}) {
  if (!database || typeof database.prepare !== "function" || typeof database.close !== "function") {
    throw new TypeError("cachePreparedStatements attend une connexion SQLite.");
  }
  if (caches.has(database)) return database;
  const slots = new Map();
  const originalPrepare = database.prepare.bind(database);
  const originalClose = database.close.bind(database);
  caches.set(database, slots);

  database.prepare = function prepare(sql) {
    if (database.isOpen === false) {
      slots.clear();
      caches.delete(database);
      return originalPrepare(sql);
    }
    const key = String(sql);
    let slot = slots.get(key);
    if (slot) {
      slots.delete(key); // le plus récemment utilisé passe en dernier
      slots.set(key, slot);
    } else {
      slot = { stmt: originalPrepare(sql), busy: 0, proxy: null };
      slot.proxy = expose(slot);
      slots.set(key, slot);
      if (slots.size > max) slots.delete(slots.keys().next().value); // un itérateur en cours garde sa référence
    }
    if (slot.busy > 0) return originalPrepare(sql);
    return slot.proxy;
  };

  database.close = function close(...args) {
    slots.clear();
    caches.delete(database);
    return originalClose(...args);
  };

  return database;
}
