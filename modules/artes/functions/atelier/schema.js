import {activities} from './ui.js';
export function activity(input) {
  const selected=activities.find(item=>item.id===input?.id);
  if (!selected) throw Error('La actividad de arte no existe.');
  return selected;
}
export function validateActivity(input) {activity(input);return true;}
