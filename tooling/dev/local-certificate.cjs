'use strict';
const {randomBytes} = require('node:crypto');
const forge = require('node-forge');

/** Local test and LAN certificates are generated per installation or process. */
function createLocalCertificate({name, days, authority = false}) {
  const {pki} = forge;
  const keys = pki.rsa.generateKeyPair(2048);
  const certificate = pki.createCertificate();
  certificate.publicKey = keys.publicKey;
  certificate.serialNumber = '01' + randomBytes(16).toString('hex');
  certificate.validity.notBefore = new Date(Date.now() - 300000);
  certificate.validity.notAfter = new Date(Date.now() + days * 86400000);
  const subject = [{name: 'commonName', value: name}];
  certificate.setSubject(subject);
  certificate.setIssuer(subject);
  certificate.setExtensions(authority ? [
    {name: 'basicConstraints', cA: true},
    {name: 'keyUsage', keyCertSign: true, cRLSign: true}
  ] : [
    {name: 'basicConstraints', cA: false},
    {name: 'keyUsage', digitalSignature: true, keyEncipherment: true},
    {name: 'extKeyUsage', serverAuth: true},
    {name: 'subjectAltName', altNames: [{type: 2, value: 'localhost'}, {type: 7, ip: '127.0.0.1'}]}
  ]);
  certificate.sign(keys.privateKey, forge.md.sha256.create());
  return {cert: pki.certificateToPem(certificate), key: pki.privateKeyToPem(keys.privateKey)};
}

module.exports = {createLocalCertificate};
