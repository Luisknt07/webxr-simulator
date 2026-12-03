'use strict';

// Both providers issue secret keys with one of these prefixes and a hexadecimal payload.
// Check bytes directly so a binary resource or source map gets the same check as JavaScript.
function assertPublicBytes(bytes) {
  const content = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
  for (const prefix of ['sk-', 'sk_']) {
    let at = content.indexOf(prefix);
    while (at !== -1) {
      const start = at + prefix.length;
      if (start + 32 <= content.length && /^[a-f0-9]{32}$/i.test(content.toString('latin1', start, start + 32))) {
        throw Object.assign(new Error('Publicación cancelada. Se detectó una posible clave de proveedor en el contenido.'), {code: 'public_credential'});
      }
      at = content.indexOf(prefix, start);
    }
  }
}

module.exports = {assertPublicBytes};
