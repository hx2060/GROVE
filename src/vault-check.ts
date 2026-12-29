import {progressUnits} from './build12'
import {newRoutes,validRoutes} from './routes13'
import {newLegacy,validLegacy} from './legacy13'
import {validateLand} from './land11'
import {validIdentity} from './identity11'
import {validSeasons} from './seasons11'
import {validIndustry} from './industry11'
import {grades,type Run} from './civic'
import {allowed,type Deed,eligible,phases,plots} from './growth'
import {items,quantity,supplies} from './inventory'
import {extensionStart,stage} from './frontier'
import {validParcel} from './land-planner'
import {kindFor,reason,pressure} from './expansion'
import {upgradeIds} from './renewal'
import {validWatch} from './watch'
import {validShipping} from './trade'
import {validDistricts} from './districts'
import {valleyKinds} from './facilities'
import {validHousing} from './labor-crew'
import {valleyPlots,wishes,valleyOptions} from './valley'
import {traitNotes,aptitudes,validPractice} from './traits'
import type {Village} from './village'

function requireData(ok:unknown,section:string):asserts ok{
  if(!ok)throw Error('存档核对未通过 · '+section)
}
const between=(x:number,a:number,b:number)=>Number.isSafeInteger(x)&&x>=a&&x<=b
const text=(s:string,max=500)=>typeof s==='string'&&s.length<=max
const unit=(x:number)=>Number.isFinite(x)&&x>=0&&x<=1
const date=(x:number)=>between(x,-1,999999)
const values=(dict:Record<string,number>)=>Object.values(dict).every(quantity)

function ledger({book,v,rewards:r}:Run){
  const {history,current}=book,c=v.civic,f=v.frontier
  requireData(Array.isArray(history)&&history.length<=30&&date(current.day)&&text(book.repeat,60)&&
    quantity(book.flowers)&&quantity(book.misses),'任务手册')
  const entries=[current,...history]
  requireData(entries.every((e,i)=>date(e.day)&&(!i||e.day<entries[i-1].day)&&text(e.title,60)&&
    (!e.result||!!e.title&&['完成','休息','失约'].includes(e.result))&&
    Array.isArray(e.extras)&&e.extras.length<=4&&e.extras.every(a=>text(a.name,60)&&typeof a.done==='boolean')),
    '任务日期')
  const lastWin=entries.find(e=>e.result==='完成'),lastDay=entries.find(e=>e.result)
  requireData(quantity(r.days)&&date(r.last)&&quantity(r.renewals)&&r.renewals<=12&&
    (r.preference===undefined||upgradeIds.includes(r.preference))&&date(v.watch.lastDay)&&r.last<=v.watch.lastDay&&
    (!lastWin||lastWin.day===r.last)&&(!lastDay||lastDay.day===v.watch.lastDay)&&
    v.watch.lastDay<=current.day&&(current.day<0||!!current.result||current.day>v.watch.lastDay)&&
    quantity(v.life.day)&&v.life.day>=entries.filter(e=>e.result).length&&
    entries.filter(e=>e.result==='完成').length<=r.days,'奖励与日结日期')
  requireData([c.points,c.excellent,c.bonus,c.ore,c.ingots,f.grants,f.best,f.streak].every(quantity)&&
    c.points>=r.days+2*c.excellent&&c.points<=2*r.days+c.excellent&&c.excellent<=r.days&&c.bonus===c.excellent%3&&
    between(c.upkeep,0,5)&&between(c.fatigue,0,2)&&quantity(c.shortage)&&
    text(c.defender,60)&&text(c.reason,1000)&&text(c.loss)&&typeof c.fire==='boolean'&&
    f.grants<=r.days&&f.best<=f.grants&&f.streak<=f.best&&date(f.lastSuccess)&&f.lastSuccess<=r.last&&
    Array.isArray(c.pending)&&c.pending.length===3&&c.pending.every(quantity),'成长账本')
  requireData(Array.isArray(c.history)&&c.history.length<=90&&grades.includes(c.grade)&&
    new Set(c.history.map(e=>e.day)).size===c.history.length&&
    (!c.history.length||c.history[0].day===v.watch.lastDay&&c.history[0].grade===c.grade)&&
    c.history.every((e,i)=>{
      const old=entries.find(item=>item.day===e.day)
      const result=e.grade==='休息'||e.grade==='失约'?e.grade:'完成'
      return date(e.day)&&e.day>=0&&e.day<=v.watch.lastDay&&grades.includes(e.grade)&&text(e.title,60)&&
        (!i||e.day<c.history[i-1].day)&&text(e.note,1000)&&e.points===(result==='完成'?grades.indexOf(e.grade)+1:0)&&
        (!old||(old.title===e.title&&old.result===result))
    }),'分档记录')
  const wins=c.history.filter(e=>e.points).length,excellent=c.history.filter(e=>e.grade==='优秀').length
  const recorded=c.history.reduce((n,e)=>n+e.points,0),older=r.days-wins
  requireData(wins<=f.grants&&older>=0&&between(c.excellent-excellent,0,older)&&
    between(c.points-recorded,older+2*(c.excellent-excellent),2*older+(c.excellent-excellent))&&
    (c.free?.active||c.pending[0]+v.permitsUsed+v.renewal.used<=r.days+Math.floor(c.excellent/3))&&
    c.pending[1]+v.valley.days<=r.days&&c.pending[2]+f.order.length<=16,'日结收支')
}

