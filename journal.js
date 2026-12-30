// Two browser stores: signed transactions waiting for confirmation, and the
// encrypted keys of unfinished swaps.
async function useStore(name, store, mode, fn) {
  const db = await new Promise((resolve, reject) => {
    const req = indexedDB.open(name, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(store)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(store, mode)
      const result = fn(tx.objectStore(store))
      tx.oncomplete = () => resolve(result.result)
      tx.onabort = () => reject(tx.error)
    })
  } finally {
    db.close()
  }
}
const signed = (mode, fn) =>
  useStore('veil-signed-v1', 'transactions', mode, fn)
export const stage = (hash, tx) => signed('readwrite', (s) => s.put(tx, hash))
export const retrieve = (hash) => signed('readonly', (s) => s.get(hash))
export const forget = (hash) => signed('readwrite', (s) => s.delete(hash))
const keys = (mode, fn) => useStore('veil-keys-v1', 'keys', mode, fn)
export const keepKeys = (id, value) =>
  keys('readwrite', (s) => s.put(value, id))
export const readKeys = (id) => keys('readonly', (s) => s.get(id))
export const dropKeys = (id) => keys('readwrite', (s) => s.delete(id))
