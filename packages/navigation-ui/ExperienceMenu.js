import {createExperienceIcon} from './ExperienceHeader.js';

// Presentation only. Every action remains owned by its scene/account module.
export function decorateMenuAction(control, icon, label) {
  const dom=control.ownerDocument;
  control.classList.add('st-menu-action');
  const copy=dom.createElement('span');copy.className='st-menu-label';copy.textContent=label===undefined?control.textContent:label;
  const arrow=dom.createElement('span');arrow.className='st-menu-arrow';arrow.textContent='›';arrow.setAttribute('aria-hidden','true');
  control.replaceChildren(createExperienceIcon(dom,icon),copy,arrow);return control;
}
export function setMenuActionLabel(control,label) {
  const copy=control.querySelector('.st-menu-label')||control;if(copy.textContent!==label)copy.textContent=label;
}
export function menuSection(parent,label) {
  const section=parent.ownerDocument.createElement('section');section.className='st-menu-section';section.setAttribute('aria-label',label);
  const title=parent.ownerDocument.createElement('h3');title.className='st-menu-section-title';title.textContent=label;section.appendChild(title);parent.appendChild(section);return section;
}
export function menuAction(parent,{label,icon,action,id,pressed}={}) {
  const control=parent.ownerDocument.createElement('button');control.type='button';if(id)control.dataset.experienceAction=id;
  decorateMenuAction(control,icon,label);if(pressed!==undefined)control.setAttribute('aria-pressed',String(pressed));control.addEventListener('click',action);parent.appendChild(control);return control;
}
export function mountTourShortcuts({document:dom,actions,onInteract}={}) {
  const root=dom.createElement('nav');root.className='st-tour-shortcuts';root.setAttribute('aria-label','Herramientas del recorrido');
  const listeners=[];
  for(const type of ['pointerdown','pointerup','click','keydown','keyup']){const handler=event=>{event.stopPropagation();if(onInteract&&['pointerdown','keydown'].includes(type))onInteract();};root.addEventListener(type,handler);listeners.push(()=>root.removeEventListener(type,handler));}
  const states=[];
  for(const {id,label,icon,action,getState,shortcut} of actions){const control=dom.createElement('button');control.type='button';control.dataset.tourTool=id;control.setAttribute('aria-label',label);if(shortcut)control.setAttribute('aria-keyshortcuts',shortcut);control.title=label;control.appendChild(createExperienceIcon(dom,icon));const text=dom.createElement('span');text.textContent=label;control.appendChild(text);control.addEventListener('click',action);root.appendChild(control);if(getState)states.push({control,getState,last:''});}
  const update=()=>{for(const row of states){const state=row.getState(),key=JSON.stringify(state);if(row.last===key)continue;row.last=key;row.control.disabled=!!state.disabled;if(state.hidden!==undefined)row.control.hidden=Boolean(state.hidden);if(state.pressed!==undefined)row.control.setAttribute('aria-pressed',String(state.pressed));row.control.title=state.title||row.control.getAttribute('aria-label');}};
  // Keep the walking area clear on phones. The existing tools and their
  // state stay mounted when the second row is folded away.
  const more=dom.createElement('button'),caption=dom.createElement('span');
  more.type='button';more.className='st-tour-more';
  more.appendChild(createExperienceIcon(dom,'menu'));more.appendChild(caption);root.appendChild(more);
  const expand=value=>{
    root.dataset.more=String(value);
    more.setAttribute('aria-expanded',String(value));
    more.setAttribute('aria-label',value?'Ocultar herramientas adicionales':'Más herramientas');
    caption.textContent=value?'Menos':'Más';
  };
  expand(false);
  more.addEventListener('click',()=>expand(root.dataset.more!=='true'));
  const close=event=>{if(root.dataset.more==='true'&&!more.contains(event.target))expand(false);};
  const escape=event=>{if(event.key==='Escape'&&root.dataset.more==='true'){expand(false);more.focus();}};
  root.addEventListener('click',close);
  root.addEventListener('keydown',escape);
  const outside=event=>{if(!root.contains(event.target))close(event);};
  dom.addEventListener('pointerdown',outside,true);
  listeners.push(()=>dom.removeEventListener('pointerdown',outside,true));
  dom.body.appendChild(root);update();return{root,update,dispose(){listeners.forEach(off=>off());root.remove();}};
}
