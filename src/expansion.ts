import type {Result} from './journal'
import {annexCount,foodBacklog,supplies} from './inventory'
import {nextParcel,validParcel,type Parcel} from './land-planner'
import {valleyBuilt,valleyKinds,valleyNames,valleyPlots,valleyStages,wishes,type ValleyKind} from './valley'
import type {Village} from './village'

type Signal=ValleyKind|'waterBacklog'
const kindFor=(s:Signal):ValleyKind=>s==='waterBacklog'?'cistern':s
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
const pressure:Record<Signal,string>={
  cistern:'饮水不足两日',garden:'口粮不足两日',mill:'有谷待磨且口粮不足',
  granary:'粮仓将满、货车积压',market:'余粮滞运、工具紧缺',
  clinic:'村民带伤',lodge:'村民不满或离村',guard:'失窃后需要巡防',waterBacklog:'水仓将满、水车积压'
}
const reason=(signal:Signal,hits:number)=>'近五次结算中有 '+hits+' 次'+pressure[signal]
const urgency:Record<Signal,number>={cistern:90,garden:80,mill:77,clinic:73,lodge:65,guard:63,granary:57,market:51,waterBacklog:47}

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
  const waterNeed=8*n+waterQueue,foodNeed=8*n+14*markets+foodQueue
  const kinds:Signal[]=[]
  if(water<2*n)kinds.push('cistern')
  else if(water>=waterCap*.9&&waterQueue>waterCap-water&&waterCap<waterNeed)kinds.push('waterBacklog')
  if(food<2*n){
    kinds.push('garden')
    if(v.life.stock.grain)kinds.push('mill')
  }
  if(people.some(p=>p.health<80))kinds.push('clinic')
  if(people.some(p=>p.discontent>=40||p.away))kinds.push('lodge')
  if(alarm?.stolen&&v.watch.lastDay-alarm.day<=3)kinds.push('guard')
  if(foodBacklog(v)){
    if(food>=foodCap*.9&&foodCap<foodNeed)kinds.push('granary')
    if(food>=3*n+2&&v.pantry.tools<3&&markets<n-v.pantry.tools)kinds.push('market')
  }
  return kinds
}
function proposals(v:Village){
  const {recent}=v.expansion,wish=wishes[v.valley.wish??0]
  return (recent.at(-1)??[]).map(signal=>{
    const kind=kindFor(signal)
    const hits=recent.filter(day=>day.includes(signal)).length
    const bonus=wish.kinds.some(k=>k===kind)?13:0
    const score=urgency[signal]+bonus+hits*5-annexCount(v,kind)*12
    return {kind,signal,hits,score}
  }).sort((a,b)=>b.score-a.score)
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
  if(!ready(v))return '主村 '+(v.level+valleyBuilt(v))+'/23 · 落成后按需拓街'
  const state=v.expansion,lot=state.lots.at(-1)
  if(lot&&lot.phase<4)return valleyNames[lot.kind]+' · '+valleyStages[lot.phase-1]+' '+lot.phase+'/4'
  if(state.blocked)return '邻近地块受水岸或交通线限制'
  const demand=proposals(v).sort((a,b)=>b.hits-a.hits)[0]
  if(demand)return pressure[demand.signal]+' · '+(demand.hits>=3?'下次达标复核':demand.hits+'/3')
  if(lot&&!state.recent.length)return valleyNames[lot.kind]+'落成 · 重新观察供需'
  return '供需平稳 · 保留林地'
}

export function validExpansion(v:Village){
  const s=v.expansion,grants=v.frontier.grants
  if(!s||!Array.isArray(s.lots)||!Array.isArray(s.recent)||typeof s.blocked!=='boolean'||
    s.lots.length>Math.ceil(grants/4)||s.recent.length>5||
    !s.recent.every(day=>Array.isArray(day)&&day.length<=valleyKinds.length&&
      day.every(k=>k==='waterBacklog'||valleyKinds.includes(k))&&new Set(day).size===day.length))return false
  if(!ready(v))return !s.lots.length&&!s.recent.length&&!s.blocked
  let previous=0,daysNeeded=s.recent.length
  for(const [i,l] of s.lots.entries()){
    if(!l||!valleyKinds.includes(l.kind)||kindFor(l.signal)!==l.kind||!Number.isSafeInteger(l.hits)||l.hits<3||l.hits>5||
      l.reason!==reason(l.signal,l.hits)||!Number.isSafeInteger(l.phase)||l.phase<1||l.phase>4||
      !Number.isSafeInteger(l.start)||l.start<=previous||l.start+v.valley.days-grants<valleyPlots.length*4||
      l.turn!==l.start+l.phase-1||l.turn>grants||
      l.phase<4&&(i!==s.lots.length-1||l.turn!==grants||s.recent.length!==0)||!validParcel(v,i))return false
    previous=l.turn
    daysNeeded+=l.hits+l.phase-1
  }
  return daysNeeded<=v.life.day&&(!s.blocked||proposals(v).some(p=>p.hits>=3))
}
