import {observeRoutes} from './routes13'
import {recordLegacy} from './legacy13'
import {planToday,authorize} from './build12'
import {commitLand,surveyLand,endSurvey} from './land11'
import {beginSeason,demoClimate} from './seasons11'
import {offerRefit} from './industry11'
import {lotName} from './facilities'
import {walkLength} from './paths10'
import {remember,setResidents,influences,recordWork,priorities} from './identity11'
import {Village} from './village'
import {Journal,type Result} from './journal'
import {Rewards,climate,localDay} from './calendar'
import {grades,type Run,type Grade} from './civic'
import {valleyBuilt,valleyOffers,valleyNames,valleyStages} from './valley'
import {designs,phases,plots,proposed} from './growth'
import {observeExpansion,expansionProposal,expansionStatus} from './expansion'
import {stage,steps,nextStation,outposts,postStart,valleyStart,extensionStart} from './frontier'
import {prepareCrew,runShift,finishMeals,type Work} from './labor'
import {renewalOffers,upgrades,finishRenewalStep} from './renewal'
import {settleDistricts,stepDistricts,observeTraffic,growStop} from './districts'
import {withdraw,items} from './inventory'
import {watchStatus} from './watch'
import {hashSeed} from './rng'

export function beginLegacy(seed:number,day=localDay(new Date()),people=0):Run{
  return begin(seed,day,people,false)
}
export function begin12(seed:number,day=localDay(new Date()),people=0):Run{
  return begin(seed,day,people,true,false)
}
export function begin(seed:number,day=localDay(new Date()),people=0,live=true,regional=live):Run{
  const v=new Village(0,seed>>>0),book=new Journal(),rewards=new Rewards()
  // V9's constructor prepares an animation job. Shift work has its own ledger.
  for(const w of v.residents){w.job=null;w.path=[];w.elapsed=0}
  v.civic.active=true
  v.civic.free.active=live
  v.civic.routes.enabled=regional
  v.civic.legacy.enabled=regional
  v.civic.land.enabled=true
  setResidents(v,people)
  prepareCrew(v)
  if(live)v.civic.free.founders=v.team.map(w=>w.name+'·'+w.role)
  book.roll(day)
  return {v,book,rewards}
}
export function builtCount(v:Village){
  return v.level+valleyBuilt(v)+v.expansion.lots.filter(x=>x.phase===4).length
}
const goods={water:'饮水',grain:'谷物',fruit:'水果',fish:'鲜鱼'}
function assess(v:Village,day:number,grade:Grade){
  const f=v.frontier,c=v.civic,s=v.watch
  const points=Math.max(0,grades.indexOf(grade)+1)
  const ok=grade!=='休息'&&grade!=='失约'
  c.defender='';c.loss='';c.fire=false
  if(ok){
    f.streak=f.lastSuccess===day-1?f.streak+1:1
    f.best=Math.max(f.best,f.streak)
    f.lastSuccess=day;f.grants++
    c.points+=points
    const left=c.free.active?4:plots.length*phases.length+Object.keys(upgrades).length*3-v.permitsUsed-v.renewal.used
    if(c.free.active)authorize(v,left)
    else c.pending[0]=Math.min(c.pending[0]+1,Math.max(0,left))
    // Each pass is worth two points, each excellent three. The difference
    // is the lifetime number of maintenance days, independent of log expiry.
    const keeps=2*f.grants+c.excellent-c.points
    if(!c.free.active&&valleyBuilt(v)<12&&(grade!=='保持'||keeps%2===0))
      c.pending[1]=Math.min(c.pending[1]+1,48-v.valley.days)
    else if(!c.free.active&&grade==='保持'&&valleyBuilt(v)<12)c.events.push('保持一次，再保持一次可推进河谷。')
    c.upkeep+=points
    if(c.upkeep>=6&&f.order.length+c.pending[2]<16){c.upkeep-=6;c.pending[2]++}
    if(f.order.length+c.pending[2]>=16)c.upkeep=0
    if(grade==='优秀'){
      c.excellent++
      if(++c.bonus===3){
        c.bonus=0
        if(c.pending[0]<left){
          if(c.free.active)authorize(v,left)
          else c.pending[0]++
          c.identity.crews++
          c.events.push('三次优秀，村民自发协建，额外保留一次施工机会。')
        }else{
          for(const w of v.team){
            const p=v.life.people[w.name]
            if(p){p.discontent=Math.max(0,p.discontent-8);p.warning=p.discontent>=65}
          }
          c.events.push('三次优秀，村里办了一场庆典，住民不满降低 8。')
        }
      }
    }
    if(c.fatigue)c.fatigue--
  }else f.streak=0
  if(grade==='失约'){
    const {defense,soldier}=watchStatus(v)
    const losses=s.log.filter(x=>!x.done).length
    const pressure=Math.min(3,1+Math.floor((losses+1)/2))
    c.defender=soldier||v.team[0]?.name||''
    c.fatigue=Math.min(2,pressure)
    if(!v.connected)c.loss='营地休整，今天暂停新建'
    else{
      const fire=hashSeed(v.seed+'/alert/'+day)%2===0
      const k=items.slice().sort((a,b)=>v.life.stock[b]-v.life.stock[a])[0]
      const harm=defense>=7?0:Math.min(pressure,defense>=3?1:2)
      const burn=fire&&harm&&v.wood>0?1:0
      const stolen=withdraw(v,k,Math.max(0,Math.min(harm-burn,v.life.stock[k]-1)))
      v.wood-=burn
      c.fire=!!burn
      c.loss=(burn?'西仓火情已扑灭，修复用木 1 份':stolen?'夜间失窃':'村民守住仓库')+
        (stolen?'，损失'+goods[k]+' '+stolen+' 份':'')
      v.alarms++
      s.last={day,start:v.clock,soldier:c.defender,defense,interceptedBy:!harm?c.defender:'',
        checked:true,item:stolen?k:'',stolen}
    }
    c.events.push(c.loss+'。'+c.defender+'参与值守，守备 '+defense+'/10。')
  }
  s.lastDay=day
  if(grade!=='休息'){
    s.log.push({day,done:ok})
    if(s.log.length>7)s.log.shift()
  }
  return ok?points:0
}

