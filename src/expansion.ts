import {guilds,lotName,type Craft} from './facilities'
import {expandingStorage} from './industry11'
import {demand} from './seasons11'
import {popularity} from './land11'
import type {Result} from './journal'
import {annexCount,foodBacklog,supplies,valleyCount} from './inventory'
import {nextParcel,validParcel,type Parcel} from './land-planner'
import {valleyBuilt,valleyKinds,valleyNames,valleyPlots,valleyStages,wishes,type ValleyKind} from './valley'
import type {Village} from './village'
import {cropYield,flourTrip} from './affinity10'
import {plannedLength,walkLength} from './paths10'

export type Signal=ValleyKind|Craft|keyof typeof guilds|'waterBacklog'|'housing'|'foodReserve'|'waterReserve'|'winterCrop'|'flourRoad'|'depotWatch'
export const kindFor=(s:Signal):ValleyKind=>{
  if(s==='packing')return 'market'
  if(s==='canteen'||s==='toolshop')return 'mill'
  if(s==='orchard'||s==='apiary')return 'garden'
  if(s==='bakery'||s==='forge')return 'mill'
  if(s==='nursery')return 'garden'
  if(s==='repair')return 'mill'
  if(s==='caravan')return 'market'
  if(s==='guest')return 'lodge'
  if(s==='waterBacklog'||s==='waterReserve')return 'cistern'
  if(s==='foodReserve')return 'granary'
  if(s==='winterCrop')return 'garden'
  if(s==='flourRoad')return 'mill'
  if(s==='depotWatch')return 'guard'
  return s==='housing'?'lodge':s
}
export type ExtensionLot=Parcel & {
  kind:ValleyKind,phase:number,signal:Signal,reason:string,hits:number,
  // Successful journal dates, independent of animation time or the calendar.
  start:number,turn:number
}
export function newExpansion(){
  return {lots:[] as ExtensionLot[],recent:[] as Signal[][],blocked:false}
}
const ready=(v:Village)=>v.completeTown&&valleyBuilt(v)===valleyPlots.length
function current(v:Village){
  const last=v.expansion.lots.at(-1)
  return last&&last.phase<4?last:undefined
}
export const pressure:Record<Signal,string>={
  packing:'船运忙碌，农货仍有积压',canteen:'过往车队增多，村里还有餐包结余',toolshop:'矿料和工具都有结余，可供应来往车队',
  orchard:'果树能补充鲜果',apiary:'蜂场能为果园授粉',bakery:'有谷物可加工成餐包',forge:'冶炼和修理需要合适的场地',
  nursery:'寒天加餐消耗储粮，种植户想增设越冬菜圃',repair:'矿车稳定供料，铁匠申请水力修造工具',
  caravan:'商队往来频繁，村里有余粮可换建材',guest:'客床将满，常有货车来村，需要为新住民增设客房',
  winterCrop:'果蔬鲜鱼偏少，入冬后本地产量难以供餐',flourRoad:'烤坊运粉绕远，可就近设磨坊',depotWatch:'沿线交货频繁，仓库还没有哨塔',
  foodReserve:'粮仓放不下七天储备、当日口粮和在途农货',waterReserve:'水仓放不下七天储备、当日饮水和在途清水',
  housing:'床位已满且持续缺工',cistern:'饮水不足两日',garden:'口粮不足两日',mill:'有谷待磨且口粮不足',
  granary:'粮仓将满、货车积压',market:'余粮滞运、工具紧缺',
  clinic:'村民带伤',lodge:'村民不满或离村',guard:'失窃后需要巡防',waterBacklog:'水仓将满、水车积压'
}
export const reason=(signal:Signal,hits:number)=>'近五次结算中有 '+hits+' 次'+pressure[signal]
const urgency:Record<Signal,number>={packing:58,canteen:58,toolshop:58,orchard:54,apiary:46,bakery:59,forge:61,nursery:66,repair:67,caravan:65,guest:63,winterCrop:69,flourRoad:63,depotWatch:62,foodReserve:55,waterReserve:55,housing:82,cistern:90,garden:80,mill:77,clinic:73,lodge:65,guard:63,granary:57,market:51,waterBacklog:47}

