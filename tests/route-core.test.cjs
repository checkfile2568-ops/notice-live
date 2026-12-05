const {test} = require('node:test');
const assert = require('node:assert/strict');
const C = require('../planner/core.js');
const a = {house:'12/3', moo:'2', tambon:'ห้วยโป่ง', amphoe:'โคกสำโรง'};
test('Thai digits match while house suffix and district stay significant', () => {
  const loc = {houseNum:'๑๒/๓', moo:'๐๒', tambon:'ต.ห้วยโป่ง', amphoe:'อ.โคกสำโรง', lat:14.8, lng:100.7};
  assert.equal(C.matches(a,[loc]).length,1);
  assert.equal(C.matches({...a,house:'12'},[loc]).length,0);
  assert.equal(C.matches({...a,amphoe:'เมืองลพบุรี'},[loc]).length,0);
  assert.equal(C.matches({...a,moo:''},[loc]).length,0);
});
test('group same complete address, preserve every notice and earliest deadline', () => {
  const out=C.group([{...a,caseNo:'DEMO-1',days:3},{...a,caseNo:'DEMO-2',days:-2},{...a,amphoe:'เมืองลพบุรี'}]);
  assert.equal(out.length,2);assert.equal(out[0].rows.length,2);assert.equal(out[0].days,-2);
  assert.equal(C.group([{house:'12'},{house:'12'}]).length,2);
});
test('ambiguous coordinates retained, exact duplicate coordinates merged', () => {
  const loc={houseNum:a.house,moo:a.moo,tambon:a.tambon,amphoe:a.amphoe,lat:14.8,lng:100.7};
  assert.equal(C.matches(a,[loc,{...loc},{...loc,lat:14.81}]).length,2);
});
test('invalid or blank coordinates rejected', () => {
  for(const p of [{lat:'',lng:100},{lat:null,lng:100},{lat:NaN,lng:100},{lat:91,lng:100},{lat:0,lng:0}])assert.equal(C.coord(p),false);
});
test('approximate planning returns all stops exactly once with optional return', () => {
  const start={lat:14.8,lng:100.7},points=[{lat:14.9,lng:100.7},{lat:14.81,lng:100.7},{lat:14.85,lng:100.7}];
  const r=C.approximate(start,points,false),back=C.approximate(start,points,true);
  assert(C.permutation(r.order,3));assert.equal(r.order[0],1);assert(r.estimated);assert(back.distanceMeters>r.distanceMeters);
  assert.equal(C.permutation([0,0,2],3),false);assert.equal(C.permutation([1,2],3),false);
});