function buildings(v:Village){
  const {site:s,valley:a,expansion:x,frontier:f}=v
  const live=v.civic.free?.active
  const possible=(past:Deed[],d:Deed)=>live?
    plots.includes(d.plot)&&allowed[d.plot].includes(d.design)&&!past.some(p=>p.plot===d.plot||p.design===d.design)&&
    (d.plot!=='meadow'||past.some(p=>p.plot==='crossing')):eligible(past,d.plot,d.design)
  requireData(v.work==='idle'&&v.built.length<=plots.length&&
    v.built.every((d,i)=>text(d.reason)&&possible(v.built.slice(0,i),d))&&
    (s===null||text(s.reason)&&possible(v.built,s)&&between(s.stage,0,phases.length-1)&&
      s.delivered===false&&(s.part===0||s.part===1&&s.stage===1)&&text(s.lastWorker,60))&&
    quantity(v.permitsUsed),'老村工地')
  const r=v.renewal,keys=Object.keys(r.built)
  requireData(keys.every(id=>upgradeIds.some(k=>k===id))&&upgradeIds.every(id=>{
    const seen=r.seen[id],built=r.built[id]
    return quantity(seen.count)&&between(seen.last,0,v.clock)&&text(seen.proposer,60)&&
      (!built||between(built.at,0,v.clock)&&quantity(built.uses)&&text(built.reason)&&text(built.lastWorker,60))
  })&&(r.site===null||upgradeIds.includes(r.site.id)&&!r.built[r.site.id]&&between(r.site.stage,0,2)&&
    text(r.site.reason)&&text(r.site.proposer,60))&&r.used===3*keys.length+(r.site?.stage??0)&&
    (live||v.completeTown||!keys.length&&!r.site),'改建记录')
  requireData(Array.isArray(a.lots)&&a.lots.length<=valleyPlots.length&&quantity(a.days)&&
    new Set(a.lots.map(l=>l.plot)).size===a.lots.length&&between(a.wish??0,0,wishes.length-1)&&
    a.lots.every(l=>valleyOptions(v,l.plot).includes(l.kind)&&between(l.stage,1,4)&&text(l.reason)&&
      text(l.worker,60)&&between(l.variant,0,3)&&quantity(l.tier))&&
    a.seed===v.seed&&Array.isArray(a.timeline)&&a.timeline.length===Math.min(a.days,48)&&
    a.lots.every(l=>a.timeline.filter(id=>id===l.plot).length===l.stage&&between(l.at,0,v.clock)&&between(l.turn,1,a.days))&&
    a.timeline.length===a.lots.reduce((n,l)=>n+l.stage,0)&&a.festivals===a.lots.reduce((n,l)=>n+l.tier,0)&&
    (a.choice===null||valleyOptions(v,a.choice.plot).includes(a.choice.kind))&&
    Array.isArray(a.history)&&a.history.length<=12&&a.history.every(t=>text(t)),'远谷选址')
  requireData(Array.isArray(x.lots)&&Array.isArray(x.recent)&&x.recent.length<=5&&
    typeof x.blocked==='boolean'&&x.recent.every(row=>Array.isArray(row)&&row.length<=Object.keys(pressure).length&&
      new Set(row).size===row.length&&row.every(signal=>Object.hasOwn(pressure,signal)))&&
    (live||!x.lots.length||v.completeTown&&a.lots.filter(l=>l.stage===4).length===valleyPlots.length)&&
    x.lots.every((l,i)=>valleyKinds.includes(l.kind)&&Object.hasOwn(pressure,l.signal)&&kindFor(l.signal)===l.kind&&
      (live?between(l.hits,1,5)&&text(l.reason,500)&&!!l.reason:between(l.hits,3,5)&&l.reason===reason(l.signal,l.hits))&&between(l.phase,1,4)&&
      between(l.start,(x.lots[i-1]?.turn??0)+1,f.grants)&&between(l.turn,l.start+Math.max(0,l.phase-(live?2:1)),f.grants)&&
      (i===x.lots.length-1||l.phase===4)&&validParcel(v,i)),'拓街坐标与工序')
  const q=v.civic.free
  if(live){
    const c=v.civic
    requireData([q.since,q.spent,q.issued,q.carried,q.from,q.quiet].every(quantity)&&q.since<=f.grants&&
      q.from<=2*q.since+Math.floor(c.excellent/3)+v.valley.days+v.expansion.lots.length*4+5&&
      q.issued<=f.grants-q.since+Math.floor(c.excellent/3)&&q.carried<=115&&
      q.from+q.spent===progressUnits(v)&&q.spent+c.pending[0]===q.issued+q.carried&&c.pending[1]===0&&
      Array.isArray(q.founders)&&q.founders.length<=3&&q.founders.every(s=>text(s,64))&&
      text(q.note)&&text(q.wish,40)&&Array.isArray(q.recent)&&q.recent.length<=5&&
      q.recent.every(row=>Array.isArray(row)&&row.length<64&&row.every(k=>text(k,32)))&&
      Array.isArray(q.ideas)&&q.ideas.length<=4&&q.ideas.every(p=>text(p.name)&&text(p.key,32)&&text(p.reason)&&
        between(p.weight,-500,999)&&between(p.days,1,5))&&
      Array.isArray(q.starts)&&q.starts.length<=60&&new Set(q.starts.map(p=>p.id)).size===q.starts.length&&
      q.starts.every((p,i)=>between(p.day,1,v.life.day)&&between(p.grant,1,f.grants)&&(!i||q.starts[i-1].day>p.day)&&
        between(p.id,0,extensionStart+x.lots.length-1)&&text(p.name,64)&&text(p.reason)&&text(p.who,60)&&text(p.role,60)&&
        v.residents.some(w=>w.name===p.who)&&(p.id>=extensionStart||!!c.land.plots[p.id])),'自主营建记录')
  }
  requireData(Array.isArray(f.order)&&f.order.length<=16&&between(f.target,-1,3)&&
    f.order.every(i=>between(i,0,3)&&stage(v,i)<=4),'外区开拓')
}

