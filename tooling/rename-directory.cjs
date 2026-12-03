'use strict';

const fs = require('node:fs');
const retryDelays = [100, 250, 500, 1000];
const lockErrors = new Set(['EPERM', 'EACCES', 'EBUSY']);

// Build and library CLIs publish a complete staging directory in one rename.
function renameDirectorySync(source, destination) {
  for (let attempt = 0; ; attempt++) {
    if (fs.lstatSync(destination, {throwIfNoEntry: false})) {
      throw Object.assign(new Error('The destination directory already exists.'), {code: 'EEXIST'});
    }
    try {
      fs.renameSync(source, destination);
      return;
    } catch (error) {
      if (process.platform !== 'win32' || !lockErrors.has(error.code) || attempt === retryDelays.length) throw error;
      // Indexers and virus scanners can briefly hold a file inside the directory.
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, retryDelays[attempt]);
    }
  }
}

module.exports = {renameDirectorySync};