// Take a reading BEFORE the meal. A full cart can be unloaded as soon as
// someone eats, so looking only at the post-meal stock conceals congestion.
export function observeExpansion(v:Village):Signal[]{
  if(!ready(v)||current(v))return []
  const {food,water,foodCap,waterCap}=supplies(v),n=v.team.length
  const people=Object.values(v.life.people),alarm=v.watch.last
  const [forest,desert,snow]=v.districts
  const waterQueue=desert.pile+desert.cargo,foodQueue=forest.pile+forest.cargo+snow.pile+snow.cargo
  const markets=annexCount(v,'market')
  // Reserve one meal plus a week of consumption and room for current cargo.
  // Once that fits, a full store is healthy. A new cistern itself produces
  // water, so fullness alone would otherwise trigger a new one forever.
  const active=v.civic?.active
  const portions=demand(v,n)
  // Buffers cover the normal week and two rounds of the current seasonal
  // premium. A short snowstorm should not permanently double storage.
  const waterNeed=8*n+waterQueue+2*(portions.water-n)
  const foodNeed=8*n+(active?0:14*markets)+foodQueue+2*(portions.food-n)
  const kinds:Signal[]=[]
  // More empty workshops cannot solve a staffing problem. Fill vacant
  // beds and move existing hands before clearing another patch of forest.
  if(active&&v.civic.shortage>=2){
    if(v.civic.labor.beds<=people.length){
      const rooms=v.civic.land?.enabled&&v.civic.identity.scores[3]>=.35&&
        v.districts.reduce((sum,d)=>sum+d.trips,0)>=n&&!v.expansion.lots.some(l=>l.signal==='guest')
      kinds.push(rooms?'guest':'housing')
    }
    return kinds
  }
  if(water<2*portions.water)kinds.push('cistern')
  else if(water>=waterCap*.9&&waterQueue>waterCap-water&&waterCap<waterNeed)kinds.push('waterBacklog')
  if(food<2*portions.food){
    kinds.push('garden')
    if(v.life.stock.grain&&(!active||!valleyCount(v,'mill')))kinds.push('mill')
  }
  if(people.some(p=>p.health<80))kinds.push('clinic')
  if(people.some(p=>p.discontent>=40||p.away))kinds.push('lodge')
  if(alarm?.stolen&&v.watch.lastDay-alarm.day<=3)kinds.push('guard')
  if(foodBacklog(v)){
    if(food>=foodCap*.9&&foodCap<foodNeed)kinds.push('granary')
    if(food>=3*n+2&&v.pantry.tools<3&&(active?!valleyCount(v,'market'):markets<n-v.pantry.tools))kinds.push('market')
  }
  if(active){
    // A viable reserve needs a steady supply as well as storage. These
    // targets depend on residents and cargo. Building a warehouse does
    // not itself increase the desired reserve.
    // The fields and 2 fish make up the local winter supply. Cargo
    // and occasional orchard harvests are left out of this forecast.
    // Mature trades request a shared facility only with proven local
    // traffic and labour. Recheck every shift, even after a change of lead.
    if(v.civic.land?.enabled){
      const q=v.civic.identity,b=v.civic.labor
      const spare=q.week.reduce((n,d)=>n+8*d.hands-d.hours,0)
      const willing=(k:keyof typeof guilds)=>q.scores[guilds[k].branch]>=.38&&
        spare>=7*4&&!v.expansion.lots.some(l=>l.signal===k)
      if(willing('nursery')&&portions.food>n&&v.harvested>=n*3&&food<6*portions.food)kinds.push('nursery')
      if(willing('repair')&&v.pantry.repaired>=n&&v.districts[3].delivered>=2*n&&v.civic.ore>=2)kinds.push('repair')
      if(willing('caravan')&&v.ship.voyages>=n&&v.pantry.rations>=10&&v.wood<9)kinds.push('caravan')
      if(willing('guest')&&b.beds-people.length<=1&&q.week.some(d=>d.unfilled>0)&&
        v.districts.reduce((n,d)=>n+d.trips,0)>=n)kinds.push('guest')
    }
    const winter=cropYield(1,true)+cropYield(2,true)+cropYield(5,true)+2+
      cropYield(11,true)*valleyCount(v,'garden')
    if(n>winter&&v.life.stock.fruit+v.life.stock.fish<n/2&&!kinds.includes('garden'))kinds.push('winterCrop')
    if(!valleyCount(v,'guard')&&v.districts.reduce((sum,d)=>sum+d.trips,0)>=n&&!kinds.includes('guard'))kinds.push('depotWatch')
    const flour=v.coop.batches>0&&flourTrip(v,(a,b)=>walkLength(v,a,b))
    if(flour&&!kinds.includes('mill')){
      const mill=nextParcel(v,'mill')
      if(mill&&plannedLength(v,mill,flour.to)<=flour.distance-80)kinds.push('flourRoad')
    }
    if(food>=3*n&&foodCap<foodNeed&&!kinds.includes('granary'))kinds.push('foodReserve')
    if(water>=2*n&&waterCap<waterNeed&&!kinds.includes('waterBacklog'))kinds.push('waterReserve')
  }
  return kinds.filter(k=>{
    if(!v.civic?.land?.enabled)return true
    if(k==='foodReserve'||k==='granary')return !expandingStorage(v,'granary')
    if(k==='waterReserve'||k==='waterBacklog')return !expandingStorage(v,'cistern')
    return true
  })
}
function proposals(v:Village,recent=v.expansion.recent){
  const wish=wishes[v.valley.wish??0]
  return (recent.at(-1)??[]).map(signal=>{
    const kind=kindFor(signal)
    const hits=recent.filter(day=>day.includes(signal)).length
    const bonus=wish.kinds.some(k=>k===kind)?13:0
    let gap=0
    if(v.civic?.active&&(signal==='foodReserve'||signal==='waterReserve')){
      const {foodCap,waterCap}=supplies(v)
      gap=Math.max(0,8*v.team.length-(signal==='foodReserve'?foodCap:waterCap))*.55
    }
    const score=urgency[signal]+bonus+gap+hits*5-annexCount(v,kind)*12+popularity(v,kind)*22
    return {kind,signal,hits,score}
  }).sort((a,b)=>b.score-a.score)
}
// A preview is side-effect free. Only the daily settlement may commit it
// after a builder has actually reached the site with the required supplies.
export function expansionProposal(v:Village,needs:Signal[]):ExtensionLot|undefined{
  if(!ready(v)||current(v))return
  const recent=[...v.expansion.recent.slice(-4),needs]
  const offer=proposals(v,recent).find(p=>p.hits>=3)
  if(!offer)return
  const {kind,signal,hits}=offer,parcel=nextParcel(v,kind),turn=v.frontier.grants
  if(!parcel)return
  return {...parcel,kind,signal,phase:1,reason:reason(signal,hits),hits,start:turn,turn}
}
function announce(v:Village,lot:ExtensionLot){
  const {kind,phase,reason}=lot
  v.life.events.unshift('第'+v.life.day+'日 · '+valleyNames[kind]+' · '+valleyStages[phase-1]+(phase===1?'。'+reason:''))
  v.life.events.length=Math.min(v.life.events.length,12)
}

