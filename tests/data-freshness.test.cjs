const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const crypto=require('node:crypto');
function setup(){
  let state=null;
  const c={Date,JSON,txt_:v=>String(v??'').trim(),truth_:v=>['true','1','yes','active'].includes(String(v).toLowerCase()),TZ:'Asia/Bangkok',props_:()=>({getProperty:()=>state&&JSON.stringify(state)}),Utilities:{DigestAlgorithm:{SHA_256:'sha256'},Charset:{UTF_8:'utf8'},computeDigest:(_,s)=>crypto.createHash('sha256').update(s).digest(),base64EncodeWebSafe:b=>Buffer.from(b).toString('base64url'),formatDate:d=>new Date(d.getTime()+7*3600000).toISOString().slice(0,19)}};
  vm.createContext(c);vm.runInContext(fs.readFileSync(__dirname+'/../apps-script/DataFreshness.gs','utf8'),c);
  return {c,save:s=>{state=s;}};
}
const rows=[{notice_uid:'DEMO',officer_id:'A',issued_date:'2026-12-01',status:'ISSUED',house_no:'1',moo:'2',tambon:'ตัวอย่าง',amphoe:'ตัวอย่าง'}];
const people=[{officer_id:'A',first_name:'ทดสอบ',active:true}];
const batch=t=>[{kind:'ISSUE',status:'CONFIRMED',imported_at:t}];
test('first sync uses actual historical import, not today',()=>{const {c}=setup();assert.equal(c.sourceFreshness_(rows,people,batch('2026-12-03T11:02:34'),'2026-12-07T14:00:00').updatedAt,'2026-12-03T11:02:34');});
test('daily recalculation, reordering and duplicate import keep the original update time',()=>{
  const {c,save}=setup(),r=[...rows,{...rows[0],notice_uid:'SECOND'}];
  const initial=c.sourceFreshness_(r,people,batch('2026-12-03T11:02:34'),'2026-12-07T14:00:00');save(initial);
  const next=c.sourceFreshness_([...r].reverse().map(x=>({...x,days:-8,snapshot_at:'2026-12-08',last_batch:'NEW'})),people,batch('2026-12-08T09:00:00'),'2026-12-08T09:05:00');
  assert.equal(next.updatedAt,initial.updatedAt);assert.equal(next.hash,initial.hash);
});
test('changed source after a new confirmed import uses that import time',()=>{
  const {c,save}=setup();save(c.sourceFreshness_(rows,people,batch('2026-12-03T11:02:34'),'2026-12-07T14:00:00'));
  assert.equal(c.sourceFreshness_([...rows,{...rows[0],notice_uid:'NEW'}],people,batch('2026-12-08T09:00:00'),'2026-12-08T09:05:00').updatedAt,'2026-12-08T09:00:00');
});
test('manual source changes get their observed change time; repeated sync keeps it',()=>{
  const {c,save}=setup(),b=batch('2026-12-03T11:02:34');save(c.sourceFreshness_(rows,people,b,'2026-12-07T14:00:00'));
  const changed=[{...rows[0],reported_date:'2026-12-07'}],next=c.sourceFreshness_(changed,people,b,'2026-12-07T14:10:00');
  assert.equal(next.updatedAt,'2026-12-07T14:10:00');save(next);assert.equal(c.sourceFreshness_(changed,people,b,'2026-12-08T10:00:00').updatedAt,next.updatedAt);
});
test('missing import time stays unknown and unrelated payment batches do not mark notices current',()=>{
  const {c}=setup();assert.equal(c.sourceFreshness_(rows,people,[],'2026-12-07T14:00:00').updatedAt,'');
  assert.equal(c.sourceFreshness_(rows,people,[...batch('2026-12-03T11:02:34'),{kind:'PAY',status:'CONFIRMED',imported_at:'2026-12-07T12:00:00'}],'2026-12-07T14:00:00').updatedAt,'2026-12-03T11:02:34');
});
test('invalid calendar timestamps rejected',()=>{const {c}=setup();assert.equal(c.importTime_('2026-02-30T10:00:00'),'');assert.equal(c.importTime_('not a date'),'');});
