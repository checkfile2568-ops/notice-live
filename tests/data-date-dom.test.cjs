const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {JSDOM}=require('jsdom');
function setup(){return new JSDOM(fs.readFileSync(__dirname+'/../index.html','utf8'),{url:'https://test.example/notice-live/',runScripts:'dangerously',beforeParse(w){w.matchMedia=()=>({matches:true});w.scrollTo=()=>{};}});}
const fixture={role:'ADMIN',name:'ทดสอบ',today:'2026-12-07',through:'2026-12-03',stamp:'2026-12-07T15:00:00',dataUpdatedAt:'2026-12-03T11:03:20',officers:[],rows:[]};
test('header shows import date and stays identical after a newer sync',()=>{
  const dom=setup(),w=dom.window;
  try{
    w.eval('data='+JSON.stringify(fixture)+';render();');
    const first=w.document.getElementById('sourceDate').textContent;
    assert.match(first,/ข้อมูลอัปเดตล่าสุด:/);assert.match(first,/3 ธ.ค. 2569 11:03 น./);
    assert(!w.document.getElementById('syncDate').textContent.includes('15:00'));
    w.eval('data.stamp="2026-12-08T16:00:00";render();');
    assert.equal(w.document.getElementById('sourceDate').textContent,first);
  } finally {w.close();}
});
test('missing source timestamp does not fall back to sync date or today',()=>{
  const dom=setup(),w=dom.window;
  try{w.eval('data='+JSON.stringify({...fixture,dataUpdatedAt:''})+';render();');assert.equal(w.document.getElementById('sourceDate').textContent,'ข้อมูลอัปเดตล่าสุด: ยังไม่ทราบวันเวลานำเข้า');}finally{w.close();}
});
