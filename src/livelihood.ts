import {stage} from './frontier'
import type {ValleyKind} from './valley'
import type {Village,Worker} from './village'
import type {Result} from './journal'

export const items=['grain','fish','fruit','water'] as const
export type Item=typeof items[number]
type Pantry=Record<Item,number>
const stores=(initial=0):Pantry=>({grain:initial,fish:0,fruit:0,water:initial})
const fresh=()=>({
  hunger:0,thirst:0,health:100,discontent:0,warning:false,pending:false,
  away:0,recovery:0
})
type Resident=ReturnType<typeof fresh>
export function newLife(){
  // Opening trail rations appear once in the receipts column.
  return {day:0,stock:stores(12),incoming:stores(12),outgoing:stores(),
    people:{} as Record<string,Resident>,events:[] as string[]}
}
export function condition(v:Village,w:Worker){
  return v.life.people[w.name]??fresh()
}
export function arrived(v:Village,w:Worker){
  v.life.people[w.name]??=fresh()
}
export const valleyCount=(v:Village,kind:ValleyKind)=>v.valley.lots.reduce((sum,l)=>sum+Number(l.stage===4&&l.kind===kind),0)
const capacity=(n:number)=>n===0?36:60+12*(n-1)
export function supplies(v:Village){
  const {grain,fruit,fish,water}=v.life.stock
  return {food:grain+fruit+fish,water,foodCap:capacity(valleyCount(v,'granary')),waterCap:capacity(valleyCount(v,'cistern'))}
}
const quantity=(n:number)=>Number.isSafeInteger(n)&&n>=0
export function deposit(v:Village,item:Item,n:number){
  if(!quantity(n))return 0
  const {food,water,foodCap,waterCap}=supplies(v)
  const accepted=Math.min(n,Math.max(0,item==='water'?waterCap-water:foodCap-food))
  v.life.stock[item]+=accepted
  v.life.incoming[item]+=accepted
  return accepted
}
export function withdraw(v:Village,item:Item,n:number){
  if(!quantity(n))return 0
  const used=Math.min(n,v.life.stock[item])
  v.life.stock[item]-=used
  v.life.outgoing[item]+=used
  return used
}
function notice(v:Village,line:string){
  v.life.events.unshift('第'+v.life.day+'日 · '+line)
  v.life.events.length=Math.min(v.life.events.length,12)
}
// A household share is the trimmings kept while packing each market crate.
// The trade manifest and the bread rack continue to track whole consignments.
export function provision(v:Village,kind:'store'|'land'|'fill'|'orchard'){
  if(kind==='fill')deposit(v,'water',v.renewal.built.well?6:4)
  if(kind==='store')deposit(v,'grain',1+valleyCount(v,'mill'))
  if(kind==='land')deposit(v,'fish',1)
  if(kind==='orchard')deposit(v,'fruit',1)
}
function eat(v:Village){
  return withdraw(v,'fish',1)||withdraw(v,'fruit',1)||withdraw(v,'grain',1)
}
function provisionDay(v:Village){
  const mouths=v.team.length
  if(stage(v,0)===4)deposit(v,'fruit',2)
  if(stage(v,1)===4)deposit(v,'water',4)
  if(stage(v,2)===4)deposit(v,'fish',2)
  if(stage(v,3)===4&&v.life.day%3===0)v.pantry.tools=Math.min(36,v.pantry.tools+6)
  deposit(v,'fruit',3*valleyCount(v,'garden'))
  deposit(v,'water',4*valleyCount(v,'cistern'))
  if(v.climate?.weather==='雨')deposit(v,'water',mouths)
  const trade=3*valleyCount(v,'market')
  if(!trade)return
  const {food,water}=supplies(v)
  const meals=Math.min(trade,mouths-food,Math.floor((water-mouths)/2))
  const drinks=Math.min(trade,mouths-water,Math.floor((food-mouths)/2))
  if(meals>0){
    withdraw(v,'water',2*meals)
    deposit(v,'grain',meals)
    notice(v,'集市用 '+2*meals+' 份余水换回 '+meals+' 份粮食')
  }else if(drinks>0){
    for(let n=0;n<2*drinks;n++)eat(v)
    deposit(v,'water',drinks)
    notice(v,'集市用 '+2*drinks+' 份余粮换回 '+drinks+' 份饮水')
  }
}
const percent=(n:number)=>Math.min(100,Math.max(0,n))
const eastWorker=(w:Worker)=>w.role==='园丁'||w.role==='匠人'
// Keep the forester, ship suppliers, one farmer and one workshop operator
// on duty. A relief worker can leave only once their current load is safe.
function canLeave(v:Village,w:Worker){
  const group=w.role==='农人'?(p:Worker)=>p.role==='农人':eastWorker(w)?eastWorker:undefined
  return !!group&&v.team.some(p=>p!==w&&group(p)&&!condition(v,p).pending)
}
export function departures(v:Village){
  if(!v.life.day||v.incident||v.work!=='idle')return
  for(const w of v.team){
    const p=condition(v,w)
    if(!p.pending||w.cargo||w.freight||w.job||w.path.length||w.order!==undefined||w.batch!==undefined||
      w.westbound||v.coop.rack===w.name)continue
    p.pending=false
    if(!canLeave(v,w))continue
    p.away=1;p.recovery=0
    w.stalled=0;w.elapsed=0;w.fed=0
    v.team.splice(v.team.indexOf(w),1)
    notice(v,w.name+'暂时离村。连续两天结余够全村再吃喝一天，就会回来。')
    return
  }
}
function recover(v:Village){
  const {food,water}=supplies(v)
  const enough=food>=v.team.length+1&&water>=v.team.length+1
  for(const [name,p] of Object.entries(v.life.people)){
    if(!p.away)continue
    p.away++
    p.recovery=enough?p.recovery+1:0
    if(p.recovery<2)continue
    Object.assign(p,{away:0,recovery:0,warning:false,pending:false,discontent:35,hunger:0,thirst:0,health:75})
    notice(v,name+'看见村里已连续两天备足水粮，准备回来。')
  }
}

