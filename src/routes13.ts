import type {Village} from './village'
import type {Trait} from './traits'
import type {Roster} from './labor-shift'
import {stage,onHomeBank,region,type Region} from './frontier'
import {corridor} from './corridors'
import {influences} from './identity11'
import {demand} from './seasons11'
import {supplies,withdraw,benefit} from './inventory'

export const routeNames=['林果商道','绿洲商道','雪原冰道','山地铁道','溪桥水路']
const products=['林果干','绿洲行粮','雪原鱼干','山地铁器','溪货合运']
const talents:Trait[][]=[['爱林人','绿手指'],['喜雨','好客'],['守夜人','从容'],['巧手','晨起人'],['健步','热心肠']]
const profiles=['林野丰饶','绿洲近邻','雪湖相望','矿脉近郊','溪水舒缓']
const stations=[0,1,2,3]
export const newRoutes=()=>({
  enabled:false,since:0,day:0,settled:0,deals:[0,0,0,0,0],base:[0,0,0,0,0],seen:[0,0,0,0,0],pending:[0,0,0,0],
  food:0,water:0,tools:0,timber:0,uses:0,last:['','','','','']
})
function trips(v:Village){
  return [...v.districts.map(d=>d.trips),v.ship.voyages]
}
export function inheritRoutes(v:Village){
  v.civic.routes={...newRoutes(),enabled:true,since:v.life.day,day:v.life.day,settled:v.life.day,base:trips(v),seen:trips(v)}
}

// A trade catchment is measured from the real map. Nearby dry productive
// land and a short approach favour wagons. Deep bends penalise boat traffic.
type Profile={name:string,reason:string,potential:number[],length:number[],primary:number}
const profilesByMap=new WeakMap<Region,Profile>()
export function regionProfile(v:Village):Profile{
  const g=region(v.seed),cached=profilesByMap.get(g)
  if(cached)return cached
  const length=stations.map(i=>Math.round(corridor(g,i).length))
  const potential=g.stations.map((s,i)=>{
    let area=0
    for(let x=s.x-640;x<=s.x+640;x+=80)for(let y=s.y-640;y<=s.y+640;y+=80){
      if(x<0||x>=g.width||y<0||y>=g.height)continue
      if(g.biome(x,y)===i&&g.shore(x,y)<0)area++
    }
    const approach=onHomeBank(g,g.gates[i])?0:5
    const spring=i===1||i===2?Math.max(0,8+g.shore(s.x,s.y)/40):0
    const areaBonus=(area-(i===0?248:210))*.4
    return Math.max(5,Math.min(64,Math.round(32+(1190-length[i])/17+areaBonus+spring-approach)))
  })
  let bends=0
  for(let y=g.hub.y;y<g.hub.y+900;y+=12)bends+=Math.abs(g.river[y].x-g.river[y+12].x)
  potential.push(Math.max(5,Math.min(64,Math.round(34+(326-bends)/3.4))))
  const primary=potential.indexOf(Math.max(...potential))
  const reason=primary===4?'下游河道较直，适合沿溪拼船运货。':
    routeNames[primary]+'约 '+Math.round(length[primary]/8)+' 步，沿线有利于发展'+products[primary]+'。'
  const result={name:profiles[primary],primary,reason,potential,length}
  profilesByMap.set(g,result)
  return result
}

export function observeRoutes(v:Village){
  const r=v.civic.routes
  if(!r?.enabled||r.day===v.life.day)return
  const need=demand(v),s=supplies(v)
  const pressure=(k:number,short:boolean)=>Math.max(0,Math.min(7,k+(short?1:-1)))
  r.food=pressure(r.food,s.food+v.pantry.rations<1.65*need.food)
  r.water=pressure(r.water,s.water<1.65*need.water)
  r.tools=pressure(r.tools,v.pantry.tools<4&&v.civic.ore+2*v.civic.ingots<2)
  r.day=v.life.day
}

