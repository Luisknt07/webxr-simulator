'use strict';

// Coordinates in metres in the common CEDI, shared by the plan and the material run.
const stations = {
 E04: {title:'Mesa de inspección', x:[-29,-26], z:[2,6], home:[-27,4]},
 E08: {title:'Terminal de registro', x:[-29,-26], z:[8,12], home:[-27,9]}
};
const proposals = [
 {name:'Recepción directa', inspection:[-27,4], terminal:[-27,9], readers:1},
 {name:'Control junto al muelle', inspection:[-26,6], terminal:[-26,8], readers:2},
 {name:'Inspección separada', inspection:[-29,2], terminal:[-29,12], readers:1}
];
const roles = {operator:'Operario', supervisor:'Jefe de recepción', manager:'Gerente de operaciones'};
const goals = {service:'Cumplir la orden', travel:'Reducir el recorrido', resources:'Reducir equipos'};
const rules = {pallets:6, boxes:48, passScore:75, version:'REC-1'};
function design(value = {}){
 if(!value || typeof value!=='object' || Array.isArray(value))throw Error('Diseño de recepción inválido.');
 const {name='Recepción directa',role='operator',goal='service',readers=1}=value;
 if(typeof name!=='string'||!name.trim()||name.trim().length>60||!Object.hasOwn(roles,role)||!Object.hasOwn(goals,goal)||!Number.isInteger(readers)||readers<1||readers>3)throw Error('Comprueba el nombre, el rol, la meta y la cantidad de lectores.');
 return {name:name.trim(),role,goal,readers};
}
function positionAllowed(row){
 const station=stations[row.alias];
 return !!station&&Number.isFinite(row.x)&&Number.isFinite(row.z)&&row.x>=station.x[0]&&row.x<=station.x[1]&&row.z>=station.z[0]&&row.z<=station.z[1]&&!(row.yaw||0);
}
function layout(proposal){
 return {preset:'prepared',overrides:[{alias:'E04',x:proposal.inspection[0],z:proposal.inspection[1],yaw:0},{alias:'E08',x:proposal.terminal[0],z:proposal.terminal[1],yaw:0}]};
}
function station(settings,alias){
 const move=settings.layout?.overrides?.find(row=>row.alias===alias);
 return move?[move.x,move.z]:stations[alias].home;
}
function inspectionBay(deskX,deskZ){
 // The counterweight needs clearance from the fixed QC cells at the north end.
 return [deskX+3,Math.max(4,deskZ)];
}
// A repeatable planning simulation. Each pallet is unloaded, inspected,
// registered and delivered. Simulated times never produce mission evidence.
function forecast(settings){
 const desk=station(settings,'E04'), terminal=station(settings,'E08');
 const bay=inspectionBay(...desk), readers=design(settings.receivingDesign).readers;
 let travel=0,walking=0,previousTarget=null;
 for(let i=0;i<rules.pallets;i++){
  const target=settings.caseId==='C'&&i===0?[-14,9]:[-20+1.5*(i%3),9+1.7*Math.floor(i/3)];
  const points=[[-22,23+i*.98],[-22,14],[bay[0],10],bay,[bay[0],14.5],[-12,16.5],[target[0],14.5],target];
  if(previousTarget)points.unshift(previousTarget,[previousTarget[0],16.5],[-22,16.5]);
  for(let j=1;j<points.length;j++)travel+=Math.hypot(points[j][0]-points[j-1][0],points[j][1]-points[j-1][1]);
  previousTarget=target;
  walking+=2*Math.hypot(terminal[0]-desk[0],terminal[1]-desk[1]);
 }
 const seconds=travel/.7+walking/1.2+rules.pallets*(settings.mode==='manual'?32:settings.mode==='automatic'?12:20);
 return {metres:Math.round(travel),walk:Math.round(walking),seconds:Math.ceil(seconds),readers};
}
function rank(rows,goal){
 const keys={service:['seconds','metres','readers'],travel:['metres','seconds','readers'],resources:['readers','seconds','metres']}[goal]||['seconds'];
 return rows.slice().sort((a,b)=>{for(const k of keys){const diff=a[k]-b[k];if(diff)return diff;}return 0;});
}
const goalRules={
 service:{limit:3600,label:'Conciliar las 48 cajas en 60 min de simulación',metric:'seconds'},
 travel:{limit:950,label:'Conciliar las 48 cajas con hasta 950 m de montacargas',metric:'metres'},
 resources:{limit:1,label:'Conciliar las 48 cajas con un solo lector',metric:'readers'}
};
function measured(settings,start,finish){
 if(!settings?.receivingDesign||!start||!finish||!Number.isFinite(finish.travelMetres)||!Number.isFinite(start.travelMetres))return null;
 const setup=design(settings.receivingDesign);
 const seconds=finish.time-start.time, metres=finish.travelMetres-start.travelMetres;
 if(!Number.isFinite(seconds)||seconds<0||metres<0)return null;
 const values={seconds:Math.ceil(seconds),metres:Math.round(metres*10)/10,readers:setup.readers};
 const rule=goalRules[setup.goal],units=finish.receiverUnits+(finish.retainedUnits||0);
 return {...values,name:setup.name,goal:setup.goal,rule:rule.label,units,released:finish.receiverUnits,retained:finish.retainedUnits||0,achieved:units===rules.boxes&&values[rule.metric]<=rule.limit};
}
const missionGuide=[
 'Abre Registro y contrasta la orden de compra con E01 y el muelle E02. Confirma el número de cajas y la cita. En equipo, usa la pizarra para repartir tareas.',
 'Comprueba los calzos y el nivelador en E02. Conduce E03, alinea ambas horquillas con el primer pallet y retíralo del camión. Repite con los seis pallets.',
 'Detente con cada pallet en E04. Lee su etiqueta con el lector y consulta el SKU, lote y masa en la tableta WMS. Contrasta el conteo con la orden.',
 'En E04 identifica la condición física. Libera los pallets conformes hacia E07 y reserva E05 para el material dañado.',
 'Vincula cada lote y su decisión con la orden en Registro. Consulta las lecturas en la tableta y comprueba qué pallets siguen pendientes.',
 'Deposita cada pallet registrado en su destino. Concilia las 48 cajas entre liberadas y retenidas en Registro y confirma la entrega.'
];
function guidance(settings,index){
 let text=missionGuide[index];
 if(index===0&&settings.caseId==='B')text+=' Atiende primero el primer pallet de la orden prioritaria.';
 if(index===2&&settings.mode!=='manual')text+=' El puesto captura el peso y las unidades al detener la carga.';
 if(index===4&&settings.mode==='automatic')text+=' E04 registra los conformes automáticamente. Resuelve las excepciones y usa E06/E09 para transferir carga registrada.';
 return text;
}
const roleInstructions={operator:"Conduce, escanea y deposita cada pallet en su destino.",supervisor:"Contrasta la orden, dirige la inspección y resuelve las retenciones. En equipo puedes repartir la conducción y el control.",manager:"Diseña la distribución, elige recursos y compara la previsión con los resultados de la operación."};
module.exports={goalRules,measured,guidance,roleInstructions,stations,proposals,roles,goals,rules,design,positionAllowed,layout,station,inspectionBay,forecast,rank};
