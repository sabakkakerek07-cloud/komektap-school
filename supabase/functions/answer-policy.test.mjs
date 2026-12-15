import test from 'node:test';
import assert from 'node:assert/strict';
import { matchesAnswer } from './_shared/answer-policy.ts';
import { auditQuestions } from './generate-homework/quality.ts';
for(const [expected,actual,result] of [['алма','алса',true],['Алма',' «АЛМА!» ',true],['алма','алмұрт',false],['15','16',false],['барды','бармады',false],['алма','',false]]){
 test(`${expected} / ${actual} => ${result}`,()=>assert.equal(matchesAnswer(expected,actual),result));
}
for(const prompt of ['Жауабыңды дәлелде.','Неліктен екенін түсіндір.','Өз ойыңды жаз.'])test('rejects extra reasoning demand: '+prompt,()=>assert.equal(auditQuestions([{prompt,choices:[],answer:'алма'}],'text'),false));
test('accepts a direct question',()=>assert.equal(auditQuestions([{prompt:'Жемістің атауын жаз.',choices:[],answer:'алма'}],'text'),true));
const handlers=[];
globalThis.Deno={env:{get:key=>({SUPABASE_URL:'https://db.example',SUPABASE_SERVICE_ROLE_KEY:'test',OPENAI_API_KEY:'test'}[key])},serve:handler=>handlers.push(handler)};
await import('./grade-examples/index.ts');
for(const [answer,meaningCorrect,modelScore,want] of [['алса',false,0,10],['алма',false,6,10],['АЛМА!',false,5,10],['алмұрт',false,0,0],['алма жемісі',true,6,10],['',false,0,0]]){
 test('grading saves content-first score for '+JSON.stringify(answer),async()=>{
 let saved;
 globalThis.fetch=async(url,init)=>{
  if(url.includes('cron_valid'))return Response.json(true);
  if(url.includes('ai_claim'))return Response.json({homework_id:'h',student:'s',topic:'Жеміс',questions:[{id:'1',prompt:'Жемісті ата.',choices:[]}],marking_key:{'1':{answer:'алма',explanation:'Дәлелде, толық сөйлеммен жаз.'}},answers:{'1':answer}});
  if(url.includes('ai_finish')){saved=JSON.parse(init.body);return Response.json(true);}
  if(url.includes('api.openai.com'))return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify({items:[{id:'1',score:modelScore,meaningCorrect,mistake:modelScore<10?'Қате жауап.':'',correction:'алма',explanation:'Жемістің атауы тексерілді.'}]})}}]});
  throw Error('Unexpected request');
 };
 const response=await handlers[0](new Request('https://db.example/functions/v1/grade-examples',{method:'POST',headers:{'x-komektap-cron':'a'.repeat(64)}}));
 assert.equal(response.status,200);assert.equal(saved.p_score,want);
 if(want===10)assert.equal(saved.p_feedback[0].mistake,'');
 });
}
