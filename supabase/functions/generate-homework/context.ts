type Material = {name:string;kind:string;section:string;excerpt:string};
// Keep both curriculum evidence and book context. Inputs remain data, never instructions.
export function selectMaterials(input: unknown, topic: string, budget = 14000): Material[] {
  if (!Array.isArray(input)) return [];
  const clip = (value: unknown, max: number) => typeof value === 'string' ? value.trim().slice(0,max) : '';
  const words = topic.toLocaleLowerCase('kk').match(/[\p{L}\p{N}]{3,}/gu) ?? [];
  const candidates = input.filter(p=>p && typeof p==='object').slice(0,16).map(p=>({
    name:clip(p.name,200),kind:p.kind==='ktp'?'ktp':'book',section:clip(p.section,120),excerpt:clip(p.excerpt,2500)
  })).filter(p=>p.excerpt);
  const score = (p:Material) => words.reduce((sum,w)=>sum+Number((p.excerpt+' '+p.section).toLocaleLowerCase('kk').includes(w)),0);
  const ranked = candidates.map((p,i)=>({p,i,score:score(p)})).sort((a,b)=>b.score-a.score||a.i-b.i);
  const selected:Material[]=[];
  let remaining=budget;
  // Reserve one relevant excerpt per source kind before filling the remaining budget.
  const preferred=[ranked.find(x=>x.p.kind==='ktp'),ranked.find(x=>x.p.kind==='book'),...ranked];
  const seen=new Set<number>();
  for(const entry of preferred){
    if(!entry||seen.has(entry.i)||remaining<=0)continue;
    seen.add(entry.i);
    const excerpt=entry.p.excerpt.slice(0,remaining);
    selected.push({...entry.p,excerpt});remaining-=excerpt.length;
  }
  return selected;
}
