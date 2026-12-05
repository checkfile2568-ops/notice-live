const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {JSDOM} = require('jsdom');
const root = path.join(__dirname, '..');
const fixture = {role:'ADMIN',name:'ทดสอบ',today:'2026-12-05',through:'2026-12-05',stamp:'2026-12-05T20:00:00',officers:[{oid:'A',name:'ตัวอย่าง ก'},{oid:'B',name:'ตัวอย่าง ข'}],rows:[
  {oid:'A',caseNo:'DEMO-1',kind:'จำลอง',name:'ตัวอย่าง ก',house:'12/3',moo:'2',tambon:'ห้วยโป่ง',amphoe:'โคกสำโรง',days:2,status:'SOON'},
  {oid:'A',caseNo:'DEMO-2',kind:'จำลอง',name:'ตัวอย่าง ก',house:'12/3',moo:'2',tambon:'ห้วยโป่ง',amphoe:'โคกสำโรง',days:0,status:'TODAY'},
  {oid:'A',caseNo:'DEMO-3',kind:'จำลอง',name:'ตัวอย่าง ก',house:'55',moo:'4',tambon:'เขาพระงาม',amphoe:'เมืองลพบุรี',days:5,status:'WEEK'},
  {oid:'B',caseNo:'DEMO-B1',kind:'จำลอง',name:'ตัวอย่าง ข',house:'9',moo:'1',tambon:'ท่าศาลา',amphoe:'เมืองลพบุรี',days:1,status:'SOON'}]};
function setup(role='ADMIN') {
  const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
  const dom=new JSDOM(html,{url:'https://test.example/notice-live/',runScripts:'dangerously',pretendToBeVisual:true,beforeParse(w){w.matchMedia=()=>({matches:true});w.scrollTo=()=>{};w.HTMLElement.prototype.scrollIntoView=()=>{};}});
  const w=dom.window;
  const execute=s=>{const script=w.document.createElement('script');script.textContent=s;w.document.body.append(script);};
  for(const p of ['core.js','planner.js'])execute(fs.readFileSync(path.join(root,'planner',p),'utf8'));
  const f=structuredClone(fixture);if(role==='OFFICER'){f.role=role;f.oid='A';f.officers=f.officers.filter(o=>o.oid==='A');f.rows=f.rows.filter(r=>r.oid==='A');}
  execute('data='+JSON.stringify(f)+';pageOfficer="";render();');
  w.document.querySelector('.route-menu button').click();
  const q=id=>w.document.getElementById(id);
  return {dom,w,q};
}
const tick=()=>new Promise(r=>setImmediate(r));
test('menu groups same house, officer selection scopes notices, and logout removes personal state',()=>{
  const {dom,w,q}=setup();assert.match(q('routeCount').textContent,/2 ที่อยู่ \/ 3 หมาย/);
  assert(!q('routeStops').textContent.includes('DEMO-B1'));
  q('routeOfficer').value='B';q('routeOfficer').dispatchEvent(new w.Event('change'));assert.match(q('routeCount').textContent,/1 ที่อยู่ \/ 1 หมาย/);
  assert(q('routeStops').textContent.includes('DEMO-B1'));w.eval('reset()');assert(!q('routeMapHost').querySelector('iframe'));assert.equal(q('routeStops').textContent,'');dom.window.close();
});
test('cannot plan unchecked or unresolved stops',async()=>{
  const {dom,q}=setup();q('routePlan').click();await tick();assert.match(q('routeMessage').textContent,/เลือก 1–10/);
  q('routeSelectAll').click();q('routePlan').click();await tick();assert.match(q('routeMessage').textContent,/ไม่ยืนยันพิกัด/);dom.window.close();
});
test('simulated bridge resolves, orders every stop and creates numbered navigation links',async()=>{
  const {dom,w,q}=setup();const iframe=q('routeMapHost').querySelector('iframe'),calls=[];
  iframe.contentWindow.postMessage=req=>{
    if(req.action==='clear')return;
    calls.push(req); const result=req.action==='resolve'?req.payload.addresses.map((a,i)=>[{lat:14.8+i*.01,lng:100.7,source:'เดิม',quality:'existing',label:'เดิม'}]):{order:[1,0],estimated:false,distanceMeters:2200};
    w.dispatchEvent(new w.MessageEvent('message',{origin:w.location.origin,source:iframe.contentWindow,data:{channel:req.channel,id:req.id,result}}));
  };
  q('routeSelectAll').click();q('routeResolve').click();await tick();assert.match(q('routeCount').textContent,/ยืนยันแล้ว 2/);
  q('routeOrigin').value='custom';q('routeStartLat').value='14.8';q('routeStartLng').value='100.7';q('routePlan').click();await tick();
  assert.equal(q('routeResults').querySelectorAll('.route-number').length,2);assert(q('routeResults').textContent.includes('DEMO-1'));
  assert(q('routeResults').textContent.includes('DEMO-2'));assert(q('routeResults').textContent.includes('DEMO-3'));
  assert.equal(q('routeResults').querySelectorAll('a').length,2);assert.equal(calls[1].payload.points.length,2);
  assert(!JSON.stringify(calls).includes('token'));dom.window.close();
});
test('staff drop-down is locked to own identity',()=>{const {dom,q}=setup('OFFICER');assert(q('routeOfficer').disabled);assert.equal(q('routeOfficer').options.length,1);assert(!q('routeStops').textContent.includes('DEMO-B1'));dom.window.close();});
