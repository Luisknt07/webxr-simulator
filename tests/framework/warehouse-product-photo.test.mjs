import test from 'node:test';
import assert from 'node:assert/strict';
import Terminal from '../../modules/logistica-industrial/practices/configurable/runtime/PracticeWarehouseTerminal.js';
import {scannedPhoto} from '../../modules/logistica-industrial/practices/configurable/runtime/WarehouseProductPhoto.js';

test('the scan uses its own SKU and ignores a previous image that finishes decoding later',()=>{
  const images=[],drawn=[];
  const drawing={fillRect(){},drawImage(image){drawn.push(image.src);}};
  const dom={createElement(tag){
    if(tag==='canvas')return {dataset:{},getContext:()=>drawing};
    const image={naturalWidth:960,naturalHeight:480};images.push(image);return image;
  }};
  const products=[{sku:'SKU-A',profileId:'bottled-drinks'},{sku:'SKU-B',profileId:'workwear'}];
  const terminal=new Terminal({current:()=>true,editor:{ctx:{}},manifest:{operatingData:{products}}},dom);
  const row=sku=>({sku,name:sku,physicalItems:[[sku,1]]});
  terminal.productPhoto=scannedPhoto(terminal,{},null,row('SKU-A'));
  const oldLoad=images[0].onload;
  terminal.productPhoto.cancel();
  terminal.productPhoto=scannedPhoto(terminal,{},null,row('SKU-B'));
  oldLoad();assert.deepEqual(drawn,[]);
  images[1].onload();assert.equal(terminal.productPhoto.source,'catalog');
  assert.deepEqual(drawn,[images[1].src]);assert.match(images[1].src,/workwear\.webp$/);
  assert.equal(terminal.productPhoto.canvas.dataset.source,'catalog');
  assert.match(terminal.productPhoto.caption,/IA/);
  const mixed={...row('SKU-A'),physicalItems:[['SKU-A',3],['SKU-B',1]]};
  assert.equal(terminal.catalogPhoto(mixed,null),null);
  assert.match(terminal.catalogPhoto({...mixed,sku:'SKU-B'},{boxId:'P-B4'}).src,/workwear\.webp$/);
  terminal.productPhoto=scannedPhoto(terminal,{},null,row('CUSTOM'));
  assert.equal(images.length,2,'An unknown SKU must not request a catalog photograph.');
  assert.equal(terminal.productPhoto.source,'unavailable');
});