// The journal calls this once for each genuinely settled date. Animation,
// offline time, extra tasks and opening a book cannot consume daily supplies.
export function settleNeeds(v:Village,result:Result){
  const life=v.life
  life.day++
  provisionDay(v)
  const clinic=valleyCount(v,'clinic'),lodge=valleyCount(v,'lodge')
  const medicine=clinic?10+5*(clinic-1):0
  const comfort=clinic?5+2*(clinic-1):0
  const lodging=lodge?4+2*(lodge-1):0
  // Prioritise those with the greatest need. Rotate ties instead of putting
  // the last name in the roster at risk at every meal.
  const n=v.team.length,offset=(life.day-1)%n
  const line=v.team.slice(offset).concat(v.team.slice(0,offset))
  const fed=new Set<Worker>(),drank=new Set<Worker>()
  for(const w of [...line].sort((a,b)=>condition(v,b).hunger-condition(v,a).hunger))if(eat(v))fed.add(w)
  for(const w of [...line].sort((a,b)=>condition(v,b).thirst-condition(v,a).thirst))if(withdraw(v,'water',1))drank.add(w)
  notice(v,'供餐 '+fed.size+'/'+n+'，供水 '+drank.size+'/'+n)
  const leaving:Worker[]=[]
  for(const w of line){
    const p=condition(v,w)
    const hungry=!fed.has(w),thirsty=!drank.has(w)
    const shortage=hungry||thirsty
    p.hunger=percent(p.hunger+(hungry?32:-60))
    p.thirst=percent(p.thirst+(thirsty?38:-65))
    p.health=percent(p.health+(shortage?-(hungry?8:0)-(thirsty?12:0):7+lodging)+medicine)
    const hardship=(hungry?15:0)+(thirsty?18:0)-(shortage&&w.traits.includes('从容')?4:0)
    const impact=result==='失约'?10:result==='完成'?-5:0
    p.discontent=percent(p.discontent+impact+(shortage?hardship:-7)-comfort)
    // A warning always precedes departure by at least one settlement.
    const warned=p.warning
    p.warning=p.discontent>=65
    if(!p.warning||p.discontent<85||!shortage)p.pending=false
    if(p.warning&&!warned)notice(v,w.name+'不满达到 '+p.discontent+'，需要尽快补给。')
    if(warned&&p.discontent>=85&&shortage&&canLeave(v,w))leaving.push(w)
  }
  recover(v)
  const out=Object.values(life.people).filter(p=>p.pending||p.away).length
  if(out<2&&!v.team.some(w=>condition(v,w).pending)){
    const candidate=leaving.sort((a,b)=>condition(v,b).discontent-condition(v,a).discontent)[0]
    if(candidate){
      condition(v,candidate).pending=true
      notice(v,candidate.name+'准备交接手里的活，随后离村。')
    }
  }
  departures(v)
}
export function validLife(v:Village,roster:Worker[]){
  const l=v.life
  if(!l||!quantity(l.day)||!l.stock||!l.incoming||!l.outgoing||
    !l.people||Array.isArray(l.people)||!Array.isArray(l.events)||l.events.length>12||
    !l.events.every(s=>typeof s==='string'&&s.length<180))return false
  for(const item of items){
    const [held,received,sent]=[l.stock[item],l.incoming[item],l.outgoing[item]]
    if(![held,received,sent].every(quantity)||held!==received-sent)return false
  }
  const {food,water,foodCap,waterCap}=supplies(v)
  if(food>foodCap||water>waterCap||v.team.some(w=>!Object.hasOwn(l.people,w.name)))return false
  let missing=0
  for(const [name,p] of Object.entries(l.people)){
    const w=roster.find(r=>r.name===name)
    if(!w||!p||![p.hunger,p.thirst,p.health,p.discontent].every(x=>quantity(x)&&x<=100)||
        ![p.away,p.recovery].every(quantity)||p.away>l.day||p.recovery>1||p.recovery>p.away||
        typeof p.pending!=='boolean'||p.warning!==(p.discontent>=65))return false
    if(p.away||p.pending){
      if(++missing>2||!p.warning||p.discontent<85||!canLeave(v,w))return false
      if(p.away&&(v.team.includes(w)||p.pending||w.cargo||w.freight||w.job||w.path.length||
        w.order!==undefined||w.batch!==undefined||w.westbound))return false
      if(p.pending&&!v.team.includes(w))return false
    }
  }
  return true
}
