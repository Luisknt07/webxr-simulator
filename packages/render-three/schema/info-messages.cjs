'use strict';

const styles = [
  {value: 'information', label: 'Información', symbol: 'i', backgroundColor: '#142732', accentColor: '#68ddd0'},
  {value: 'guide', label: 'Instrucciones', symbol: '→', backgroundColor: '#142543', accentColor: '#86bdff'},
  {value: 'welcome', label: 'Bienvenida', symbol: '✦', backgroundColor: '#242341', accentColor: '#c3b1ff'},
  {value: 'warning', label: 'Precaución', symbol: '!', backgroundColor: '#30251b', accentColor: '#ffd082'},
  {value: 'success', label: 'Confirmación', symbol: '✓', backgroundColor: '#1b3029', accentColor: '#8be3aa'}
];

function style(config) {
  const preset = styles.find(option => option.value === config.messageType) || styles[0];
  return {
    ...preset,
    backgroundColor: config.backgroundColor || preset.backgroundColor,
    accentColor: config.accentColor || preset.accentColor,
    color: config.color || '#ffffff',
    backgroundOpacity: config.backgroundOpacity ?? .94
  };
}

// Old overrides keep the presentation and style of their original scene object
// until a user explicitly changes those fields. The merge is presentation-only.
function resolve(object, config) {
  const original = object.userData.editorDefaultBehaviors?.find(value => value.type === 'info');
  return original && original !== config ? {...original, ...config} : config;
}

module.exports = {styles, style, resolve};