// Capture only actual journeys. Their replay in either camera never calls unload.
function freightDay(v:Village){
  const span=312,first=v.clock
  v.civic.trips=[]
  const tape=v.civic.trips
  const rows=v.districts.map(d=>({phase:d.phase,cargo:d.cargo,at:d.start,due:d.due,since:first}))
  const flush=(i:number)=>{
    const r=rows[i]
    if((r.phase!=='inbound'&&r.phase!=='return')||v.clock===r.since||r.due<=r.at)return
    const progress=(t:number)=>Math.max(0,Math.min(1,r.phase==='inbound'?(t-r.at)/(r.due-r.at):(r.due-t)/(r.due-r.at)))
    tape.push({line:i,begin:(r.since-first)/span,end:(v.clock-first)/span,a:progress(r.since),b:progress(v.clock),cargo:r.cargo})
  }
  const end=first+span
  while(v.clock<end){
    const due=v.districts.map(d=>d.due>v.clock?d.due:end)
    v.clock=Math.min(end,...due)
    stepDistricts(v)
    for(let i=0;i<4;i++){
      const d=v.districts[i],r=rows[i]
      if(r.phase!==d.phase||r.at!==d.start||r.due!==d.due){
        flush(i)
        rows[i]={phase:d.phase,cargo:d.cargo,at:d.start,due:d.due,since:v.clock}
      }
    }
  }
  rows.forEach((_,i)=>flush(i))
  observeTraffic(v)
}

