// Names must survive creation, exchange, a Linux build and a Windows checkout.
const reserved = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;
export function packageFolder(name) {
  return typeof name === 'string' && /^[a-z][a-z0-9-]{0,59}$/.test(name) && !reserved.test(name);
}
export function projectFolder(name) {
  return packageFolder(name) && name.length <= 40;
}
export function functionFolder(value) {
  return typeof value === 'string' && value.startsWith('functions/') && packageFolder(value.slice('functions/'.length));
}
export function portableFile(value) {
  return typeof value === 'string' && value.length <= 400 && value.split('/').every(part =>
    /^[-A-Za-z0-9._ ]{1,120}$/.test(part) && !part.startsWith('.') && !/[. ]$/.test(part) &&
    !reserved.test(part) && !['node_modules', 'private'].includes(part.toLowerCase()));
}
