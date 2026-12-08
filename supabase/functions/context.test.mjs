import test from 'node:test';
import assert from 'node:assert/strict';
import { selectMaterials } from './generate-homework/context.ts';
test('retrieval preserves curriculum and relevant book context within a bounded budget',()=>{
  const result=selectMaterials([
    {name:'irrelevant',kind:'book',excerpt:'Мүлде басқа бөлім.'},
    {name:'book',kind:'book',excerpt:'Зат есім туралы түсіндірме. '.repeat(150)},
    {name:'ktp',kind:'ktp',excerpt:'5.4.2.1 Зат есім тақырыбының оқу мақсаты.'},
    ...Array.from({length:14},(_,i)=>({name:String(i),kind:'book',excerpt:'Толық мәтін. '.repeat(300)}))
  ],'Зат есім',4000);
  assert.equal(result[0].name,'ktp');assert.equal(result[1].name,'book');
  assert.ok(result.reduce((sum,p)=>sum+p.excerpt.length,0)<=4000);
});
test('invalid material inputs cannot crash generation',()=>{
  assert.deepEqual(selectMaterials(null,'Тақырып'),[]);
  assert.deepEqual(selectMaterials([null,1,{}, {excerpt:123}],'Тақырып'),[]);
});