type Bid=Work & {finish:(name:string)=>void}
function worksFor(v:Village,requests:Bid[]){
  const c=v.civic,f=v.frontier
  if(!c.free.active&&c.pending[0]&&!v.completeTown){
    const choice=v.site??v.suggestions()[0]
    if(choice){
      const site=v.site??proposed(choice),to=plots.indexOf(site.plot)
      const cost=site.stage===2||site.stage===3?1:0
      const boost=site.stage===0&&c.pending[0]>1&&c.identity.crews>0
      requests.push({to,wood:cost,task:designs[site.design].name+' · '+(boost?'协建立桩清地':phases[site.stage]),finish:name=>{
        if(boost)c.identity.crews--
        site.lastWorker=name;site.stage+=boost?2:1
        v.permitsUsed+=boost?2:1;c.pending[0]-=boost?2:1
        if(site.stage===2&&!site.part&&!['pier','market','crossing'].includes(site.plot))v.wood++
        site.part=0;v.site=site
        if(site.stage===5){
          v.built.push({design:site.design,plot:site.plot,reason:site.reason});v.site=null
        }
      }})
    }
  }else if(!c.free.active&&c.pending[0]&&v.completeTown){
    const r=v.renewal,pick=renewalOffers(v)[0]
    const site=r.site??(pick?{id:pick.id,stage:0 as const,proposer:pick.proposer,reason:pick.reason,lastWorker:''}:null)
    if(site){
      const dest={well:1,net:6,hay:3,table:-1}
      requests.push({to:dest[site.id],task:upgrades[site.id].steps[site.stage],wood:site.stage===1?1:0,finish:name=>{
        r.site=site;r.used++;c.pending[0]--
        finishRenewalStep(v,v.residents.find(w=>w.name===name)!)
      }})
    }
  }
  const out=nextStation(v)
  if(c.pending[2]&&out>=0){
    const n=stage(v,out)
    requests.push({to:postStart+out,task:outposts[out]+' · '+steps[n],wood:n===2?1:0,finish:()=>{
      f.order.push(out);c.pending[2]--
      if(n===3&&f.target===out)f.target=-1
    }})
  }
  const valley=v.valley
  if(!c.free.active&&c.pending[1]&&valleyBuilt(v)<12){
    const list=valleyOffers(v)
    const pick=list.find(p=>p.plot===valley.choice?.plot&&p.kind===valley.choice.kind)??list[0]
    if(pick){
      const {plot,kind,reason}=pick
      requests.push({to:valleyStart+plot,task:valleyNames[kind]+' · '+valleyStages[pick.stage],wood:pick.stage===2?1:0,finish:name=>{
        let lot=valley.lots.find(l=>l.plot===plot)
        if(!lot){
          lot={plot,kind,reason,variant:hashSeed(v.seed+'/'+plot)%4,stage:0,at:0,tier:0,worker:name,turn:0}
          valley.lots.push(lot)
          if(!valley.choice)valley.wish=0
        }
        lot.worker=name;lot.stage++;lot.at=v.clock;lot.turn=++valley.days
        valley.latest=plot;valley.timeline.push(plot);valley.choice=null;c.pending[1]--
        valley.history.unshift(name+' · '+valleyNames[kind]+' · '+valleyStages[lot.stage-1])
        valley.history.length=Math.min(12,valley.history.length)
        if(valleyBuilt(v)===12)c.pending[1]=0
      }})
    }
  }
}

