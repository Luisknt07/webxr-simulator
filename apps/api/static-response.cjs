'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {pipeline} = require('node:stream');
const {createBrotliCompress, createGzip, constants} = require('node:zlib');
const {mediaRange} = require('./media-range.cjs');

const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.wasm': 'application/wasm',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.wav': 'audio/wav', '.ogg': 'audio/ogg',
  '.mp3': 'audio/mpeg', '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.vtt': 'text/vtt; charset=utf-8'
};
const compressible = new Set(['.html', '.js', '.mjs', '.css', '.json', '.svg', '.wasm', '.gltf', '.glb', '.blend', '.vtt']);

function selectEncoding(header = '') {
  const weights = new Map();
  for (const part of header.toLowerCase().split(',')) {
    const match = /^(br|gzip|identity|\*)(?:\s*;\s*q\s*=\s*(0(?:\.\d{0,3})?|1(?:\.0{0,3})?))?$/.exec(part.trim());
    if (match) weights.set(match[1], Number(match[2] ?? 1));
  }
  const weight = name => weights.get(name) ?? weights.get('*') ?? 0;
  const preferred = weight('br') >= weight('gzip') ? 'br' : 'gzip';
  if (weight(preferred) > 0 && weight(preferred) >= (weights.get('identity') ?? 0)) return preferred;
  return (weights.get('identity') ?? (weights.get('*') === 0 ? 0 : 1)) ? 'identity' : null;
}

// Called only after authentication (where applicable) and publication hash
// verification. Dynamic account, configuration and API responses never enter.
function sendStaticFile(req, res, file, privateRoute) {
  const ext = path.extname(file.absolute).toLowerCase();
  const media = ext === '.mp4' || ext === '.webm';
  const negotiate = file.size >= 1024 && compressible.has(ext);
  const encoding = negotiate ? selectEncoding(req.headers['accept-encoding']) : 'identity';
  const vary = [privateRoute && 'Cookie', negotiate && 'Accept-Encoding'].filter(Boolean);
  const headers = {
    'Content-Type': types[ext] || 'application/octet-stream',
    'Cache-Control': privateRoute ? 'private, no-store' : 'public, max-age=0, must-revalidate',
    ...(vary.length ? {Vary: vary.join(', ')} : {})
  };
  if (!encoding) {
    res.writeHead(406, {...headers, 'Content-Length': 0});
    return res.end();
  }
  const tag = '"' + file.sha256 + '"';
  // The digest identifies unencoded bytes. Compressed variants share a weak
  // validator, while video byte ranges retain their strong entity tag.
  headers.ETag = encoding === 'identity' ? tag : 'W/' + tag;
  const validators = req.headers['if-none-match'];
  if (!privateRoute && validators && validators.split(',').some(value => {
    const token = value.trim();
    return token === '*' || token === tag || token === 'W/' + tag;
  })) {
    res.writeHead(304, headers);
    return res.end();
  }
  if (encoding === 'identity') headers['Content-Length'] = file.size;
  else headers['Content-Encoding'] = encoding;
  let range;
  if (media) headers['Accept-Ranges'] = 'bytes';
  if (media && req.method === 'GET' && req.headers.range && (!req.headers['if-range'] || req.headers['if-range'] === tag)) {
    range = mediaRange(req.headers.range, file.size);
    if (!range) {
      res.writeHead(416, {...headers, 'Content-Range': 'bytes */' + file.size, 'Content-Length': 0});
      return res.end();
    }
    headers['Content-Range'] = `bytes ${range.start}-${range.end}/${file.size}`;
    headers['Content-Length'] = range.end - range.start + 1;
  }
  res.writeHead(range ? 206 : 200, headers);
  if (req.method === 'HEAD') return res.end();
  const streams = [fs.createReadStream(file.absolute, range)];
  if (encoding === 'br') streams.push(createBrotliCompress({params: {[constants.BROTLI_PARAM_QUALITY]: 4}}));
  if (encoding === 'gzip') streams.push(createGzip({level: 4}));
  pipeline(...streams, res, error => {if (error && !res.destroyed) res.destroy(error);});
}

module.exports = {sendStaticFile, selectEncoding};