function people(v:Village){
  const names=new Set(v.residents.map(w=>w.name)),team=new Set(v.team)
  requireData(v.team.length>0&&v.team.length===team.size&&names.size===v.residents.length&&
    Object.values(v.life.people).filter(p=>!p.away).length===team.size&&
    v.residents.every(w=>text(w.name,40)&&!!w.name&&!(w.name in Object.prototype)&&Object.hasOwn(aptitudes,w.role)&&
      ['bowlhair','curlyhair','longhair','mophair','shorthair','spikeyhair'].includes(w.hair)&&
      Array.isArray(w.traits)&&between(w.traits.length,2,3)&&new Set(w.traits).size===w.traits.length&&
      w.traits.every(t=>Object.hasOwn(traitNotes,t))&&validPractice(w.practice)&&
      [w.finished,w.helped,w.fed].every(quantity)&&w.cargo===''&&!w.freight&&!w.job&&Array.isArray(w.path)&&w.path.length===0)&&
    v.team.every(w=>v.residents.includes(w)&&Object.hasOwn(v.life.people,w.name)&&!v.life.people[w.name].away),
    '居民身份和岗位')
  requireData(Object.entries(v.life.people).every(([id,p])=>names.has(id)&&
    [p.health,p.thirst,p.hunger,p.discontent].every(n=>between(n,0,100))&&quantity(p.away)&&quantity(p.recovery)&&
    typeof p.warning==='boolean'&&typeof p.pending==='boolean'),
    '居民健康')
  const c=v.civic,b=c.labor,address=(id:number)=>between(id,-1,extensionStart+v.expansion.lots.length-1)
  requireData([b.beds,b.joined,b.pressure,b.healed,b.water,b.food,b.lastJoin,b.clinic,b.host,b.patrol].every(quantity)&&
    b.beds>=v.team.length&&Number.isFinite(b.total)&&b.total>=0&&Number.isFinite(b.used)&&
    b.used>=0&&b.used<=b.total+.01&&Array.isArray(b.waiting)&&b.waiting.every(t=>text(t))&&
    Array.isArray(b.worked)&&b.worked.every(address)&&
    Object.entries(b.hours).every(([name,h])=>names.has(name)&&Number.isFinite(h)&&h>=0&&h<=8)&&
    Object.keys(v.life.people).every(name=>Object.hasOwn(b.homes,name))&&
    Object.entries(b.homes).every(([name,id])=>names.has(name)&&address(id))&&
    Object.entries(b.posts).every(([name,i])=>names.has(name)&&between(i,0,3)),'人力和驻地')
  const hours=new Map<string,number>(),until=new Map<string,number>()
  requireData(Array.isArray(c.orders)&&c.orders.every(o=>{
    if(!names.has(o.name)||!address(o.from)||!address(o.to)||!text(o.cargo)||!text(o.task)||
      !unit(o.start)||!unit(o.end)||o.start>=o.end||o.start<(until.get(o.name)??0))return false
    until.set(o.name,o.end)
    if(o.task!=='轮休待命')hours.set(o.name,(hours.get(o.name)??0)+8*(o.end-o.start))
    return true
  }),'工单时间或工位')
  const paid=Object.values(b.hours).reduce((n,h)=>n+h,0)
  requireData(Math.abs(paid-b.used)<.01&&Array.from(hours).every(([name,h])=>Math.abs(h-b.hours[name])<.006),
    '工时与工单')
}

