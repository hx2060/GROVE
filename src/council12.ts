import type {Village,Role} from './village'
import type {Prospect} from './free12'
import type {Trait} from './traits'
import {type Plot,type Design,designs,plots} from './growth'
import {type Signal,type ExtensionLot,kindFor} from './expansion'
import {lotKind,lotName} from './facilities'
import {stage,settlements,isPost,extensionStart} from './frontier'
import {influences} from './identity11'
import {hashSeed} from './rng'
import {supplies} from './inventory'
import {isShipment,storageNeed} from './supply12'
import {needsHousing,crewVacancies} from './crew12'
import {workshop} from './industry11'
import {demand} from './seasons11'
import {nextParcel} from './land-planner'
import {routesFor,routeNames} from './routes13'
import {walkLength} from './paths10'

// These IDs are service endpoints for old workers and freight. There is no
// progression order. Every other workplace gets its own street address.
export const services:Partial<Record<Design,Plot>>={
  wheat:'brook',carrot:'terrace',garden:'terrace',wharf:'pier',bridge:'crossing',
  pen:'meadow',lodge:'camp',stall:'market',mill:'hill',granary:'camp'
}
type Candidate=Prospect & {home?:Plot,design?:Design,signal?:Signal,urgent:boolean}
export type Location={bid:Candidate,lot?:ExtensionLot}
export function listen(v:Village,remember=false):Candidate[]{
  const c=v.civic,q=c.free,h=v.valley.wish
  const route=c.routes?.enabled?routesFor(v):null
  const n=v.team.length
  const {food,water,foodCap,waterCap}=supplies(v),target=demand(v),reserve=storageNeed(v)
  const [farm,craft,trade,care]=influences(v)
  const all=settlements(v).filter(l=>l.id>=0&&!isPost(l.id)&&l.phase===4&&
    (l.id<extensionStart||!isShipment(v.expansion.lots[l.id-extensionStart].signal)))
  const count=(k:string)=>all.filter(l=>l.kind===k).length
  const has=(k:string)=>all.some(l=>l.kind===k)
  const role=(r:Role)=>v.team.some(w=>w.role===r)
  const crops=all.filter(l=>['garden','wheat','carrot','orchard'].includes(l.kind)).length+Number(v.has('hill'))
  const sources=crops+Number(v.has('pier'))
  const meals=(food+v.pantry.rations)/target.food,drinks=water/target.water
  const thirsty=drinks<2.3,low=meals<2.6
  const spring=has('cistern')||has('wheat'),grain=v.life.stock.grain
  const depot=v.districts.reduce((a,d)=>a+d.trips,0)
  const garden=count('garden')+count('carrot')
  const busy=c.identity.week.filter(d=>d.unfilled>0).length
  const winter=v.climate?.season==='冬'
  const ranked:Candidate[]=[]
  const add=(code:string,value:number,branch:number,traits:Trait[],why:string,urgent=false)=>{
    const core=code[0]==='@'
    const design=core?code.slice(1) as Design:undefined
    const home=design?services[design]:undefined
    if(core&&(!home||v.has(home)||v.owns(design!)))return
    const signal=core?undefined:code as Signal
    const name=design?designs[design].name:lotName({signal:signal!,kind:kindFor(signal!)})
    const skilled=v.team.map(w=>({w,match:w.traits.filter(t=>traits.includes(t))}))
      .sort((a,b)=>b.match.length-a.match.length)
    const sponsor=skilled[0],votes=skilled.reduce((a,p)=>a+p.match.length,0)
    const voice=[farm,craft,trade,care][branch]
    const local=Math.min(19,Math.round(27*votes/(n+1)))
    const boost=q.wish===code?45:h===1&&branch===0||h===2&&(branch===1||branch===2)||h===3&&branch===3?22:0
    // Stable within one survey. Time, hovering and reloading are not inputs.
    const jitter=hashSeed([v.seed,c.identity.people,code,all.length,c.points-v.frontier.grants].join('/'))%12
    const days=1+q.recent.slice(-4).filter(list=>list.includes(code)).length
    const direction=code==='orchard'||code==='apiary'?0:code==='@wheat'||code==='cistern'?1:
      code==='nursery'||code==='@carrot'?2:code==='forge'||code==='@mill'||code==='repair'?3:code==='@wharf'||code==='@stall'?4:-1
    const regional=route&&direction>=0?Math.round((route.ratings[direction]-55)*(all.length<3?.30:.47)):0
    const weight=Math.round(value+voice*36+local+boost+jitter+regional+Math.min(8,days*2))
    const reason=why+(regional>=8?'。适合沿'+routeNames[direction]+'发展':'')+(votes?'。'+sponsor.w.name+'有「'+sponsor.match[0]+'」特长':'')+(boost?'。也符合你的偏好':'')
    ranked.push({key:code,name,reason,weight,days,home,design,signal,urgent})
  }
  const first=sources===0
  const hunger=first?38:low?24:0
  const appetite=first||low||sources<Math.ceil(n/4)
  const room=crewVacancies(v).length
  const demandHome=needsHousing(v)
  const suppliesOK=drinks>=1.4&&meals>=1.5
  // Compare alternatives for each need. For example, a river village can
  // live on fish first, an orchard can feed a household before a grain mill.
  if(appetite||!spring||farm>.44&&!v.has('brook'))
    add('@wheat',19+hunger+(!spring&&thirsty?24:0)+(role('农人')?6:0),0,['绿手指','喜雨'],'井边可种麦，也能缩短提水差事',first||thirsty)
  if(appetite||farm>.39&&crops<4){
    if(!v.has('terrace'))add('@carrot',24+hunger+(v.hay<2&&v.has('meadow')?16:0),0,['绿手指','晨起人'],'收成能供餐，萝卜缨还能留作草料',first)
    if(garden<Math.ceil(n/5))add('garden',22+hunger+(spring?8:0)-garden*15,0,['热心肠','喜雨'],'现有 '+n+' 人用餐，居民提议在附近种菜',first)
  }
  const fruitDemand=has('apiary')||has('bakery')&&farm>.24||role('园丁')&&farm>.25||h===1
  const fruitTrade=!route||route.forest||h===1||has('apiary')||c.routes.food>=5&&role('园丁')
  if(!has('orchard')&&fruitTrade&&(appetite||fruitDemand||route?.forest&&stage(v,0)===4))
    add('orchard',24+hunger+(has('apiary')?21:0),0,['绿手指','爱林人'],has('apiary')?'靠近蜂场有助于苹果挂果':'采摘鲜果能补充口粮和烘焙原料',first)
  const riverTrade=!route||route.river||h===2||c.routes.food>=5&&role('渔夫')&&!route.snow
  if(riverTrade&&(first||low||trade>.23||v.connected&&v.has('meadow')||role('渔夫')||h===2||route?.river&&n>=4))
    add('@wharf',22+hunger+(role('渔夫')?9:0)+(v.has('meadow')?16:0),2,['从容','健步'],'先从溪湾取鱼，新鲜渔获可以直接送营地',first)
  if(!spring&&(thirsty||n>=4||v.climate?.season==='夏'))
    add('cistern',thirsty?75:38,3,['热心肠','守夜人'],'营地取水费时，当班需要 '+target.water+' 份水',thirsty)
  if(!v.has('camp')&&(demandHome||v.wood<4||role('护林员')&&n<5))
    add('@lodge',demandHome?98:v.wood<4?45:22,1,['巧手','爱林人'],demandHome?'缺工时没有足够住处，木屋能提供床位':'在林边归堆木料，兼顾新住民的落脚处',demandHome)
  const once=(id:Signal)=>!v.expansion.lots.some(l=>l.signal===id)
  if(demandHome||room===0&&suppliesOK&&busy>=3&&c.shortage>0){
    const guests=once('guest')&&depot>=n&&care>.29
    add(guests?'guest':'housing',demandHome?102:55,3,['好客','热心肠'],'余床 '+Math.max(0,room)+' 张，近七班有 '+busy+' 班工作没排上',demandHome)
  }
  const mill=has('mill'),bread=has('bakery')
  if(!mill&&(grain>1||bread||craft>.32||role('匠人'))){
    const score=Math.min(23,grain)+(bread?22:0)
    add('@mill',24+score,1,['巧手','晨起人'],'风车可以磨粉，附田也能补充谷物')
    if(grain>1)add('mill',22+score,1,['健步','从容'],'有 '+grain+' 份谷物可就近加工')
  }
  const baking=craft>.24||grain>=3&&!mill||v.pantry.rations<n&&(!workshop(v,'oven')&&winter||low)||h===2
  if(!bread&&baking&&(mill||grain>=3||v.pantry.flour>0))
    add('bakery',21+(mill?10:0)+Math.min(17,grain)+(winter?12:0),1,['巧手','好客'],'余粮能烤成耐储存的餐包，冬季可加餐')
  const honey=has('orchard')&&(farm>.23||h===1||low)||bread&&v.pantry.rations<n&&v.pantry.baked>0
  // Pollination and honey are separate uses. A village that already has
  // enough fresh fruit and tools can continue trading without a second yard.
  const pollinate=has('orchard')&&farm>.36&&role('园丁')
  const sweeten=route&&route.forest&&c.routes.deals[0]>=3&&c.routes.tools>=2
  if(!has('apiary')&&honey&&(!route||h===1||pollinate||sweeten))
    add('apiary',19+(has('orchard')?12:0)+(bread?9:0),0,['爱林人','从容'],sweeten?'林果干已有销路，添蜂蜜能多换工具':has('orchard')?'果园已经挂果，蜂场可以协助授粉':'面包坊可以使用本地蜂蜜')
  const iron=c.ore+c.ingots*2
  const forgeDemand=craft>.23||v.pantry.tools<5&&!workshop(v,'hearth')||h===2
  if(!has('forge')&&forgeDemand&&(iron>0||stage(v,3)===4&&v.districts[3].produced>0))
    add('forge',30+Math.min(20,iron)+(v.pantry.tools<5?17:0),1,['巧手','爱林人'],'已有矿运，铁匠铺能把每锭铁做成更多工具')
  const postBlocked=c.pending[2]>0&&v.frontier.order.length<16&&(!route||route.across)
  const needBridge=route?postBlocked||v.has('pier')||role('牧人')&&v.stock.length>=4||h===2:
    v.stock.length||v.has('pier')||postBlocked||n>=4||trade>.42
  if(!v.connected&&needBridge)
    add('@bridge',22+Math.min(23,v.stock.length*3)+(postBlocked?18:0)+(n>=5?13:0),2,['健步','巧手'],postBlocked?(route?routeNames[route.requested]+'从对岸出村，需修桥通行':'外区有工程等候，可架桥接通另一岸'):'过溪后能运送农货、放牧和接通远处货栈')
  const market=has('stall')||has('market')
  if(v.connected&&(v.delivered||v.stock.length||role('牧人'))&&(v.hay>=5&&(farm>.26||trade>.42)||role('牧人')||h===1))
    add('@pen',21+(market?15:0)+(v.has('pier')?10:0)+(role('牧人')?10:0),0,['热心肠','从容'],'西仓可供草料，羊毛能和农货一起装船')
  if(!market&&(v.has('pier')||meals>3||v.pantry.tools<3&&n>=4)){
    if(v.has('pier'))add('@stall',36+(v.caught>5?12:0),2,['健步','好客'],'钓台已有渔获，设摊可收鱼换货')
    add('market',19+(meals>3?13:0)+(v.has('pier')?10:0),2,['好客','热心肠'],'可用结余交换饮水、口粮或工具')
  }
  const hurt=Object.values(v.life.people).some(p=>p.health<90||p.discontent>=30)
  if(!has('clinic')&&(hurt||n>=6&&(care>.2||h===3)||n>=12&&!workshop(v,'herb')))
    add('clinic',hurt?89:26+Math.min(14,n),3,['喜雨','热心肠'],hurt?'有人健康或心情欠佳，需要疗养':'住民增多，需要就近轮值的药舍',hurt)
  const risk=v.watch.last&&v.watch.lastDay-v.watch.last.day<=7
  if(!has('guard')&&(risk||depot>n&&(care>.21||trade>.24||h===3)))
    add('guard',risk?82:31,3,['守夜人','爱林人'],risk?'最近发生警情，护林员提议轮班巡防':'沿线已有 '+depot+' 趟交货，需要轮班巡防',!!risk)
  // Only a sustained shortage of shelf space justifies opening a store.
  // Neither empty stock nor a single full wagon is a construction signal.
  if(reserve.foodGap&&!reserve.foodRefit&&food>=foodCap*.68){
    const why='每班需 '+target.food+' 份口粮，现有库容 '+foodCap+'，含在途预计缺 '+reserve.foodGap+' 个仓位'
    add('foodReserve',31+Math.min(19,reserve.foodGap),0,['健步','从容'],why)
  }
  if(spring&&reserve.waterGap&&!reserve.waterRefit&&water>=waterCap*.68)
    add('waterReserve',31+Math.min(19,reserve.waterGap),3,['喜雨','热心肠'],'已有 '+waterCap+' 份水仓，实需再增加 '+reserve.waterGap+' 份容量')
  if(once('nursery')&&winter&&farm>.28&&v.harvested>n*2&&meals<5)
    add('nursery',54,0,['绿手指','喜雨'],'寒天收成减少，苗圃可多收两份菜')
  if(once('repair')&&craft>.28&&iron>=2&&v.pantry.repaired>=n)
    add('repair',45,1,['巧手','从容'],'已经修造 '+v.pantry.repaired+' 批工具，水力可节约工时')
  const traders=route?depot:v.ship.voyages
  if(once('caravan')&&trade>.25&&traders>=n&&v.pantry.rations>=10&&v.wood<9)
    add('caravan',48,2,['健步','好客'],(route?'车队已到货 ':'商船已出航 ')+traders+' 次，可用余下餐包换木料')
  // Local needs come first. A specialist export yard is justified by
  // sustained surpluses, real journeys and time left in the last week.
  const hours=c.identity.week.reduce((n,d)=>n+8*d.hands-d.hours,0)
  if(hours>=7*3&&suppliesOK){
    if(once('packing')&&v.stock.length>=12&&v.ship.voyages>=n*2&&(farm+trade>.54||h===1))
      add('packing',32,0,['绿手指','健步'],'已有 '+v.stock.length+' 箱农货，商船往来仍有积压')
    if(once('canteen')&&v.pantry.rations>=14&&depot>=n*5&&(care+trade>.34||h===3))
      add('canteen',32,3,['好客','热心肠'],'沿途已到货 '+depot+' 趟，有 '+v.pantry.rations+' 份餐包可周转')
    if(once('toolshop')&&v.pantry.tools>=20&&c.ore>=6&&v.pantry.repaired>=n&&(craft>.19||h===2))
      add('toolshop',32,1,['巧手','健步'],'工具还可用 '+v.pantry.tools+' 次，矿料够用，可以接商队的订单')
  }
  const seen=ranked.map(p=>p.key)
  if(remember){q.recent.push(seen);if(q.recent.length>5)q.recent.shift()}
  return ranked.sort((a,b)=>b.weight-a.weight||a.key.localeCompare(b.key,'en'))
}
// A viewer sees only completed surveys. Looking at a suggestion is not
// another vote, and a worksite cannot be nominated again while in progress.
export function proposals(v:Village){
  const pending=v.expansion.lots.at(-1)
  const recent=v.civic.free.recent
  return listen(v).filter(p=>p.home?p.home!==v.site?.plot:
    !pending||pending.phase===4||p.signal!==pending.signal)
    .map(p=>({...p,days:recent.filter(row=>row.includes(p.key)).length}))
}
export function options(v:Village,remember=false){
  const choices=listen(v,remember)
  const ready=choices.filter(p=>{
    const storage=p.signal==='foodReserve'||p.signal==='waterReserve'
    if(storage)return p.days>=4
    if(['packing','canteen','toolshop'].includes(p.key))return p.days>=3
    return p.urgent||!v.frontier.grants||p.days>=2||p.key===v.civic.free.wish||p.weight>78
  })
  if(remember)v.civic.free.ideas=choices.slice(0,4).map(({key,name,reason,weight,days})=>({key,name,reason,weight,days}))
  return ready
}
export function locate(v:Village,choices:Candidate[]):Location|undefined{
  for(const bid of choices){
    if(bid.home){
      const id=plots.indexOf(bid.home)
      if(Number.isFinite(walkLength(v,-1,id)))return {bid}
    }else if(bid.signal){
      const signal=bid.signal,kind=kindFor(signal)
      const parcel=nextParcel(v,lotKind({kind,signal}))
      if(!parcel)continue
      const turn=v.frontier.grants
      return {bid,lot:{...parcel,signal,kind,phase:1,reason:bid.reason,hits:bid.days,start:turn,turn}}
    }
  }
}
