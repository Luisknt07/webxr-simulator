'use strict';
const {createLocalCertificate} = require('../dev/local-certificate.cjs');

let pem;
module.exports = function testTLS() {
  if (!pem) {
    const {cert, key} = createLocalCertificate({name: 'localhost', days: 1});
    pem = Buffer.from(cert + key);
  }
  return pem;
};
