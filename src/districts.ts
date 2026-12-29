import {dist,region,stage,outposts} from './frontier'
import {corridor,type Corridor} from './corridors'
import {deposit,supplies} from './livelihood'
import type {Village} from './village'
import type {Result} from './journal'

// A unit of ore arriving at the village repairs one tool use. All counted
// output remains either at the depot, in transit, or accepted by the village.
const resource=['fruit','water','fish'] as const
const names=['鲜果','饮水','鲜鱼','矿石']
const batches=[2,4,2,6]
const thresholds=[2,6,12]
const namesOfStops=['驿站','旅店','小聚落']
type Phase='idle'|'inbound'|'waiting'|'return'
type Zone='local'|'near'|'far'

export function newDistricts(){
  return batches.map(()=>({
    produced:0,pile:0,cargo:0,delivered:0,trips:0,hamlet:0,lastBuild:0,
    phase:'idle' as Phase,start:0,due:0
  }))
}
type Depot=ReturnType<typeof newDistricts>[number]

// Camera detail, predictions and scheduler caches are never part of a save.
// In the distance the only work left to do is at an economic event. Nearby
// districts interpolate from a batch every 2 seconds. Visible districts step
// with the local simulation. Exact event deadlines always override batching.
function newScheduler(){
  return {next:0,updates:0,events:0,zones:batches.map(()=>({
    mode:'far' as Zone,at:0,offset:0,rate:0,next:0
  }))}
}
type Scheduler=ReturnType<typeof newScheduler>
const schedulers=new WeakMap<Village,Scheduler>()
const routesByMap=new WeakMap<ReturnType<typeof region>,Corridor[]>()
function scheduler(v:Village){
  let s=schedulers.get(v)
  if(!s){s=newScheduler();schedulers.set(v,s)}
  return s
}
function leg(d:Depot){
  if(d.phase==='idle')return {offset:0,rate:0}
  if(d.phase==='waiting')return {offset:1,rate:0}
  const forward=d.phase==='inbound'
  return {offset:forward?0:1,rate:(forward?1:-1)/(d.due-d.start)}
}

