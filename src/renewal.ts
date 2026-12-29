import {distance,node} from './navigation'
import type {Trait} from './traits'
import type {Point} from './world'
import type {Village,Worker,Job} from './village'

export const upgradeIds=['well','hay','net','table'] as const
export type Upgrade=typeof upgradeIds[number]
type UpgradePlan={
  name:string,site:Point,stand:Point,steps:[string,string,string],effect:string,
  label:string,target:number,trait:Trait
}
export const upgrades:Record<Upgrade,UpgradePlan>={
  well:{
    name:'井边双提桶',site:[363,139],stand:[376,152],steps:['量井沿，标好桶位','运来提梁木料','装双桶，试绳结'],
    effect:'每次汲水能浇 3 垄，原来能浇 2 垄。',label:'井边取水',target:3,trait:'绿手指'
  },
  hay:{
    name:'西仓晾草架',site:[64,143],stand:[56,152],steps:['在西仓外插桩','运来晾架木料','架横杆，铺好草席'],
    effect:'西仓每捆麦秆或菜叶能晾成 1 份草料，原来要 2 捆。',label:'河边割草',target:2,trait:'热心肠'
  },
  net:{
    name:'河岸晒网架',site:[176,239],stand:[160,240],steps:['沿岸标出架位','运来架杆木料','钉好挂钩，张网试晒'],
    effect:'理网上架的基础工时减半，钓位等待从 22.5 秒缩短到 15 秒。',label:'溪湾收竿',target:4,trait:'从容'
  },
  table:{
    name:'村中长桌',site:[843,157],stand:[856,168],steps:['丈量书屋旁空地','运来桌板木料','装好桌脚，摆上碗碟'],
    effect:'在长桌用餐可加快 8 次劳作，别处吃点心仍是 5 次。',label:'村民用餐',target:5,trait:'好客'
  }
}

type Proposal={id:Upgrade,proposer:string,reason:string}
type RenewalSite=Proposal & {stage:0|1|2,lastWorker:string}
type Improvement=Omit<Proposal,'id'> & {lastWorker:string,at:number,uses:number}
const observation=()=>({count:0,proposer:'',last:0})
export function newRenewal(){
  return {
    site:null as RenewalSite|null,used:0,built:{} as Partial<Record<Upgrade,Improvement>>,
    seen:{well:observation(),hay:observation(),net:observation(),table:observation()}
  }
}

// Lunch guests reserve the actual benches. Someone passing the bookshop
// can join in; a worker across the river keeps their local break.
export const seats=[node(824,160),node(864,160),node(840,176)]
export function tableBreaks(v:Village,w:Worker,local:Job):Job[]{
  if(!v.renewal.built.table||!v.pantry.rations||w.fed||v.climate?.weather!=='晴'||
     v.climate.hour<6||v.climate.hour>=20)return [local]
  const nearby=w.traits.includes('好客')?38:24
  const seatsInReach=seats.filter(n=>distance(n,w.pos)<=nearby)
    .sort((a,b)=>distance(a,w.pos)-distance(b,w.pos))
  return [...seatsInReach.map(target=>({...local,key:'lifeSeat'+target,target,
    title:'长桌用餐',left:target===seats[1],reason:'书屋有点心，长桌旁还有座位。'})),local]
}

// A qualifying errand must have finished. Repeat visits increase urgency,
// but the person who first brought up the issue remains the proposer.
export function observeNeed(v:Village,id:Upgrade,w:Worker){
  if(v.renewal.built[id]||v.renewal.site?.id===id)return
  const s=v.renewal.seen[id]
  s.last=v.clock
  if(++s.count===upgrades[id].target)s.proposer=w.name
}
export function renewalNeed(v:Village,id:Upgrade){
  const {label,target}=upgrades[id]
  return {count:v.renewal.seen[id].count,label,target}
}
function explain(id:Upgrade,n:number){
  switch(id){
    case 'well':return '大家跑了 '+n+' 趟水井，换个提桶就能多浇一垄。'
    case 'hay':return '西仓缺草，已经去河边割了 '+n+' 回。不如把麦秆和菜叶也晾起来。'
    case 'net':return '在溪湾收了 '+n+' 回竿。岸边搭个架子，渔网能干得快些。'
    case 'table':return '大伙已吃了 '+n+' 餐。添张长桌，坐下来吃顿饱饭。'
  }
}
export function renewalOffers(v:Village){
  const offers:(Proposal & {count:number,score:number})[]=[]
  if((!v.civic?.free?.active&&!v.completeTown)||v.renewal.site)return offers
  for(const id of upgradeIds){
    if(v.civic?.free?.active&&(id==='well'&&!v.has('brook')||id==='net'&&!v.has('pier')||id==='hay'&&!v.has('meadow')))continue
    const {count,proposer,last}=v.renewal.seen[id]
    if(!proposer||v.renewal.built[id])continue
    const {target,trait}=upgrades[id]
    const keen=v.team.some(w=>w.name===proposer&&w.traits.includes(trait))
    // A long history matters less if the problem no longer recurs, e.g.
    // the shepherd may have stopped cutting grass since the last rotation.
    const need=id==='hay'?v.trends.lowHay:id==='well'?v.rows.filter(r=>r.stage>0&&r.stage<5&&!r.wet).length/6:
      id==='table'?Math.min(v.pantry.rations/8,1):Number(v.marketFish<=v.ship.voyages+1)
    const score=20+Math.min(20,Math.floor(4*count/target))+Math.max(0,30-Math.floor((v.clock-last)/10))+
      Math.round(20*Math.min(1,need))+(keen?8:0)
    offers.push({id,proposer,count,score,reason:explain(id,count)})
  }
  return offers.sort((a,b)=>b.score-a.score)
}
export function startRenewal(v:Village,preferred?:Upgrade){
  if(!v.completeTown||v.incident||v.work!=='idle'||v.site)return false
  const r=v.renewal
  if(!r.site){
    const offer=renewalOffers(v).find(o=>preferred===undefined||preferred===o.id)
    if(!offer)return false
    const {id,proposer,reason}=offer
    r.site={id,proposer,reason,stage:0,lastWorker:''}
  }else if(preferred!==undefined&&preferred!==r.site.id)return false
  r.used++
  v.work='working'
  return true
}
export function finishRenewalStep(v:Village,w:Worker){
  const r=v.renewal,s=r.site!
  if(s.stage===1)w.cargo=''
  if(s.stage===2){
    r.built[s.id]={proposer:s.proposer,reason:s.reason,lastWorker:w.name,at:v.clock,uses:0}
    r.site=null
  }else{
    s.lastWorker=w.name
    s.stage=s.stage===0?1:2
  }
  v.work='idle'
}

