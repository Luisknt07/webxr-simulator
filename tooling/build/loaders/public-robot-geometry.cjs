'use strict';
const fs = require('node:fs');
const path = require('node:path');
const robots = require('../../../modules/logistica-industrial/functions/robots/schema/robots.js');

// The guest viewer opens one immutable snapshot. Select complete, original
// meshes using the same normalized configuration as the simulation.
function selectGeometry(snapshot, source) {
  const levels = new Set();
  for (const room of Object.values(snapshot.project.document.rooms)) {
    for (const record of [...room.additions, ...Object.values(room.overrides || {})]) {
      for (const behavior of record.behaviors || []) {
        if (behavior.type !== 'robot') continue;
        const config = robots.normalize(behavior);
        if (robots.visualModel(config) !== 'reference-pilot') continue;
        if (!source.lods[config.detail]?.length) throw Error('Missing robot geometry: ' + config.detail);
        levels.add(config.detail);
      }
    }
  }
  const lods = Object.fromEntries([...levels].map(level => [level, source.lods[level]]));
  return {...source, lods};
}

module.exports = function publicGeometry(input) {
  const scene = path.join(this.rootContext, 'projects/smarttwin/scenes/vr-robot-dispatch.json');
  this.addDependency(scene);
  return JSON.stringify(selectGeometry(JSON.parse(fs.readFileSync(scene, 'utf8')), JSON.parse(input)));
};
module.exports.selectGeometry = selectGeometry;
