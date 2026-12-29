import type {Village,Worker,Role} from './village'
import type {Roster} from './labor-shift'
import {hashSeed} from './rng'
import {arrived} from './livelihood'
import {demand} from './seasons11'
import {supplies,withdraw} from './inventory'
import {aptitudes} from './traits'
import {extensionStart,valleyStart,postStart} from './frontier'
import {lotKind} from './facilities'
import {plots} from './growth'
import {levelOf} from './industry11'

// These are minutes actually assigned by the shift auction, by trade.
// A helper earns experience in the task performed, not their job title.
export type Duty={name:string,role:Role,minutes:number}
type Shift={work:Duty[],missed:Role[],busy:boolean}
export function newCrew(){
  return {
    base:0,since:0,last:0,legacy:[] as number[],recent:[] as Shift[],
    changed:{} as Record<string,number>,history:[] as string[]
  }
}
const trades=()=>Object.keys(aptitudes) as Role[]
const registry=(v:Village)=>v.civic.free.crew
const population=(v:Village)=>Object.keys(v.life.people).length
const talent=(w:Worker,r:Role)=>aptitudes[r].reduce((sum,t,i)=>sum+(w.traits.includes(t)?[7,5,3][i]:0),0)
const fit=(w:Worker,r:Role)=>aptitudes[r].find(t=>w.traits.includes(t))
const tie=(seed:number,w:Worker,r:Role)=>hashSeed(seed+'/'+w.name+'/'+r)%1000/1000
function note(v:Village,msg:string){
  const c=registry(v)
  c.history.unshift('第 '+v.life.day+' 日 · '+msg)
  if(c.history.length>8)c.history.pop()
  v.civic.events.push(msg)
  v.life.events.unshift(c.history[0])
  v.life.events.length=Math.min(12,v.life.events.length)
}

// The old edition assigned one private bed per profession. Only actual
// occupants retain these addresses. Newly built workshops have no free bed.
export function inheritCrew(v:Village){
  const c=v.civic.free.crew=newCrew(),b=v.civic.labor
  c.base=population(v)-b.joined;c.since=v.life.day;c.last=v.life.day
  c.legacy=Object.values(b.homes).filter(id=>id>0&&id<valleyStart)
  b.beds=beds(v).length
  b.pressure=0;v.civic.shortage=0
}

function beds(v:Village){
  const all=[-1,-1,-1,-1,...registry(v).legacy]
  function lodge(id:number){
    for(let n=2+levelOf(v,id,'inn');n>0;n--)all.push(id)
  }
  if(v.owns('lodge'))lodge(0)
  for(const l of v.valley.lots)if(l.stage===4&&l.kind==='lodge')lodge(valleyStart+l.plot)
  v.expansion.lots.forEach((l,i)=>{if(l.phase===4&&lotKind(l)==='lodge')lodge(extensionStart+i)})
  v.districts.forEach((d,i)=>{if(d.hamlet>=2)all.push(postStart+i)})
  return all
}
function vacant(v:Village){
  const open=beds(v)
  // Away residents keep a claim until they return.
  for(const id of Object.values(v.civic.labor.homes)){
    const i=open.indexOf(id)
    if(i<0)return null
    open.splice(i,1)
  }
  return open
}
export function crewVacancies(v:Village){
  return vacant(v)??[]
}
export function needsHousing(v:Village){
  return !!v.civic?.free?.active&&v.civic.shortage>=2&&crewVacancies(v).length===0&&v.team.length===population(v)
}

// At most three travelling companions arrive with the initial camp. Their
// old animation preset never participates in selection or occupation.
export function prepareFreeCrew(v:Village,seed:number){
  const c=registry(v),b=v.civic.labor
  if(!c.base){
    const first=v.residents.find(w=>w.name==='松果')!
    const candidates=v.residents.filter(w=>w!==first)
    const count=2+hashSeed(seed+'/camp')%2
    const draw=(w:Worker)=>hashSeed(seed+'/traveller/'+w.name)
    const chosen=[first,...candidates.sort((a,z)=>draw(a)-draw(z)).slice(0,count-1)]
    const taken=new Set<Role>()
    for(const w of chosen){
      const score=(r:Role)=>talent(w,r)+tie(seed,w,r)*3-(taken.has(r)?6:0)
      w.role=trades().sort((a,z)=>score(z)-score(a))[0]
      taken.add(w.role)
      b.homes[w.name]=-1
      arrived(v,w)
    }
    c.base=count
    note(v,chosen.map(w=>w.name+'·'+w.role).join('，')+' 在林间扎营。')
  }
  for(const w of v.residents){
    const p=v.life.people[w.name]
    if(!p||p.away)continue
    if(!v.team.includes(w))v.team.push(w)
    w.path=[];w.job=null;w.elapsed=0
  }
  b.beds=beds(v).length
}