export function benefitText(v:Village,id:Upgrade){
  const n=v.renewal.built[id]?.uses
  if(n===undefined)return upgrades[id].effect
  if(!n)return '刚刚启用，等村民来用。'
  switch(id){
    case 'well':return '已打水 '+n+' 趟，多提了 '+n+' 垄的水。'
    case 'hay':return '已晾成 '+n+' 份草料送入西仓。'
    case 'net':return '已晒网 '+n+' 回，上架更快，钓位每回早 7.5 秒备好。'
    case 'table':return '已供应 '+n+' 餐，每餐能多加快 3 次劳作。'
  }
}
export function renewalProgress(v:Village){
  const s=v.renewal.site
  if(!s)return null
  const label=upgrades[s.id].steps[s.stage]
  const w=v.team.find(p=>p.job?.key==='construction'||p.cargo==='建材')
  const j=w?.job?.key==='construction'?w.job:undefined
  const effort=w&&j&&!w.path.length?Math.min(1,(w.elapsed+v.mix)/j.duration):0
  const ratio=s.stage===1?(Number(w?.cargo==='建材')+effort)/2:effort
  let detail='村民正在交接手头的活'
  if(v.incident)detail='先处理火情，改建进度保留'
  else if(v.work==='idle')detail='下次达标 · '+label
  else if(w&&j)detail=w.name+' · '+(w.path.length?'前往 · ':'')+j.title
  else if(s.stage===1)detail=w?w.name+' · 携料等候通行':v.wood?'等人到木场领料':'木场缺料，等待采材'
  return {done:s.stage,total:3,label,detail,ratio}
}

export function validRenewal(v:Village){
  const r=v.renewal
  if(!r||!r.built||Array.isArray(r.built)||!r.seen||!Number.isSafeInteger(r.used)||r.used<0||
    !Object.keys(r.built).every(id=>upgradeIds.includes(id as Upgrade)))return false
  const s=r.site
  if(s!==null&&(!s||!upgradeIds.includes(s.id)||![0,1,2].includes(s.stage)||r.built[s.id]||
    v.site||s.stage===0&&v.work!=='working'))return false
  if(r.used!==3*Object.keys(r.built).length+(s?s.stage+Number(v.work==='working'):0)||
    !v.completeTown&&r.used)return false
  const resident=(name:string)=>v.team.some(w=>w.name===name)||!!v.life?.people[name]?.away
  for(const id of upgradeIds){
    const a=r.seen[id],b=r.built[id]
    if(!a||!Number.isSafeInteger(a.count)||a.count<0||!Number.isSafeInteger(a.last)||a.last<0||a.last>v.clock||
      (a.count<upgrades[id].target?a.proposer!=='':!resident(a.proposer)))return false
    if(b!==undefined&&(!b||!Number.isSafeInteger(b.at)||b.at<a.last||b.at>v.clock||
      !Number.isSafeInteger(b.uses)||b.uses<0))return false
    const proposal=b??(s?.id===id?s:null)
    if(proposal&&(!a.proposer||a.proposer!==proposal.proposer||
      typeof proposal.reason!=='string'||!proposal.reason||proposal.reason.length>160||
      (s?.id===id&&s.stage===0?proposal.lastWorker!=='':!resident(proposal.lastWorker))))return false
  }
  if(!v.completeTown)return true
  const carriers=v.team.filter(w=>w.cargo==='建材')
  const crew=v.team.filter(w=>w.job?.key==='construction')
  if(carriers.length&&(carriers.length!==1||s?.stage!==1||v.work!=='working'))return false
  if(!crew.length)return true
  if(crew.length!==1||!s||v.work!=='working'||carriers.length&&crew[0]!==carriers[0])return false
  const expected=s.stage===0?'stake':s.stage===2?'finish':carriers.length?'unload':'supply'
  const j=crew[0].job!
  return j.kind===expected&&j.target===(expected==='supply'?v.woodStore:node(...upgrades[s.id].stand))
}