// Only Journal.settle calls this. Rest/miss days inform the five-day window
// but never issue a permit. Finish the current job, then remeasure from zero.
export function settleExpansion(v:Village,result:Result,needs:Signal[]){
  if(!ready(v))return
  const state=v.expansion,active=current(v),turn=v.frontier.grants
  if(active){
    if(result==='完成'&&turn===active.turn+1){
      active.phase++
      active.turn=turn
      announce(v,active)
    }
    return
  }
  state.recent.push(needs)
  if(state.recent.length>5)state.recent.shift()
  state.blocked=false
  if(result!=='完成')return
  const offer=proposals(v).find(p=>p.hits>=3)
  if(!offer)return
  const {kind,signal,hits}=offer,parcel=nextParcel(v,kind)
  if(!parcel){state.blocked=true;return}
  const lot={...parcel,kind,signal,phase:1,reason:reason(signal,hits),hits,start:turn,turn}
  state.lots.push(lot)
  state.recent=[]
  v.valley.wish=0
  announce(v,lot)
}

export function expansionStatus(v:Village):string{
  if(v.civic?.free?.active)return v.civic.free.note
  if(!ready(v))return '主村 '+(v.level+valleyBuilt(v))+'/23 · 落成后按需拓街'
  const state=v.expansion,lot=state.lots.at(-1)
  if(lot&&lot.phase<4)return lotName(lot)+' · '+valleyStages[lot.phase-1]+' '+lot.phase+'/4'
  if(state.blocked)return '邻近地块受水岸或交通线限制'
  const demand=proposals(v).sort((a,b)=>b.hits-a.hits)[0]
  if(demand)return pressure[demand.signal]+' · '+(demand.hits>=3?'下次达标复核':demand.hits+'/3')
  if(lot&&!state.recent.length)return lotName(lot)+'落成 · 重新观察供需'
  return '供需平稳 · 保留林地'
}

// Used exclusively by the v9 decoder. V10 has a separate chronology check.
export function validExpansion(v:Village){
  const known=(k:Signal)=>k==='waterBacklog'||valleyKinds.some(kind=>kind===k)
  const s=v.expansion,grants=v.frontier.grants
  if(!s||!Array.isArray(s.lots)||!Array.isArray(s.recent)||typeof s.blocked!=='boolean'||
    s.lots.length>Math.ceil(grants/4)||s.recent.length>5||
    !s.recent.every(day=>Array.isArray(day)&&day.length<=valleyKinds.length&&
      day.every(known)&&new Set(day).size===day.length))return false
  if(!ready(v))return !s.lots.length&&!s.recent.length&&!s.blocked
  let previous=0,daysNeeded=s.recent.length
  for(const [i,l] of s.lots.entries()){
    if(!l||!valleyKinds.includes(l.kind)||!known(l.signal)||kindFor(l.signal)!==l.kind||!Number.isSafeInteger(l.hits)||l.hits<3||l.hits>5||
      l.reason!==reason(l.signal,l.hits)||!Number.isSafeInteger(l.phase)||l.phase<1||l.phase>4||
      !Number.isSafeInteger(l.start)||l.start<=previous||l.start+v.valley.days-grants<valleyPlots.length*4||
      l.turn!==l.start+l.phase-1||l.turn>grants||
      l.phase<4&&(i!==s.lots.length-1||l.turn!==grants||s.recent.length!==0)||!validParcel(v,i))return false
    previous=l.turn
    daysNeeded+=l.hits+l.phase-1
  }
  return daysNeeded<=v.life.day&&(!s.blocked||proposals(v).some(p=>p.hits>=3))
}