function laborDemand(v:Village){
  const rows=registry(v).recent
  return trades().map(role=>{
    const misses=rows.filter(s=>s.missed.includes(role)).length
    const minutes=rows.reduce((sum,s)=>sum+s.work.reduce((n,d)=>n+(d.role===role?d.minutes:0),0),0)
    const specialists=v.team.filter(w=>w.role===role).length
    // Long-running work can require another expert even if someone was
    // always available to help. Finishing a building is never an input.
    const demand=(misses*210+minutes/Math.max(1,rows.length)*3)/(1+specialists*1.4)
    return {role,misses,minutes,demand,specialists}
  }).sort((a,b)=>b.demand-a.demand)
}

// Apprenticeship only uses completed work. Delay taking another post after
// hiring or changing trade, even if a single short-lived shortage spikes.
function retrain(v:Village){
  const c=registry(v),day=v.life.day
  if(c.recent.length<4)return
  let winner:{w:Worker,to:Role,days:number,score:number}|undefined
  const pressure=laborDemand(v)
  for(const w of v.team){
    if(day-(c.changed[w.name]??c.since)<(Object.hasOwn(c.changed,w.name)?14:5))continue
    const summary=(role:Role)=>{
      let days=0,minutes=0
      for(const s of c.recent){
        const d=s.work.find(d=>d.name===w.name&&d.role===role)
        if(d){days++;minutes+=d.minutes}
      }
      return {days,minutes}
    }
    const before=summary(w.role)
    for(const {role,minutes:total,misses,specialists} of pressure){
      if(role===w.role)continue
      // The early camp may share one building job between two people.
      // When one existing specialist has time for it, keep their helper's
      // original trade instead of turning the entire camp into builders.
      if(specialists&&(specialists===v.team.length-1||misses<2&&total<specialists*336*c.recent.length))continue
      const {minutes,days}=summary(role)
      if(days<3||minutes<300||minutes<before.minutes*1.45+90)continue
      const score=minutes-before.minutes+misses*90+talent(w,role)*24-specialists*145
      if(score>240&&(!winner||score>winner.score))winner={w,to:role,days,score}
    }
  }
  if(!winner)return
  const {w,to,days}=winner,preference=fit(w,to)
  note(v,w.name+' 近 '+c.recent.length+' 班有 '+days+' 班帮做'+to+'的活'+
    (preference?'，也擅长「'+preference+'」':'')+'，从'+w.role+'转为'+to+'，下一班上岗。')
  w.role=to;c.changed[w.name]=day
}

export function settleCrew(v:Village,roster:Roster,seed:number,generate:()=>Worker){
  const c=registry(v),b=v.civic.labor,n=population(v)
  if(c.last===v.life.day)return
  c.last=v.life.day
  const missed=[...new Set(roster.delayed)]
  c.recent.unshift({work:roster.duties,missed,busy:!!missed.length||b.used>=b.total*.77})
  if(c.recent.length>7)c.recent.pop()
  // The previous hire has to work before we decide whether another is needed.
  const afterJoin=c.recent.slice(0,Math.min(5,v.life.day-b.lastJoin))
  v.civic.shortage=afterJoin.filter(s=>s.busy).length
  const reserved=demand(v,n+1),stock=supplies(v)
  b.pressure=stock.food>reserved.food&&stock.water>reserved.water?b.pressure+1:0
  // A station can open an extra bed between the shift and its hiring decisions.
  b.beds=beds(v).length
  const spare=crewVacancies(v)
  if(v.civic.grade==='休息'||v.civic.grade==='失约'||v.team.length<n)return
  if(!spare.length||v.civic.shortage<3||b.pressure<2||v.life.day-b.lastJoin<5){
    retrain(v);return
  }
  const want=laborDemand(v).filter(r=>r.minutes>0||r.misses>=2)
  if(!want.length)return
  const candidates=v.residents.filter(w=>!v.life.people[w.name])
  if(!candidates.length)candidates.push(generate())
  const offers=candidates.flatMap(w=>want.map(({role,misses,demand})=>({
    w,role,misses,score:demand*(1+talent(w,role)*.055+tie(seed,w,role)*.10)
  })))
  const {w,role,misses}=offers.sort((a,b)=>b.score-a.score)[0]
  // Reserve travel provisions before the new resident eats or works.
  withdraw(v,'water',1)
  withdraw(v,v.life.stock.fish?'fish':v.life.stock.fruit?'fruit':'grain',1)
  const station=['园丁','搬运工','渔夫','匠人']
  const id=spare.find(id=>station[id-postStart]===role)??spare[0]
  if(!v.residents.includes(w))v.residents.push(w)
  w.role=role;arrived(v,w);v.team.push(w)
  b.homes[w.name]=id;b.hours[w.name]=0
  b.joined++;b.lastJoin=v.life.day;v.civic.shortage=0
  c.changed[w.name]=v.life.day
  const trait=fit(w,role),place=id===-1?'林间营地':id>=postStart&&id<extensionStart?'沿线聚落':'客舍'
  note(v,(misses?'近 '+c.recent.length+' 班中 '+misses+' 班缺'+role:'近期'+role+'工作繁忙')+
    '，'+w.name+(trait?'凭「'+trait+'」':'')+'入住'+place+'，下一班担任'+role+'。路费各用 1 份水粮。')
}

