import {cloneData, plain, fail} from "../../../../packages/contracts/index.js";
export function validateSettings(input) {
  const value = cloneData(input);
  if (!plain(value) || Object.keys(value).length !== 2 || typeof value.label !== 'string' || !value.label.trim() || value.label.length > 160 || typeof value.enabled !== 'boolean') fail('settings_data', 'Provide a label and a boolean enabled setting.');
  return value;
}
