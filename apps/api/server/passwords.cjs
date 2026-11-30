'use strict';

const {randomBytes, scrypt, timingSafeEqual} = require('node:crypto');
const {promisify} = require('node:util');

const derive = promisify(scrypt);
const maxmem = 64 * 1024 * 1024;
const current = {N: 32768, r: 8, p: 3, maxmem};
const legacy = {N: 16384, r: 8, p: 1, maxmem};
const marker = 's2:';
const hexDigest = /^[a-f0-9]{128}$/;

async function encodePassword(password) {
  const salt = randomBytes(32).toString('hex');
  const key = await derive(password, salt, 64, current);
  return {salt, passwordHash: marker + key.toString('hex')};
}

async function verifyPassword(password, row) {
  const stored = row?.password_hash || '';
  if (hexDigest.test(stored)) {
    const candidate = await derive(password, row.salt, 64, legacy);
    const replacement = await encodePassword(password);
    const matches = timingSafeEqual(candidate, Buffer.from(stored, 'hex'));
    return {matches, replacement: matches ? replacement : null};
  }

  const expected = stored.slice(marker.length);
  const valid = stored.startsWith(marker) && hexDigest.test(expected);
  const candidate = await derive(password, valid ? row.salt : 'unknown-user-constant-cost', 64, current);
  return {matches: valid && timingSafeEqual(candidate, Buffer.from(expected, 'hex')), replacement: null};
}

module.exports = {encodePassword, verifyPassword};
