'use strict';

// The dock is an authored object. Its handheld reader is mounted by the WMS
// runtime, so saving a project never serializes a duplicate of the tool.
const type = 'warehouseScanner';
const dimensions = [.24, .02, .18];
const color = '#25565b';

function addDock(document, roomId, position) {
  const dock = document.addPrimitive(roomId, 'box', color);
  document.setProperty(dock, 'name', 'Base del lector WMS');
  document.setTransform(dock, {scale: dimensions.slice(), ...(position ? {position} : {})});
  document.setBehaviors(dock, [{type, enabled: true}]);
  return dock;
}

module.exports = {type, dimensions, color, addDock};
