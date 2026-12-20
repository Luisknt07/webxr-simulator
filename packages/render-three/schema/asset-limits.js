'use strict';

// Browser preflight default; /api/health reports the configured server limit.
const MAX_ASSET_BYTES = 256 * 1024 * 1024;

const AUDIO = Object.freeze({
  extensions:Object.freeze(['ogg', 'mp3', 'wav', 'm4a', 'aac', 'flac']),
  maxBytes:24 * 1024 * 1024, maxDecoded:64 * 1024 * 1024, maxSeconds:180, maxTracks:4
});
const CLOUD_EXTENSIONS=Object.freeze(['ply','las','laz','sog']);
const isPanorama=name=>/\.(?:jpe?g|png|webp)$/i.test(name);
module.exports = {MAX_ASSET_BYTES, AUDIO, CLOUD_EXTENSIONS, isPanorama};