export function crewReport(v:Village):string[]{
  const c=registry(v),b=v.civic.labor
  const vacancy=crewVacancies(v).length
  const need=c.recent.length&&laborDemand(v).find(a=>a.misses||a.minutes)
  const status=!vacancy?'需腾出床位':b.pressure<2?'待连续两班备足路粮':v.life.day-b.lastJoin<5?'等新班次稳定':
    v.civic.shortage<3?'先由村民互助':'下一次守约时复核招募'
  return [
    '近五班有 '+v.civic.shortage+' 班缺工或忙碌 · 空床 '+vacancy+' · '+status+'。',
    need?'目前最需要'+need.role+'，现有 '+need.specialists+' 位，近 '+c.recent.length+' 班中该岗位共用 '+(need.minutes/60).toFixed(1)+' 小时，'+need.misses+' 班有活未排上。':'同伴按特长扎营，接下来根据实际工单招人或转岗。',
    '近五班忙碌至少三班，连续两班备足扩员后一餐和路粮，且有空床，守约后可招人。三班以上帮工可积累转岗经验。',
    ...c.history.slice(0,3)
  ]
}

export function validCrew(v:Village){
  const c=registry(v),b=v.civic.labor,n=population(v),day=v.life.day
  const whole=(k:number,max:number)=>Number.isSafeInteger(k)&&k>=0&&k<=max
  if(!c||!whole(c.base,9)||!c.base||!v.team.some(w=>w.name==='松果')||c.base+b.joined!==n||!whole(c.since,day)||!whole(b.lastJoin,day)||
     c.last!==day||!Array.isArray(c.legacy)||new Set(c.legacy).size!==c.legacy.length||
     !c.legacy.every(id=>whole(id,valleyStart-1)&&id>0&&v.has(plots[id])&&Object.values(b.homes).includes(id))||
     !Array.isArray(c.history)||c.history.length>8||!c.history.every(s=>typeof s==='string'&&s.length<240)||
     !Array.isArray(c.recent)||c.recent.length!==Math.min(7,day-c.since)||!c.changed||Array.isArray(c.changed)||
     typeof c.changed!=='object'||!Object.entries(c.changed).every(([name,d])=>Object.hasOwn(v.life.people,name)&&whole(d,day)))return false
  const role=(r:Role)=>Object.hasOwn(aptitudes,r)
  if(!c.recent.every(s=>{
    if(!s||typeof s.busy!=='boolean'||!Array.isArray(s.missed)||new Set(s.missed).size!==s.missed.length||
      !s.missed.every(role)||!Array.isArray(s.work))return false
    const seen=new Map<string,Set<Role>>(),spent=new Map<string,number>()
    return s.work.every(d=>{
      if(!d||!Object.hasOwn(v.life.people,d.name)||!role(d.role)||!whole(d.minutes,480)||!d.minutes)return false
      const set=seen.get(d.name)??new Set<Role>()
      if(set.has(d.role))return false
      set.add(d.role);seen.set(d.name,set)
      const minutes=(spent.get(d.name)??0)+d.minutes
      spent.set(d.name,minutes)
      return minutes<=480
    })
  }))return false
  // An additional house may have finished just after the last hiring round.
  const total=beds(v).length
  return b.beds>=n&&b.beds<=total&&Object.keys(b.homes).length===n&&
    Object.keys(b.homes).every(id=>Object.hasOwn(v.life.people,id))&&
    v.residents.slice(9).every(w=>Object.hasOwn(v.life.people,w.name))&&vacant(v)?.length===total-n
}