export function setFocus(v:Village,x:number,y:number,halfWidth=330,halfHeight=182){
  const g=region(v.seed),s=scheduler(v)
  let paths=routesByMap.get(g)
  if(!paths){paths=g.stations.map((_,i)=>corridor(g,i));routesByMap.set(g,paths)}
  const separation=(p:{x:number,y:number})=>Math.max(Math.abs(p.x-x)-halfWidth,Math.abs(p.y-y)-halfHeight)
  s.zones.forEach((z,i)=>{
    const route=paths[i],d=v.districts[i]
    const {offset,rate}=leg(d)
    const wagon=route.at(offset+rate*(v.clock+v.mix-d.start))
    const distance=Math.min(separation(route.start),separation(wagon),
      d.hamlet&&route.stop?separation(route.stop):Infinity)
    const mode=distance<70?'local':distance<512?'near':'far'
    if(mode===z.mode)return
    z.mode=mode;z.next=0;s.next=0
  })
}
export function districtStats(v:Village){
  const {zones,updates,events}=scheduler(v)
  const count=(key:Zone)=>zones.filter(z=>z.mode===key).length
  return {local:count('local'),near:count('near'),far:count('far'),updates,events}
}
function startLeg(v:Village,i:number,returning:boolean){
  const d=v.districts[i],g=region(v.seed)
  const speed=(i===3?34:27)*(1+.12*d.hamlet)*(returning?1.18:1)
  d.phase=returning?'return':'inbound'
  d.start=v.clock
  d.due=v.clock+Math.max(48,Math.round(4*dist(g.stations[i],g.gates[i])/speed))
}
function load(v:Village,i:number){
  const d=v.districts[i]
  if(!d.pile||d.phase!=='idle')return
  d.cargo=Math.min(d.pile,batches[i])
  d.pile-=d.cargo
  startLeg(v,i,false)
}
function unload(v:Village,i:number){
  const d=v.districts[i]
  const n=i===3?Math.max(0,Math.min(d.cargo,36-v.pantry.tools)):deposit(v,resource[i],d.cargo)
  if(i===3)v.pantry.tools+=n
  d.cargo-=n;d.delivered+=n
  if(d.cargo){
    // Never dispose of goods or start a second run without the same cart.
    d.phase='waiting';d.start=v.clock;d.due=v.clock+8
  }else{
    d.trips++
    startLeg(v,i,true)
  }
}
function update(v:Village,i:number,s:Scheduler){
  const d=v.districts[i],z=s.zones[i]
  if(d.due&&v.clock>=d.due){
    s.events++
    if(d.phase==='return'){
      d.phase='idle';d.start=d.due=0
      load(v,i)
    }else unload(v,i)
  }
  const {offset,rate}=leg(d)
  z.at=v.clock;z.offset=offset+rate*(v.clock-d.start);z.rate=rate
  const interval=z.mode==='local'?1:z.mode==='near'?8:Infinity
  z.next=d.due?Math.min(d.due,rate?v.clock+interval:Infinity):Infinity
  s.updates++
}
export function stepDistricts(v:Village){
  const s=scheduler(v)
  if(v.clock<s.next)return
  s.next=Infinity
  for(let i=0;i<4;i++){
    const z=s.zones[i]
    if(z.next<=v.clock)update(v,i,s)
    s.next=Math.min(s.next,z.next)
  }
}
function pressure(v:Village,i:number){
  const d=v.districts[i],g=region(v.seed),stock=supplies(v)
  const reserve=i===3?v.pantry.tools:i===1?stock.water:stock.food
  const scarce=reserve<(i===3?14:v.team.length*2)
  // Busy long routes benefit most from a waystation. A trip is counted only
  // after the whole load has been accepted, never for a full-store retry.
  const distance=dist(g.gates[i],g.stations[i])
  const demand=(scarce?3:0)+d.pile/batches[i]
  return d.trips*distance/1300+d.delivered/10+demand
}
function growStop(v:Village){
  const routes=v.districts,n=routes.filter(d=>d.hamlet).length
  const last=Math.max(...routes.map(d=>d.lastBuild))
  if(v.frontier.grants-last<3)return
  let best=-1,score=-1
  for(const [i,d] of routes.entries()){
    if(d.hamlet===3||(!d.hamlet&&n>=3)||d.trips<thresholds[d.hamlet])continue
    const merit=pressure(v,i)-[4,9,17][d.hamlet]
    if(merit>=0&&merit>score){best=i;score=merit}
  }
  if(best<0)return
  const d=routes[best]
  d.lastBuild=v.frontier.grants
  const what=namesOfStops[d.hamlet++]
  v.life.events.unshift('第'+v.life.day+'日 · '+outposts[best]+'送达 '+d.trips+' 趟，沿途建起'+what+'。')
  v.life.events.length=Math.min(v.life.events.length,12)
}
// Exactly one call per genuinely settled day. A rest or missed commitment
// can send supplies, but only paid goal days make permanent changes.
export function settleDistricts(v:Village,result:Result){
  if(result==='完成')growStop(v)
  const s=scheduler(v)
  for(const [i,d] of v.districts.entries()){
    if(stage(v,i)!==4||i===3&&v.life.day%3)continue
    const batch=batches[i]
    const n=Math.min(batch,3*batch-d.pile)
    d.produced+=n;d.pile+=n
    if(d.phase==='idle')load(v,i)
    s.zones[i].next=0;s.next=0
  }
  stepDistricts(v)
}
export function districtView(v:Village,i:number){
  const d=v.districts[i],z=scheduler(v).zones[i]
  // A newly restored ledger may be inspected before its first tick.
  const sample=z.next?z:undefined
  const {offset,rate}=sample??leg(d)
  const progress=offset+rate*(v.clock+v.mix-(sample?.at??d.start))
  const reason=d.phase==='waiting'?'满仓，车队等候卸货':
    d.hamlet?'累计送达 '+d.trips+' 趟，'+namesOfStops[d.hamlet-1]+'使车速提高 '+d.hamlet*12+'%':
    !d.produced?'据点投产后运回村庄':'累计送达 '+d.trips+' 趟，长途货流可催生驿站'
  return {...d,progress:Math.min(1,Math.max(0,progress)),mode:z.mode,name:names[i],
    moving:d.phase==='return'||d.phase==='inbound',returning:d.phase==='return',
    waiting:d.phase==='waiting',nextAt:d.due,reason}
}
export function validDistricts(v:Village){
  const rows=v.districts
  const num=(n:number)=>Number.isSafeInteger(n)&&n>=0
  if(!Array.isArray(rows)||rows.length!==4||!rows.every((d,i)=>{
    if(!d||![d.produced,d.pile,d.cargo,d.delivered,d.trips,d.start,d.due,d.hamlet,d.lastBuild].every(num))return false
    const daily=batches[i]
    // The fourth permit commissioned the post. Even an existing backlog
    // needs a later goal completion to grow, then three more per upgrade.
    const commissioned=3*(v.frontier.order.lastIndexOf(i)+1)
    if(d.produced!==(d.pile+d.cargo+d.delivered)||d.cargo>daily||d.pile>3*daily||
      d.produced%daily!==0||d.pile%daily!==0||
      d.produced>daily*Math.floor(v.life.day/(i===3?3:1))||d.trips*daily>d.delivered||
      d.delivered>(d.trips+1)*daily||d.hamlet>3||d.lastBuild>v.frontier.grants||
      !!d.hamlet!==!!d.lastBuild||d.hamlet&&d.trips<thresholds[d.hamlet-1]||
      d.hamlet&&d.lastBuild<=commissioned+(d.hamlet-1)*3||
      d.produced&&stage(v,i)!==4||i<3&&d.delivered>v.life.incoming[resource[i]])return false
    if(d.phase==='idle')return !d.pile&&!d.cargo&&!d.due&&!d.start&&d.trips*daily===d.delivered
    if(d.start>v.clock||d.due<=v.clock||d.due-d.start>1024)return false
    if(d.phase==='return')return !d.cargo&&d.trips>0&&d.trips*daily===d.delivered
    if(d.phase!=='waiting'&&d.phase!=='inbound')return false
    return d.cargo>0&&d.cargo+d.delivered===(d.trips+1)*daily&&
      (d.phase==='waiting'?d.due-d.start===8:d.cargo===daily)
  }))return false
  const dates=rows.map(d=>d.lastBuild).filter(Boolean).sort((a,b)=>a-b)
  return dates.length<=3&&dates.every((day,i)=>day-(dates[i-1]??0)>=3)
}
