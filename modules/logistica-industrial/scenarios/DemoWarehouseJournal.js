import scanSchema from '../practices/schema/WarehouseScan.cjs';

// IndexedDB serializes read/write transactions across tabs on the public origin.
// A standalone project keeps its own scan history on this device.
export function publicDemoWarehouseScans(event, scope = 'vr-robot-dispatch', actor = 'Visitante') {
  return new Promise((resolve, reject) => {
    const entry = event === undefined ? null : scanSchema.normalizeScan(event);
    const open = indexedDB.open('smarttwin.public-demo.warehouse', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('journal');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('journal', entry ? 'readwrite' : 'readonly');
      const journal = tx.objectStore('journal');
      const read = journal.get(scope);
      let result, failure;
      read.onsuccess = () => {
        const scans = read.result || [];
        if (!entry) { result = {scans, previous:[]}; return; }
        const found = scans.find(row => row.eventId === entry.eventId);
        if (found && JSON.stringify(scanSchema.normalizeScan(found)) !== JSON.stringify(entry)) {
          failure = Error('El identificador de lectura ya corresponde a otro registro.');
          tx.abort();
          return;
        }
        const scan = found || {...entry, savedAt:Date.now(), actor};
        if (!found) {
          scans.push(scan);
          journal.put(scans.slice(-scanSchema.HISTORY_LIMIT), scope);
        }
        result = {recorded:true, scan};
      };
      tx.oncomplete = () => { db.close(); resolve(result); };
      tx.onabort = () => { db.close(); reject(failure || tx.error || Error('No se pudo guardar el registro de esta demostración.')); };
    };
  });
}
