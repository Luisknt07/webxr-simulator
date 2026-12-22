'use strict';

const {createHash}=require('node:crypto');
const {ApiError}=require('./validation');

// Effects and acknowledgements commit together. A delayed retry must not
// depend on an event still being in the host's rolling replay window.
module.exports=function mutateRoom(studio,room,user,channel,data,apply) {
  const key=channel&&data.operationId;
  if(key!==undefined&&(typeof key!=='string'||!/^[a-zA-Z0-9_-]{8,96}$/.test(key))){
    throw new ApiError(400,'Identificador de operación de sala inválido.','room_operation_invalid');
  }
  studio.db.exec('BEGIN IMMEDIATE');
  try {
    let digest;
    if(key){
      digest=createHash('sha256').update(channel).update(JSON.stringify(data)).digest('hex');
      const prior=studio.db.prepare('SELECT digest,result FROM studio_room_receipts WHERE room_id=? AND user_id=? AND operation_id=?')
        .get(room.id,user.id,key);
      if(prior){
        if(prior.digest!==digest)throw new ApiError(409,'Esa operación ya se usó con datos diferentes.','room_operation_conflict');
        const result=JSON.parse(prior.result);
        studio.db.exec('COMMIT');
        return {...result,replayed:true};
      }
    }
    const result=apply();
    if(key){
      // Store a sequence or generated item ID, never the workshop snapshot.
      const json=JSON.stringify(result);
      const bytes=Buffer.byteLength(user.id+key+digest+json);
      studio.access.checkQuota(room.host_id,bytes);
      studio.db.prepare('INSERT INTO studio_room_receipts(room_id,user_id,operation_id,digest,result,bytes) VALUES(?,?,?,?,?,?)')
        .run(room.id,user.id,key,digest,json,bytes);
    }
    studio.db.exec('COMMIT');
    return result;
  } catch(error){studio.db.exec('ROLLBACK');throw error;}
};