function inventory(v:Village){
  const l=v.life,p=v.pantry
  requireData([v.wood,v.hay,p.flour,p.apples,p.honey,p.rations,p.tools,p.baked,p.repaired,p.meals].every(quantity)&&
    values(l.stock)&&values(l.incoming)&&values(l.outgoing)&&Array.isArray(v.stock)&&v.stock.every(t=>text(t,32))&&
    items.every(k=>quantity(l.stock[k])&&l.stock[k]===l.incoming[k]-l.outgoing[k]),'库存与收支')
  requireData([v.delivered,v.marketFish,v.wool].every(quantity)&&validShipping(v),'商船与货物')
  requireData(v.civic.ore+2*v.civic.ingots<=v.districts[3].delivered,'矿石与冶炼')
  const s=supplies(v)
  requireData(s.food<=s.foodCap&&s.water<=s.waterCap,'粮仓和水仓容量')
  requireData(validDistricts(v),'外区在途与签收')
  requireData(Array.isArray(v.civic.trips)&&v.civic.trips.every(t=>between(t.line,0,3)&&
    [t.begin,t.end,t.a,t.b].every(unit)&&t.begin<t.end&&quantity(t.cargo)),'车队行程')
}

export function checkRun(run:Run){
  const {v}=run
  requireData(v.schema===2&&v.civic.active===true&&between(v.seed,0,0xffffffff)&&quantity(v.clock)&&
    Array.isArray(v.civic.events)&&v.civic.events.every(t=>text(t))&&Array.isArray(v.life.events)&&
    Array.isArray(v.rows)&&v.rows.length===12&&v.rows.every(r=>between(r.stage,0,5))&&
    v.life.events.every(t=>text(t))&&validWatch(v)&&!v.incident,'世界版本')
  ledger(run)
  requireData(validIdentity(v),'居民偏好与劳作记忆')
  requireData(v.civic.land?.enabled&&validateLand(v),'地块位置')
  requireData(validIndustry(v),'改造与生产账本')
  requireData(validSeasons(v),'季节供需')
  buildings(v)
  people(v)
  requireData(validHousing(v),'入住与床位')
  inventory(v)
  const {routes,legacy,free}=v.civic
  requireData(typeof routes?.enabled==='boolean'&&routes.enabled===legacy?.enabled,'发展记录版本')
  if(routes.enabled){
    requireData(free?.active&&validRoutes(v),'产业与贸易路线')
    requireData(v.frontier.grants===run.rewards.days&&validLegacy(v),'庭院与纪念物')
  }else{
    // Earlier releases have no such ledgers. A disabled record carrying any
    // progress would bypass both validation and the one-time import baseline.
    requireData(JSON.stringify(routes)===JSON.stringify(newRoutes())&&
      JSON.stringify(legacy)===JSON.stringify(newLegacy()),'旧版发展记录')
  }
}