export function routesFor(v:Village){
  const geo=regionProfile(v)
  const r=v.civic.routes,g=region(v.seed),n=Math.max(1,v.team.length)
  const [farm,craft,trade,care]=influences(v)
  const weight=[farm,care*.75+farm*.25,care*.55+trade*.45,craft,trade]
  const ratings=talents.map((match,i)=>{
    const talent=v.team.reduce((s,w)=>s+w.traits.filter(t=>match.includes(t)).length,0)
    return geo.potential[i]+Math.min(25,talent/n*22)+weight[i]*44+(i===geo.primary?10:0)
  })
  const strongest=Math.max(...ratings)
  const plus=(i:number)=>ratings[i]>=strongest-10||ratings[i]>=79
  const forest=plus(0)||stage(v,0)>0,water=plus(1)||stage(v,1)>0
  const snow=plus(2)||stage(v,2)>0,mine=plus(3)||stage(v,3)>0
  // An established road has regular customers. Starting a new quay should
  // win against that business, not merely approach it on one busy shift.
  const served=r.deals.slice(0,4).some(n=>n>=5)
  const river=v.has('pier')||(served?ratings[4]>=strongest&&trade>.27:plus(4))
  const imports=r.deals[0]+r.deals[1]+r.deals[2]+r.deals[4]
  const pressure=[r.food*4,r.water*5,r.food*4,imports&&r.tools<5?-8:r.tools]
  const open=stations.filter(i=>stage(v,i)===4)
  const cost=open.length*17+Math.max(0,open.length*2+2-n)*4
  const proposals=stations.flatMap(i=>{
    const underway=stage(v,i)
    if(underway===4)return []
    const forced=v.frontier.target===i
    const price=52+cost+(i===3?6:0)
    const rival=Number((i===0&&stage(v,2)>0)||(i===2&&stage(v,0)>0))*18
    const score=ratings[i]+pressure[i]+(forced?250:0)+(underway?110:0)-rival
    if(!forced&&!underway&&open.length&&(score<price||n<open.length*2+3&&pressure[i]<18))return []
    return [{i,score,across:!v.connected&&!onHomeBank(g,g.gates[i])}]
  }).sort((a,b)=>b.score-a.score)
  const preferred=proposals[0]
  return {forest,water,snow,mine,river,ratings,across:preferred?.across??false,
    next:preferred&&!preferred.across?preferred.i:-1,requested:preferred?.i??-1}
}

export function routeTitle(v:Village):string{
  const counts=v.civic.routes.deals
  const high=Math.max(...counts)
  if(high)return routeNames[counts.indexOf(high)]
  if(v.trading)return routeNames[4]+'备货'
  const first=stations.find(i=>stage(v,i)===4)
  return first===undefined?'勘察商路':routeNames[first]+'备货'
}

export function routeReport(v:Village):string[]{
  const r=v.civic.routes
  if(!r?.enabled)return []
  const g=regionProfile(v),plan=routesFor(v),i=plan.requested
  const selection=i<0?'已有路线足够，暂留荒地。':plan.across?routeNames[i]+'在对岸，先等木桥通行。':
    '下一步考察'+routeNames[i]+'，适合'+talents[i].join('、')+'的居民。'
  const rates=['两份鲜果换两次工具用量，一果一蜜可换三次','两份谷物换两次工具用量，两份餐包可换三次',
    '一份鲜鱼加一捆木料，熏制鱼干换四次工具用量','售出五次工具用量，换两捆木料','每船至少装两类货，换一次工具用量']
  const most=r.deals.indexOf(Math.max(...r.deals)),leader=routeNames[most]
  const expert=v.team.find(w=>w.traits.some(t=>talents[most].includes(t)))
  const reason=expert?'。'+expert.name+'的「'+expert.traits.find(t=>talents[most].includes(t))+'」也适合这条路线。':'。'
  const current=r.deals[most]?'目前成交最多的是'+leader+reason:'近期还没有成交，先看本地供应和人手。'
  const shortage=['口粮','饮水','工具'].filter((_,k)=>[r.food,r.water,r.tools][k]>=3)
  return [current,selection,...(shortage.length?['近期'+shortage.join('、')+'偏紧，村民会优先考虑补给。']:[]),
    '签收 '+r.deals.reduce((a,b)=>a+b,0)+' 单，累计换回 '+r.uses+' 次工具用量、'+r.timber+' 捆木料。陆路需收到下一趟货才结账。',
    ...routeNames.flatMap((name,k)=>{
      const active=k===4?v.has('pier'):stage(v,k)>0
      if(!active&&!r.deals[k])return []
      const status=k===4?'商船':Math.round(g.length[k]/8)+' 步 · '+stage(v,k)+'/4'
      return [name+' · '+status+'　'+rates[k]+'。'+(r.last[k]||'待备货')]
    })]
}

