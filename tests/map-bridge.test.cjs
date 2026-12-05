const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const C = require('../planner/core.js');
function fixture(session, road) {
  let handler, reply; const calls=[];
  const parent={postMessage:r=>{reply=r;}};
  const S={authUser:'test-token',booted:true,locs:[],map:{invalidateSize(){},off(){},on(){}}};
  function runner(ok,fail){return new Proxy({}, {get:(_,fn)=>fn==='withSuccessHandler'?f=>runner(f,fail):fn==='withFailureHandler'?f=>runner(ok,f):(...args)=>{calls.push({fn,args});if(fn==='getSessionStatus')ok({ok:session});else if(fn==='planOptimizedRoute')ok(road);else if(fn==='getBootData')ok({packed:{cols:[],rows:[]}});else ok({ok:true,results:[]});}});}
  const window={NoticeRouteCore:C,addEventListener:(type,fn)=>{handler=fn;}};
  const ctx={window,parent,location:{origin:'https://test.example'},google:{script:{run:runner()}},S,setTimeout,clearTimeout,
    _needLogin(){},_applyBoot(){},ensureLeaflet:async()=>{},goPage(){},requestAnimationFrame:f=>f(),initMap(){},refreshRouteMarkers(){},drawRouteLine(){},closeRoutePanel(){},_decodeGooglePolyline:()=>[],document:{getElementById:()=>null}};
  vm.runInNewContext(fs.readFileSync(require.resolve('../planner/map-bridge.js'),'utf8'),ctx);
  return {calls,S,send:async(action,payload={},origin='https://test.example')=>{reply=null;await handler({origin,source:parent,data:{channel:'notice-route-v1',id:'1',action,payload}});return reply;}};
}
test('reject expired map sessions before returning location data',async()=>{const f=fixture(false);const r=await f.send('resolve',{addresses:[]});assert.match(r.error,/เข้าสู่ระบบ/);assert.deepEqual(f.calls.map(x=>x.fn),['getSessionStatus']);});
test('ignore foreign origins and unknown methods',async()=>{const f=fixture(true);assert.equal(await f.send('resolve',{},'https://evil.example'),null);assert.equal(await f.send('saveSummonsRecord'),null);assert.equal(f.calls.length,0);});
test('road errors or incomplete orders use labelled approximate fallback without dropping stops',async()=>{
  const f=fixture(true,{ok:true,orderedIndexes:[0]});const r=await f.send('plan',{start:{lat:14.8,lng:100.7},points:[{lat:14.9,lng:100.7},{lat:14.81,lng:100.7}],mode:'distance'});
  assert.equal(r.result.estimated,true);assert(C.permutation(r.result.order,2));assert.equal(f.S.routePoints.length,2);
});
test('urgency order preserves every stop and unknown deadlines go last',async()=>{
  const f=fixture(true);const r=await f.send('plan',{start:{lat:14.8,lng:100.7},points:[{lat:14.9,lng:100.7,days:null},{lat:14.81,lng:100.7,days:3},{lat:14.82,lng:100.7,days:-2}],mode:'urgent'});
  assert.deepEqual([...r.result.order],[2,1,0]);assert.equal(f.calls.filter(c=>c.fn==='planOptimizedRoute').length,0);
});