// Run on a detached state. The browser publishes it only after the transaction
// commits. Calendar credit, provisions and all work orders have one date key.
export function resolveDay(run:Run,grade:Grade,today:number,demo=false){
  const {v,book,rewards:r}=run,f=v.frontier,c=v.civic,d=book.current
  if(!grades.includes(grade)||!d.title||d.result||today<d.day||d.day<=v.watch.lastDay||d.day<=r.last)return false
  if(!Number.isSafeInteger(today)||!Number.isSafeInteger(d.day)||d.day<0)return false
  const result:Result=grade==='休息'||grade==='失约'?grade:'完成'
  const ok=result==='完成'
  if(ok&&!r.claim(d.day))return false
  if(result==='失约')book.misses++
  c.grade=grade;c.events=[];
  remember(v,grade)
  c.orders=[];c.lastSite=-1;c.reason=''
  const date=new Date(d.day*86400000)
  v.climate=demo?demoClimate(v.life.day+1):climate(new Date(date.getUTCFullYear(),date.getUTCMonth(),date.getUTCDate(),12))
  v.life.day++
  beginSeason(v)
  const points=assess(v,d.day,grade)
  if(c.routes?.enabled)observeRoutes(v)
  const requests:Bid[]=[]
  const grown=!c.free.active&&v.completeTown&&valleyBuilt(v)===12
  const before=v.expansion.lots.at(-1)
  const building=before&&before.phase<4?before:undefined
  const needs=c.free.active?[]:observeExpansion(v)
  const release=c.free.active?planToday(v,ok,requests):undefined
  if(ok)worksFor(v,requests)
  const extra=ok&&grown?(building??expansionProposal(v,needs)):undefined
  let accepted=false
  if(extra){
    if(!building)v.expansion.lots.push(extra)
    const phase=building?building.phase:0
    requests.push({to:extensionStart+v.expansion.lots.length-1,task:lotName(extra)+' · '+valleyStages[phase],
      wood:phase===2?1:0,finish:()=>{
        extra.phase=phase+1;extra.turn=f.grants
        if(!building){extra.start=f.grants;v.valley.wish=0}
        v.expansion.recent=[];v.expansion.blocked=false;accepted=true
      }})
  }
  const refit=ok?offerRefit(v):undefined
  if(refit)requests.push(refit)
  // This is a queue preference. A candidate still needs a viable site,
  // permission, worker and stock. Only completed work consumes the request.
  const favored=(bid:Bid)=>c.identity.priority===1?bid===refit:c.identity.priority===2&&
    bid!==refit&&(bid.to>=extensionStart||bid.to>=valleyStart&&bid.to<postStart||!v.completeTown&&bid.to>=0&&bid.to<valleyStart)
  const preferred=new Set(requests.filter(favored))
  // A short-handed settlement can take only a limited number of projects
  // per shift. Rank ongoing work, then season and local demand. Delayed
  // permits stay on the ledger even when a ward has to wait for a builder.
  if(requests.length>1&&(c.free.active||v.level>=2)){
    const [farm,craft,trade,care]=influences(v)
    const rank=(bid:Bid)=>{
      const rotation=(hashSeed(v.life.day+'/'+bid.to+'/'+v.seed)%100)/100
      if(bid===refit)return .4+craft+care*.7+rotation
      if(bid.to>=extensionStart)return 1.2+rotation
      if(bid.to>=postStart)return .65+trade*1.6+rotation
      if(bid.to>=valleyStart)return .6+Math.max(farm,care)*1.6+rotation+Math.min(.75,c.pending[1]*.09)
      return .55+craft*.8+rotation+Math.min(.95,c.pending[0]*.14)+(v.site?.stage===4?.5:0)
    }
    requests.sort((a,b)=>Number(preferred.has(b))-Number(preferred.has(a))||rank(b)-rank(a))
    const capacity=Math.max(1,Math.ceil(v.team.length*(grade==='优秀'?.77:.56)))
    for(const wait of requests.splice(capacity))c.events.push(wait.task+' · 先照顾当班急需，延后开工。')
  }
  surveyLand(v)
  const {builders,staffed}=runShift(v,requests)
  recordWork(v,walkLength)
  // Factories can reserve only goods present at the start of the shift.
  // Deliveries arriving during this replay are available for supper and the
  // next shift. Newly loaded carts leave after today's routes finish.
  freightDay(v)
  settleDistricts(v,result,staffed)
  const previous=v.districts.map(d=>d.hamlet)
  if(ok)growStop(v,staffed)
  finishMeals(v)
  for(const [i,bid] of requests.entries()){
    const who=builders[i]
    if(!who){c.events.push(bid.task+'等待人手或材料，机会保留。');continue}
    commitLand(v,bid.to)
    bid.finish(who)
    if(preferred.has(bid)&&c.identity.priority){
      c.events.push(priorities[c.identity.priority]+' · 已优先安排'+bid.task+'，下次由村民决定。')
      c.identity.priority=0
    }
    c.events.push(who+' · '+bid.task)
    if(c.lastSite<0||bid.to>=extensionStart||bid===refit){c.lastSite=bid.to;c.reason=bid.task}
  }
  if(extra&&!building&&!accepted)v.expansion.lots.pop()
  release?.()
  endSurvey(v)
  if(grown&&!accepted&&!building){
    v.expansion.recent.push(needs)
    if(v.expansion.recent.length>5)v.expansion.recent.shift()
  }
  for(const [i,district] of v.districts.entries())if(previous[i]!==district.hamlet){
    c.events.push(outposts[i]+'沿线聚落升级 · '+district.hamlet+' 级')
  }
  if(ok&&grown&&v.valley.lots.length){
    const l=v.valley.lots[hashSeed(v.seed+'/'+f.grants)%v.valley.lots.length]
    l.tier++;v.valley.festivals++
  }
  if(!c.free.active&&Object.keys(v.renewal.built).length===4)c.pending[0]=0
  r.renewals=v.renewal.used
  c.reason=c.loss||(grade==='休息'?'暂停施工，继续供给':c.reason||expansionStatus(v))
  if(ok&&f.streak===1&&v.life.day===1)c.events.push('第一份约定，林中有人安家。')
  if(ok&&c.legacy?.enabled)recordLegacy(v)
  c.history.unshift({day:d.day,title:d.title,grade,points,note:c.reason})
  c.history.length=Math.min(c.history.length,90)
  d.result=result;book.roll(today)
  return true
}
export function rehearse(run:Run,count:number,grade:Grade='达标'){
  for(let i=0;i<count;i++){
    const day=run.v.life.day+1
    run.book.roll(day)
    if(!run.book.current.title)run.book.plan('每天读一会儿',true)
    if(!resolveDay(run,grade,day,true))throw Error('演示日期无法结算 '+day)
  }
}
