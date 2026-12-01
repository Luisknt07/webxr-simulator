'use strict';
// Shared by HTTP routing and browser navigation. Filters/settings alone never
// authorize starting the default world; a concrete selection must be present.
const SELECTIONS=['practice','scene','libraryScene','project'];
const ID=/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,159}$/;
const navigation=require('../../modules/logistica-industrial/practices/schema/PracticeNavigation.cjs');
function hasPlaySelection(params){return /^[a-f0-9]{12}$/i.test(params.get('room')||'')||SELECTIONS.some(key=>ID.test(params.get(key)||''));}
function playEntry(params){return hasPlaySelection(params)?'index.html':'catalogue.html';}
function roomCode(value){
 let code=String(value||'').trim();
 if(/^https?:\/\//i.test(code)){try{code=new URL(code).searchParams.get('room')||'';}catch(_){code='';}}
 code=code.replace(/[\s-]/g,'').toUpperCase();
 if(!/^[A-F0-9]{12}$/.test(code))throw Error('Escribe los 12 caracteres del código o pega el enlace de invitación.');
 return code;
}
module.exports={roomCode,hasPlaySelection,playEntry,practiceURL:navigation.practiceURL,readPracticeSettings:navigation.readPracticeSettings};
