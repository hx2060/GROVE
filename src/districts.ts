import {region,stage,outposts} from './frontier'
import {corridor} from './corridors'
import {deposit,supplies} from './inventory'
import {demand} from './seasons11'
import type {Village} from './village'
import type {Result} from './journal'

// Only legacy ledgers exchange ore for tools on arrival. All counted
// output remains either at the depot, in transit, or accepted by the village.
const resource=['fruit','water','fish'] as const
const names=['鲜果','饮水','鲜鱼','矿石']
const batches=[2,4,2,6]
const thresholds=[2,6,12]
const namesOfStops=[
  ['山果铺','林果仓','松果集'],
  ['井亭','蓄水院','绿洲泉镇'],
  ['鲜鱼摊','冰窖','雪松渔市'],
  ['矿料棚','机修坊','炉火镇']
]
// A station's ledger records which of the last six settled dates had at
// least one complete delivery. Several simultaneous unloads count once.
type Traffic={receipts:number,observed:number,atBuild:number}
type Phase='idle'|'inbound'|'waiting'|'return'
type Zone='local'|'near'|'far'

export function newDistricts(){
  return batches.map(()=>({
    produced:0,pile:0,cargo:0,delivered:0,trips:0,hamlet:0,lastBuild:0,
    traffic:undefined as Traffic|undefined,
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
  const s=scheduler(v),g=region(v.seed)
  const separation=(p:{x:number,y:number})=>Math.max(Math.abs(p.x-x)-halfWidth,Math.abs(p.y-y)-halfHeight)
  s.zones.forEach((z,i)=>{
    const route=corridor(g,i),d=v.districts[i]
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
function pileLimit(i:number,tier:number){
  return batches[i]*(3+(i===0?tier:0))
}
function speedBonus(i:number,tier:number,returning:boolean){
  // Ice sleds prioritise the catch. The mechanics service empty mine carts.
  return tier*(12+(i===2&&!returning?10:i===3&&returning?14:0))
}
function districtEffect(i:number,tier:number){
  if(!tier)return ''
  if(i===0)return '果仓可存 '+pileLimit(i,tier)+' 份，车速 +'+12*tier+'%'
  if(i===1)return '水仓 +'+4*tier+' 份，车速 +'+12*tier+'%'
  return '载货车速 +'+speedBonus(i,tier,false)+'%，返程 +'+speedBonus(i,tier,true)+'%'
}
function startLeg(v:Village,i:number,returning:boolean){
  const d=v.districts[i]
  // Weather affects departure only. Restoring a save or switching seasons
  // while a cart is in transit never rewrites its promised arrival time.
  const weather=v.civic?.active?v.climate?.weather:undefined
  const terrain=i===3?1:weather==='雪'?(i===2?1.12:.78):weather==='雨'?.88:1
  // Food accompanies a loaded truck. Repairs last for one return leg.
  // Spend the allowance once, when that leg actually leaves.
  const orders=v.civic?.free?.active?v.civic.free.shipments:undefined
  const service=returning?'repairs':'meals'
  let bonus=1
  if(orders&&orders[service]>0){
    orders[service]--
    bonus=returning?1.2:1.12
  }
  const speed=(i===3?34:27)*(1+speedBonus(i,d.hamlet,returning)/100)*(returning?1.18:1)*terrain*bonus
  d.phase=returning?'return':'inbound'
  d.start=v.clock
  d.due=v.clock+Math.max(48,Math.round(4*corridor(region(v.seed),i).length/speed))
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
  const n=i===3?Math.max(0,Math.min(d.cargo,v.civic.active?96-v.civic.ore:36-v.pantry.tools)):deposit(v,resource[i],d.cargo)
  if(i===3){
    if(v.civic.active)v.civic.ore+=n
    else v.pantry.tools+=n
  }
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
export function observeTraffic(v:Village){
  for(const d of v.districts){
    // A v8 import keeps its completed settlements, without inferring how
    // recently old consignments were delivered or handing out free upgrades.
    const t=d.traffic??={receipts:0,observed:d.trips,atBuild:d.trips}
    t.receipts=((t.receipts<<1)|Number(d.trips>t.observed))&63
    t.observed=d.trips
  }
}
function tradeDays(t?:Traffic){
  let n=0,bits=t?.receipts??0
  while(bits){n+=bits&1;bits>>>=1}
  return n
}
function proposal(v:Village,i:number){
  const d=v.districts[i],n=d.hamlet,t=d.traffic
  if(!t||n===3||d.trips<thresholds[n]||d.trips-t.atBuild<2)return
  const supply=supplies(v),days=tradeDays(t)
  const reserve=i===3?v.pantry.tools:i===1?supply.water:supply.food
  const need=demand(v)
  const scarce=reserve<(i===3?14:2*(i===1?need.water:need.food))
  const queued=d.pile/batches[i]
  const route=corridor(region(v.seed),i)
  if(!route.stop||days<2)return
  // Frequent receipts, long journeys and low stocks compete for the next
  // construction opportunity. Idle lines cannot keep growing on old totals.
  // Mines ship once per three dates. Even with a full timetable a short
  // line can only deliver on two of six dates, so a shortage there matters more.
  const shortage=scarce?(i===3?3:2):0
  const intensity=days+shortage+Math.min(2,queued)+Math.min(2,route.length/1100)
  if(intensity<4+n*.5)return
  const driver=scarce?(i===3?'工具短缺':i===1?'饮水紧张':'口粮紧张'):queued?'货物积压':'往来频繁'
  return {score:intensity+Math.min(4,(d.trips-t.atBuild)/3)-n,driver,days}
}
export function growStop(v:Village,staffed?:boolean[]){
  const lines=v.districts
  const last=Math.max(...lines.map(d=>d.lastBuild))
  if(v.frontier.grants-last<3)return
  let best:{i:number,score:number,driver:string,days:number}|undefined
  for(let i=0;i<lines.length;i++){
    if(staffed&&!staffed[i])continue
    const bid=proposal(v,i)
    if(bid&&(!best||bid.score>best.score))best={i,...bid}
  }
  if(!best)return
  const {i,driver,days}=best,d=lines[i]
  d.lastBuild=v.frontier.grants
  d.traffic!.atBuild=d.trips
  const what=namesOfStops[i][d.hamlet++]
  v.life.events.unshift('第'+v.life.day+'日 · '+outposts[i]+'近六日中有 '+days+' 日签收，'+driver+'，沿途建起'+what+'。'+districtEffect(i,d.hamlet))
  v.life.events.length=Math.min(v.life.events.length,12)
}
// Exactly one call per genuinely settled day. A rest or missed commitment
// can send supplies, but only paid goal days make permanent changes.
export function settleDistricts(v:Village,result:Result,staffed?:boolean[]){
  if(!staffed){observeTraffic(v);if(result==='完成')growStop(v)}
  const s=scheduler(v)
  for(const [i,d] of v.districts.entries()){
    if(staffed&&!staffed[i]||stage(v,i)!==4||i===3&&v.life.day%3)continue
    const batch=batches[i]
    const n=Math.min(batch,pileLimit(i,d.hamlet)-d.pile)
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
  const stopName=namesOfStops[i][d.hamlet-1]??''
  const effect=districtEffect(i,d.hamlet)
  const reason=stopName?stopName+' · '+effect:
    !d.produced?'投产后车队运回物资':'已签收 '+d.trips+' 趟，近六日有 '+tradeDays(d.traffic)+' 日到货。持续达标可建'+namesOfStops[i][0]
  return {...d,progress:Math.min(1,Math.max(0,progress)),mode:z.mode,name:names[i],
    moving:d.phase==='return'||d.phase==='inbound',returning:d.phase==='return',
    waiting:d.phase==='waiting',nextAt:d.due,reason,stopName,effect}
}
export function validDistricts(v:Village){
  const rows=v.districts
  const num=(n:number)=>Number.isSafeInteger(n)&&n>=0
  if(!Array.isArray(rows)||rows.length!==4||!rows.every((d,i)=>{
    if(!d||![d.produced,d.pile,d.cargo,d.delivered,d.trips,d.start,d.due,d.hamlet,d.lastBuild].every(num))return false
    const daily=batches[i]
    // The fourth permit commissioned the post. Even an existing backlog
    // needs a later goal completion to grow, then three more per upgrade.
    const commissioned=(v.civic?.active?2:3)*(v.frontier.order.lastIndexOf(i)+1)
    const traffic=d.traffic
    if(traffic!==undefined&&(!traffic||![traffic.receipts,traffic.observed,traffic.atBuild].every(num)||
        traffic.receipts>63||traffic.observed>d.trips||traffic.atBuild>traffic.observed||
        tradeDays(traffic)>traffic.observed))return false
    if(d.produced!==(d.pile+d.cargo+d.delivered)||d.cargo>daily||d.pile>pileLimit(i,d.hamlet)||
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
  return dates.every((day,i)=>day-(dates[i-1]??0)>=3)
}
