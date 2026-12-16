/* Public deployment configuration only. Never put credentials or private
 * project documents here. An authenticated backend can be hosted separately. */
window.SMARTTWIN_PUBLIC_VIEWER_CONFIG = Object.freeze(Object.assign({
  sceneURL: 'projects/smarttwin/scenes/vr-robot-dispatch.json?v=b9710d11a134037d',
  previewVersion: 'e2438c016b138cf2',
  backendAvailable: false,
  apiOrigin: '',
  workspaceURL: ''
}, window.SMARTTWIN_PUBLIC_VIEWER_CONFIG || {}));
