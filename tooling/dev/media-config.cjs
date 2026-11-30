'use strict';
const net=require('node:net');

// Shared by the local launcher and the native browser tests. Local receivers
// must be able to reach the SFU before granting microphone/camera permissions.
function localMediaConfig({mediaPort,iceTCP,iceUDP,networkIP,key,secret,webhookURL,loopbackCandidates=true}){
 for(const port of [mediaPort,iceTCP,iceUDP])if(!Number.isInteger(port)||port<1||port>65535)throw Error('Puerto de medios local inválido.');
 if(new Set([mediaPort,iceTCP,iceUDP]).size!==3)throw Error('Los puertos locales de medios deben ser distintos.');
 if(net.isIP(networkIP)!==4||networkIP!=='127.0.0.1'&&!/^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(networkIP))throw Error('La conexión local requiere una IPv4 privada.');
 if(!/^[A-Za-z0-9_-]{8,120}$/.test(key)||typeof secret!=='string'||secret.length<32||!/^[-_A-Za-z0-9]+$/.test(secret))throw Error('Credenciales locales de medios inválidas.');
 const webhook=new URL(webhookURL);if(webhook.protocol!=='http:'||!['127.0.0.1','localhost'].includes(webhook.hostname)||webhook.username||webhook.password||webhook.search||webhook.hash||webhook.pathname!=='/api/studio/room-media/webhook')throw Error('El webhook local debe usar loopback.');
 return ['port: '+mediaPort,'bind_addresses: ["127.0.0.1"]','rtc:','  tcp_port: '+iceTCP,'  udp_port: '+iceUDP,'  node_ip: "'+networkIP+'"','  use_external_ip: false',...(loopbackCandidates?['  enable_loopback_candidate: true','  advertise_internal_ip: true']:[]),'room:','  max_participants: 10','keys:','  '+key+': '+secret,'webhook:','  api_key: '+key,'  urls: ["'+webhook.href+'"]','logging:','  level: warn'].join('\n')+'\n';
}
module.exports={localMediaConfig};
