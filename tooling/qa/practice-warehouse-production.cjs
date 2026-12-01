'use strict';
const assert = require('node:assert/strict');
const {randomBytes} = require('node:crypto');
const {startFixture, withBrowser, completeAvatarOnboarding} = require('./workspace-production.cjs');

// Exercise the published play application with a disposable account and DB.
// Only the test camera is briefly aimed at a real label; no material is moved.
async function run() {
  const password = 'Warehouse-QA-' + randomBytes(18).toString('hex');
  const fixture = await startFixture(password, {httpLoopback:true, voice:{enabled:false,key:''}});
  fixture.renderBackend = process.env.STUDIO_QA_ANGLE || 'd3d11';
  const report = {exceptions:[],consoleErrors:[],responses:[],failedRequests:[],screenshots:[]};
  try {
    await withBrowser(fixture,report,async browser=>{
      await browser.send('Page.navigate',{url:fixture.origin+'/play'});
      await browser.until(()=>browser.evaluate('!!document.getElementById("login")'),'Login missing');
      await browser.call(password=>{
        const form=document.getElementById('login');
        form.elements.username.value='qa_production_owner';form.elements.password.value=password;form.requestSubmit();
      },password);
      const click = selector=>browser.call(selector=>{
        const node=document.querySelector(selector);
        if(!node||node.disabled)throw Error('Control unavailable '+selector);
        node.click();
      },selector);
      const card='[data-practice-id="CEDI-01"] summary';
      await browser.until(()=>browser.call(s=>!!document.querySelector(s),card),'Catalog missing');
      await click(card);
      await browser.until(()=>browser.evaluate('!!document.querySelector(".st-practice-create")'),'Configuration missing');
      for(const step of ['participation','case','difficulty','mode','evaluation','products','purchases','inventory','demand','capacity']){
        await click('[data-practice-next="'+step+'"]');
      }
      await click('.st-practice-create');
      await browser.until(()=>browser.evaluate('!!window.context?.studio&&!context.editor.initializing&&!context.editor.loadingProject'),'Scene missing');
      await browser.evaluate('context.studio.ready');await completeAvatarOnboarding(browser);
      const dock='[data-practice-hud-action="warehouse"]';
      await browser.until(()=>browser.call(s=>!!document.querySelector(s),dock),'WMS did not mount');
      const target=await browser.call(selector=>{
        const node=document.querySelector(selector);node.scrollIntoView({block:'nearest'});
        const rect=node.getBoundingClientRect(),x=rect.x+rect.width/2,y=rect.y+rect.height/2;
        if(!node.contains(document.elementFromPoint(x,y)))throw Error('WMS button covered');
        return {x,y};
      },dock);
      for(const type of ['mousePressed','mouseReleased'])await browser.send('Input.dispatchMouseEvent',{type,...target,button:'left',clickCount:1});
      await browser.until(()=>browser.evaluate('!!document.querySelector(".st-warehouse-tablet:not([hidden])")'),'Tablet invisible');
      assert.equal(await browser.evaluate('context.editor.practiceController.warehouse.scannerEquipped'),false);
      await click('[data-wms-scanner]');
      const result=await browser.call(()=>{
        const controller=context.editor.practiceController,terminal=controller.warehouse,camera=context.camera;
        const display=controller.receivingAnalytics.entries[0];
        if(!display?.plane?.parent)throw Error('No active monitor');
        const [product,{code,root}]=[...terminal.labels][0];
        const label=root.children[0],point=label.getWorldPosition(camera.position.clone());
        const direction=camera.position.clone().set(0,0,1).applyQuaternion(label.getWorldQuaternion(camera.quaternion.clone()));
        const origin=point.clone().addScaledVector(direction,.15),previous=camera.position.clone(),rotation=camera.quaternion.clone();
        try{
          camera.position.copy(camera.parent?camera.parent.worldToLocal(origin):origin);
          camera.lookAt(point);camera.updateWorldMatrix(true,false);
          const btn=[...document.querySelectorAll('.st-warehouse-tablet button')].find(b=>b.textContent==='Leer al centro');btn.click();
        }finally{camera.position.copy(previous);camera.quaternion.copy(rotation);camera.updateWorldMatrix(true,false);}
        const tablet=document.querySelector('.st-warehouse-tablet'),rect=tablet.getBoundingClientRect();
        return {selected:terminal.selected?.code,code,boxCount:terminal.selected?.contents.length,units:context.editor.simulation.productMetadata(product).units,
          labelCount:terminal.labels.size,tabletVisible:rect.width>100&&rect.right<=innerWidth&&rect.bottom<=innerHeight,
          text:tablet.textContent,boardDraws:controller.receivingAnalytics.draws};
      });
      assert.equal(result.selected,result.code);assert.equal(result.boxCount,8);assert.equal(result.units,8);
      assert.equal(result.labelCount,6);assert(result.tabletVisible);assert(result.boardDraws>0);assert(result.text.includes(result.code));
      const photo=await browser.until(()=>browser.call(()=>{
        const t=context.editor.practiceController.warehouse,row=t.selected;
        const card=document.querySelector('.st-wms-product-card'),canvas=card?.querySelector('canvas[data-source="catalog"]');
        if(!canvas?.checkVisibility()||card.dataset.code!==row.code||card.dataset.sku!==row.sku)return false;
        const {data}=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height),colors=new Set();
        for(let i=0;i<data.length;i+=124)colors.add(data[i]*65536+data[i+1]*256+data[i+2]);
        return {code:card.dataset.code,src:t.catalogPhoto(row)?.src,colors:colors.size};
      }),'La tableta no presentó la foto del SKU escaneado',12000);
      assert.equal(photo.code,result.code);assert(photo.colors>8);
      assert(report.responses.some(response=>response.status===200&&new URL(response.url).pathname.endsWith('/'+photo.src)));
      await browser.screenshot('warehouse-product-photo-receiving');
      const live=await browser.call(()=>{
        const terminal=context.editor.practiceController.warehouse,camera=context.camera;
        const [{root}]=terminal.labels.values(),cartons=root.children.find(mesh=>mesh.userData.warehouseBoxes);
        const vertices=cartons.geometry.attributes.position,world=camera.position.clone().fromBufferAttribute(vertices,0)
          .add(camera.position.clone().fromBufferAttribute(vertices,2)).multiplyScalar(.5);
        cartons.localToWorld(world);
        const p=camera.position.clone(),q=camera.quaternion.clone(),origin=world.clone();origin.y+=.16;
        const panel=document.querySelector('.st-warehouse-tablet'),btn=[...panel.querySelectorAll('button')].find(b=>b.textContent==='Leer al centro');
        try{
          camera.position.copy(camera.parent?camera.parent.worldToLocal(origin):origin);
          camera.lookAt(world);camera.updateWorldMatrix(true,false);btn.click();
        }finally{camera.position.copy(p);camera.quaternion.copy(q);camera.updateWorldMatrix(true,false);}
        const select=panel.querySelector('select');
        const stock=[...select.options].find(option=>option.textContent==='Existencias físicas');
        select.value=stock.value;select.dispatchEvent(new Event('change'));
        const liveUnits=terminal.pages.filter(page=>page.name==='Existencias físicas').flatMap(page=>page.lines)
          .reduce((total,line)=>total+Number(line.match(/ · (\d+) ud · /)?.[1]||0),0);
        const demand=[...select.options].find(option=>option.textContent==='Demanda y proyección');
        select.value=demand.value;select.dispatchEvent(new Event('change'));
        const rect=panel.getBoundingClientRect();
        return {carton:terminal.selected?.code,liveUnits,forecast:panel.textContent.includes('Saldo previsto'),
          fits:panel.scrollWidth===panel.clientWidth&&[...panel.querySelectorAll('button')].every(b=>{
            const a=b.getBoundingClientRect(),x=a.left+a.width/2,y=a.top+a.height/2;
            return x>rect.left&&x<rect.right&&y>rect.top&&y<rect.bottom&&b.contains(document.elementFromPoint(x,y));
          })};
      });
      assert.equal(live.carton,result.code+'-B01');assert.equal(live.liveUnits,48);assert(live.forecast);assert(live.fits,'Tablet controls overflow or are obstructed');
      await browser.until(()=>browser.evaluate('context.editor.practiceController.warehouse.pending.size===0'),'Scan remained unsaved');
      await browser.screenshot('warehouse-tablet-receiving');
      console.log(JSON.stringify({scan:result.code,carton:live.carton,physicalLabels:result.labelCount,boxes:result.boxCount,monitorDraws:result.boardDraws,screenshot:report.screenshots.at(-1)}));
    });
    assert.deepEqual(report.exceptions,[]);assert.deepEqual(fixture.errors,[]);
  }catch(error){console.error(JSON.stringify({errors:report.exceptions,console:report.consoleErrors.slice(-4),page:report.pageText?.slice(-550)}));throw error;}
  finally{await fixture.close();}
}
if(require.main===module)run().catch(error=>{console.error(error);process.exitCode=1;});