// A paid return order belongs to one new arrival. The local shift pays
// its input now; only a later receipt can credit the merchant's payment.
export function tradeShift(s:Roster,opening:{rations:number,honey:number,tools:number},counter:number){
  const v=s.v,r=v.civic.routes
  if(!r?.enabled||r.settled===v.life.day)return
  const traffic=trips(v),need=demand(v)
  const fresh=traffic.map((n,i)=>n>r.seen[i])
  r.seen=traffic;r.settled=v.life.day
  let tools=Math.min(opening.tools,v.pantry.tools)
  for(const [i,arrived] of fresh.entries()){
    if(!arrived)continue
    if(i===4||r.pending[i]){
      const timber=i===3
      const amount=i===4?1:r.pending[i]
      if(timber){r.timber+=amount;v.wood+=amount}
      else{r.uses+=amount;v.pantry.tools+=amount}
      if(i!==4)r.pending[i]=0
      r.deals[i]++
      r.last[i]='第 '+v.life.day+' 日，'+products[i]+'换回 '+amount+(timber?' 捆木料':' 次工具用量')
      benefit(v,[0,3,2,1,2][i])
      if(r.deals[i]===1)v.civic.events.push(routeNames[i]+'首单 · '+r.last[i])
    }
    if(i===4)continue
    const {food,water}=supplies(v)
    // A smith sells tools without consuming any meal supplies. A stocked
    // bakehouse can cover the extra reserve even in a small mining village.
    const reserve=food+(i===3?Math.min(need.food,opening.rations):0)
    if(reserve<need.food*2+2||water<need.water||i!==3&&v.pantry.tools>=32)continue
    const job=i===0?{
      task:'采制林果干',cargo:opening.honey?'鲜果与蜂蜜':'两份鲜果',minutes:112,
      ready:s.onHand('fruit')>=(opening.honey?1:2),reward:opening.honey?3:2,
      pay:()=>{withdraw(v,'fruit',opening.honey?1:2);if(opening.honey)v.pantry.honey--}
    }:i===1?{
      task:'为绿洲商队备粮',cargo:opening.rations>=4?'两份餐包':'两份谷物',minutes:99,
      ready:opening.rations>=4||s.onHand('grain')>=2,reward:opening.rations>=4?3:2,
      pay:()=>{if(opening.rations>=4)v.pantry.rations-=2;else withdraw(v,'grain',2)}
    }:i===2?{
      task:'制雪原鱼干',cargo:'一份鲜鱼与一捆木料',minutes:132,
      ready:s.onHand('fish')>=1&&v.wood>=2,reward:4,
      pay:()=>{withdraw(v,'fish',1);v.wood--}
    }:{
      task:'配货给矿区工棚',cargo:'五次工具用量',minutes:98,
      ready:tools>=10&&v.wood<8,reward:2,
      pay:()=>{v.pantry.tools-=5;tools-=5}
    }
    if(!job.ready)continue
    const order=s.book({from:-1,to:counter,role:i===3?'匠人':'搬运工',kind:'pack',
      task:job.task,cargo:job.cargo,minutes:job.minutes})
    if(!order)continue
    job.pay()
    r.pending[i]=job.reward
    r.last[i]='第 '+v.life.day+' 日，'+order.name+'交付'+job.cargo+'，待回款'
    if(!r.deals[i])v.civic.events.push(routeNames[i]+' · '+r.last[i])
  }
}

export function validRoutes(v:Village):boolean{
  const r=v.civic.routes
  const count=(n:number,max:number)=>Number.isSafeInteger(n)&&n>=0&&n<=max
  if(!r||r.enabled!==true||r.day!==v.life.day||r.settled!==r.day||!count(r.since,r.day)||
    ![r.food,r.water,r.tools].every(n=>count(n,7))||
    ![r.base,r.seen,r.deals,r.last].every(list=>Array.isArray(list)&&list.length===5)||
    !Array.isArray(r.pending)||r.pending.length!==4)return false
  const received=trips(v)
  if(!routeNames.every((_,i)=>count(r.seen[i],received[i])&&count(r.base[i],r.since?r.seen[i]:0)&&
    count(r.deals[i],Math.min(r.day-r.since,r.seen[i]-r.base[i]))&&
    typeof r.last[i]==='string'&&r.last[i].length<150&&!!r.last[i]===!!(r.deals[i]||r.pending[i])))return false
  const rates=[[2,3],[2,3],[4],[2]]
  if(!r.pending.every((n,i)=>n===0||(rates[i].includes(n)&&
    r.seen[i]-r.base[i]>r.deals[i]&&stage(v,i)===4&&r.day>r.since)))return false
  const [fruit,oasis,snow,mine,river]=r.deals
  const fixed=snow*4+river,food=fruit+oasis
  return river===v.ship.voyages-r.base[4]&&count(r.uses,fixed+food*3)&&r.uses>=fixed+food*2&&r.timber===mine*2&&r.seen[4]===v.ship.voyages
}
