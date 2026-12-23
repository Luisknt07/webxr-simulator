'use strict';

// Both private clients use the same ordering and labels. The table shows only
// common, reserved observations. It must never present survey measurements.
module.exports=function depthCard(panel,node){
  const box=node('section',undefined,panel);
  box.hidden=true;
  box.setAttribute('aria-label','Comparación de profundidad');
  let current;
  return function update(job,url){
    const p=job?.state==='ready'&&job.stats?.depthComparison;
    const id=p?job.id:null;
    if(current===id)return;
    current=id;
    box.replaceChildren();
    box.hidden=!p;
    if(!p)return;
    if(p.reason==='unavailable'){
      node('small','Pi3X no completó la comparación. Se conserva DA3.',box);
      return;
    }
    const chosen=job.stats.neural.model==='Pi3X'?'Pi3X':'DA3';
    node('strong','Modelo elegido · '+chosen,box);
    if(p.reason==='few'){
      node('small','Faltaron referencias comunes para comparar las profundidades.',box);
    }else{
      const table=node('table',undefined,box);
      table.style.cssText='width:100%;font-size:13px;text-align:right;font-variant-numeric:tabular-nums';
      function row(label,values,title=false){
        const tr=node('tr',undefined,table);
        const th=node('th',label,tr);th.scope=title?'col':'row';th.style.textAlign='left';
        for(const value of values){
          const cell=node(title?'th':'td',value,tr);
          if(title)cell.scope='col';
          cell.style.padding='4px 0';
        }
      }
      const percent=n=>n.toLocaleString('es-EC',{maximumFractionDigits:3})+' %';
      row('Profundidad',['DA3','Pi3X'],true);
      row('Mediana',p.median.map(percent));
      row('P90',p.p90.map(percent));
      row('Tiempo',p.models.map(m=>Math.round(m.seconds)+' s'));
      node('small',p.observations.toLocaleString('es-EC')+' observaciones reservadas en '+p.cameras+
        ' vistas. Pi3X conserva el '+percent(p.retained)+' de las zonas con apoyo de DA3.'+
        (p.reason==='coverage'?' Se perdió cobertura.':''),box);
    }
    const details=node('details',undefined,box);
    node('summary',p.views?'Comparar las mismas vistas':'Cómo leer el resultado',details);
    if(p.views){
      node('small','DA3 a la izquierda y Pi3X a la derecha. Vistas '+p.views.join(', ')+'.',details);
      const link=node('a',undefined,details);
      link.href=url+'/'+job.id+'/depth-pair';
      link.target='_blank';link.rel='noopener';
      link.style.cssText='display:block;padding:0';
      const image=node('img',undefined,link);
      image.alt='Abrir la comparación de superficies en tamaño completo';
      image.style.cssText='display:block;width:100%;border-radius:8px';
      image.loading='lazy';
      image.src=link.href;
      node('small','Proyección de los centros 3D sin fotos de fondo. Abre la imagen para ampliarla.',details);
    }
    node('small','Menos error es mejor. El P90 es el límite que cumple el 90 % de las observaciones. Se compara con la triangulación, sin verificar la escala física.',details);
  };
};
