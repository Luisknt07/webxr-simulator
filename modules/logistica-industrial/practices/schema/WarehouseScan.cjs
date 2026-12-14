'use strict';

const HISTORY_LIMIT = 128;

function normalizeScan(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error('La lectura debe contener sus observaciones.');
  const event = {};
  for (const [key, max] of Object.entries({eventId:72, code:96, sku:128, place:180, quality:48, lot:180})) {
    if (typeof data[key] !== 'string' || data[key].length > max || /[\x00-\x1f]/.test(data[key])) throw Error('Campo de lectura no válido.');
    event[key] = data[key];
  }
  if (!/^[a-zA-Z0-9-]{8,72}$/.test(event.eventId) || !/^[A-Z0-9. $/+%-]{1,96}$/.test(event.code) ||
      !event.sku || !event.place || !Number.isFinite(data.time) || data.time < 0 || !Number.isFinite(data.units) || data.units < 0) {
    throw Error('Identidad o cantidad de lectura no válida.');
  }
  event.time = data.time;
  event.units = data.units;
  if (data.demoAttempt !== undefined) {
    if (typeof data.demoAttempt !== 'string' || !/^[a-zA-Z0-9-]{8,72}$/.test(data.demoAttempt)) throw Error('Identificador de misión no válido.');
    event.demoAttempt = data.demoAttempt;
    if (data.traceId !== undefined) {
      if (typeof data.traceId !== 'string' || !/^[a-zA-Z0-9_:/.-]{1,128}$/.test(data.traceId)) throw Error('Identificador de carga no válido.');
      event.traceId = data.traceId;
    }
  }
  return event;
}
module.exports = {HISTORY_LIMIT, normalizeScan};
