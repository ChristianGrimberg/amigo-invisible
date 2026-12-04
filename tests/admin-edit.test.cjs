const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname,'../scripts/support.js'),'utf8');
const rules = import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
const today='2026-12-04';
for (const [date,locked] of [['2026-12-03',true],[today,true],['2026-12-05',false]]) {
  test('cupo con cierre '+date,async()=>{
    const {adminEditRules}=await rules;
    assert.equal(adminEditRules({close_date:date,drawn:false},date,today).capacityLocked,locked);
  });
}
test('cambiar cierre de realizado exige confirmación incluso hoy',async()=>{
  const {adminEditRules}=await rules;
  const row={close_date:'2026-12-03',drawn:true};
  for(const date of [today,'2026-12-05']) assert.deepEqual(adminEditRules(row,date,today),{capacityLocked:false,resetRequired:true});
  assert.deepEqual(adminEditRules(row,row.close_date,today),{capacityLocked:true,resetRequired:false});
});
test('reprogramar pendiente habilita cupo sin anular',async()=>{
  const {adminEditRules}=await rules;
  assert.deepEqual(adminEditRules({close_date:today,drawn:false},'2026-12-05',today),{capacityLocked:false,resetRequired:false});
});
