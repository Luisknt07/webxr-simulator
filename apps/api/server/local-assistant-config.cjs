'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {parseEnv} = require('node:util');
const {configuration} = require('./assistant-providers.cjs');

function localAssistantConfig(dataDir, env = process.env) {
  let source;
  try {
    source = fs.readFileSync(path.join(dataDir, 'local-assistant.env'), 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return configuration({}, env);
    throw error;
  }
  // The file belongs to this installation. Never import it into process.env,
  // client configuration, project exports, or room checkpoints.
  const local = parseEnv(source);
  return configuration({}, {...local, ...env});
}
module.exports = {localAssistantConfig};
