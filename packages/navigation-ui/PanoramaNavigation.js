import tour from '../project-model/shared/panorama-tour.cjs';

// The same controls drive either a museum room change or the next project photo.
export default class PanoramaNavigation {
  constructor({move,exit,unlock}) {
    this.move=move;
    this.unlock=unlock;
    const root=this.root=document.createElement('nav');
    root.className='st-pano';
    root.setAttribute('aria-label','Recorrido panorámico');
    root.hidden=true;
    for (const type of ['pointerdown','pointerup','mousedown','mouseup','click','wheel','touchstart']) {
      root.addEventListener(type,e=>e.stopPropagation());
    }
    function button(parent,label,icon,fn) {
      const b=document.createElement('button');
      b.type='button';
      b.title=label;
      b.setAttribute('aria-label',label);
      if (icon) {
        const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
        svg.setAttribute('viewBox','0 0 24 24');
        svg.setAttribute('aria-hidden','true');
        const path=document.createElementNS(svg.namespaceURI,'path');
        path.setAttribute('d',icon);
        svg.appendChild(path);
        b.appendChild(svg);
      }
      b.onclick=fn;
      parent.appendChild(b);
      return b;
    }
    this.prev=button(root,'Anterior','M15 5l-7 7 7 7',()=>this.step(-1));
    const title=this.title=button(root,'Ver paradas',null,()=>this.toggle(this.list.hidden));
    title.className='st-pano-current';
    title.setAttribute('aria-expanded','false');
    this.count=document.createElement('small');
    this.label=document.createElement('strong');
    this.label.setAttribute('aria-live','polite');
    title.append(this.count,this.label);
    this.next=button(root,'Siguiente','M9 5l7 7-7 7',()=>this.step(1));
    this.next.className='st-pano-next';
    this.leave=button(root,'Salir del recorrido','M6 6l12 12M6 18L18 6',exit);
    this.list=document.createElement('div');
    this.list.className='st-pano-list';
    this.list.hidden=true;
    root.appendChild(this.list);
    this.key=e=>{
      if(root.hidden || e.altKey || e.ctrlKey || e.metaKey || e.target.closest?.('input,textarea,select,[contenteditable=true],dialog')) return;
      if(e.key==='Escape' && !this.list.hidden) this.toggle(false);
      else if(e.key==='ArrowRight' || e.key==='ArrowLeft') {
        if(!e.repeat)this.step(e.key==='ArrowRight'?1:-1);
      } else return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    this.outside=e=>{if(!this.list.hidden && !root.contains(e.target))this.toggle(false);};
    window.addEventListener('keydown',this.key,true);
    window.addEventListener('pointerdown',this.outside,true);
    document.body.appendChild(root);
  }
  set(stops,index) {
    this.index=index;
    this.stops=stops;
    this.toggle(false);
    this.label.textContent=stops[index].title;
    this.count.textContent='360°  ·  '+(index+1)+' de '+stops.length+'   ▴';
    this.title.setAttribute('aria-label',stops[index].title+', parada '+(index+1)+' de '+stops.length+'. Ver paradas');
    for(const [button,delta] of [[this.prev,-1],[this.next,1]]) {
      const text=(delta===1?'Siguiente':'Anterior')+' · '+stops[tour.link(index,delta,stops.length)].title;
      button.setAttribute('aria-label',text);
      button.title=text;
    }
    this.list.replaceChildren();
    stops.forEach(({title},i)=>{
      const row=document.createElement('button');
      row.type='button';
      const number=document.createElement('small');
      number.textContent=String(i+1).padStart(2,'0');
      row.append(number,document.createTextNode(title));
      row.setAttribute('aria-current',i===index?'step':'false');
      row.onclick=()=>{this.toggle(false);if(i!==index)this.move(i);};
      this.list.appendChild(row);
    });
  }
  toggle(open) {
    if(open)this.unlock();
    this.list.hidden=!open;
    this.title.setAttribute('aria-expanded',String(open));
    if(open)this.list.children[this.index]?.scrollIntoView?.({block:'nearest'});
  }
  step(delta) {
    if (!this.root.hidden && !this.next.disabled) this.move(tour.link(this.index,delta,this.stops.length));
  }
  show(visible,busy) {
    if(this.root.hidden===visible) {
      this.root.hidden=!visible;
      if(!visible)this.toggle(false);
    }
    if (this.next.disabled===busy)return;
    this.root.setAttribute('aria-busy',String(busy));
    this.next.disabled=this.prev.disabled=this.title.disabled=busy;
    if (busy) this.toggle(false);
  }
  dispose() {
    window.removeEventListener('keydown',this.key,true);
    window.removeEventListener('pointerdown',this.outside,true);
    this.root.remove();
  }
}
