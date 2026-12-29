import {condition,valleyCount,withdraw} from './livelihood'
import {walkLength} from './paths10'
import {postStart} from './frontier'
import {distance,node} from './navigation'
import type {Village,Worker} from './village'
import type {Journal,Result} from './journal'

const goods={grain:'谷物',fish:'鲜鱼',fruit:'鲜果',water:'饮水'}
type Item=keyof typeof goods
type Alarm={
  start:number,day:number,soldier:string,defense:number,interceptedBy:string,
  checked:boolean,item:Item|'',stolen:number
}
type Entry={day:number,done:boolean}

export function newWatch(){
  return {log:[] as Entry[],lastDay:-1,last:null as Alarm|null}
}

// Fold the prior edition's local task diary into training only. Importing
// a missed date must not launch an old attack or deduct supplies again.
export function importWatch(v:Village,book:Journal){
  if(v.watch.lastDay>=0)return
  const entries=[book.current,...book.history.filter(d=>d.day<book.current.day)].filter(d=>d.result&&d.day>=0)
    .sort((a,b)=>a.day-b.day)
  for(const {day,result} of entries){
    if(day<=v.watch.lastDay)continue
    v.watch.lastDay=day
    if(result!=='休息')v.watch.log.push({day,done:result==='完成'})
  }
  v.watch.log=v.watch.log.slice(-7)
}

// A trained volunteer keeps their ordinary trade. Training comes from recent
// kept commitments or from the outpost. Rest and unvisited dates never count.
function aptitude(v:Village,w:Worker){
  const h=condition(v,w)
  // The river occupations work near the endangered bank. Prefer them to
  // a distant specialist who would spend the whole raid crossing the map.
  if(v.civic?.active){
    const b=v.civic.labor,post=b.posts[w.name],at=post===undefined?b.homes[w.name]??-1:postStart+post
    const route=walkLength(v,at,-1)
    return h.health-h.discontent*.5+(w.traits.includes('守夜人')?24:0)+
      (w.role==='护林员'?25:0)+(w.traits.includes('健步')?12:0)-Math.min(200,route/6)
  }
  const near=w.role==='牧人'||w.role==='渔夫'||w.role==='搬运工'
  return h.health-h.discontent*.5+(w.traits.includes('守夜人')?24:0)+
    (w.traits.includes('健步')?16:0)+(w.traits.includes('热心肠')?8:0)+
    (near?34:w.role==='护林员'?12:0)-(distance(w.pos,node(64,184))>54?80:0)
}
function roster(v:Village){
  const posts=valleyCount(v,'guard'),total=v.watch.log.length
  const wins=v.watch.log.filter(d=>d.done).length
  const manned=v.civic?.active?Math.min(posts,v.civic.labor.patrol):posts
  const trained=manned?3:Math.min(3,wins)
  const candidates=trained===3&&v.connected?v.team.filter(w=>{
    const h=condition(v,w)
    return !h.away&&h.health>=35
  }).sort((a,b)=>aptitude(v,b)-aptitude(v,a)):[]
  const soldier=candidates[0]?.name??''
  const defense=Math.min(10,wins+(manned?manned+1:0)+Number(!!soldier))
  return {total,wins,trained,soldier,defense,posts,manned}
}
function result(a:Alarm){
  return a.stolen&&a.item?'损失 '+a.stolen+' 份'+goods[a.item]:
    a.checked?'仓库无损':'正在保护仓库'
}
export function watchStatus(v:Village){
  const r=roster(v),a=v.watch.last
  const active=!!v.incident?.daily&&!!a
  const soldier=active?a.soldier:r.soldier
  const defense=active?a.defense:r.defense
  const guard=soldier?'士兵'+soldier+'值守':v.connected?'村民轮值':'木桥通行后开始守备'
  const detail=active?guard+' · '+(v.incident!.retreat===null?'抵御西岸入侵':'入侵者已撤退')+' · '+result(a):
    guard+' · '+(r.posts?r.manned+'/'+r.posts+' 座哨塔有人值班':r.trained===3?'训练完成':'近 7 次记录还需 '+(3-r.trained)+' 次达标')
  const who=a?.interceptedBy?(a.interceptedBy===a.soldier?'士兵':'')+a.interceptedBy+'击退来敌':
    active?'西岸遇袭':'来敌撤走'
  const report=a?who+' · '+result(a)+(active?'':' · 已复工'):'尚无遇袭记录'
  return {...r,soldier,defense,active,detail,report}
}

export function recordDay(v:Village,result:Result,day:number){
  const s=v.watch
  if(!Number.isSafeInteger(day)||day<=s.lastDay)return false
  if(result==='失约'&&v.connected&&!v.incident){
    // Freeze the watch as it stood BEFORE the missed commitment. Later
    // training or the next journal entry must not change an ongoing raid.
    const {soldier,defense}=roster(v)
    if(!v.requestRaid(1))return false
    Object.assign(v.incident!,{daily:true,responding:true})
    s.last={day,start:v.clock,soldier,defense,interceptedBy:'',checked:false,item:'',stolen:0}
  }
  s.lastDay=day
  if(result!=='休息'){
    s.log.push({day,done:result==='完成'})
    if(s.log.length>7)s.log.shift()
  }
  return true
}

// Loot comes from the real household store, never from the separately
// accounted ship, mill, timber yard or a worker's hands. Leave a last unit.
function theft(v:Village,a:Alarm){
  a.checked=true
  if(v.incident?.retreat!==null||a.defense>=7)return
  const stock=v.life.stock
  const item=(Object.keys(goods) as Item[]).sort((a,b)=>stock[b]-stock[a])[0]
  const quantity=Math.min(a.defense>=3?1:2,stock[item]-1)
  if(quantity<=0)return
  a.stolen=withdraw(v,item,quantity)
  if(a.stolen)a.item=item
}

export function stepWatch(v:Village){
  const e=v.incident,a=v.watch.last
  if(!e?.daily||!a)return
  const age=v.clock-e.start
  // Better preparation buys the defender extra time to reach the raiders.
  if(!a.checked&&(e.retreat!==null||age>=18+3*a.defense))theft(v,a)
  if(e.retreat===null&&age>=76)e.retreat=v.clock
  // A single west-bank spot, no spread. Sparks burn out even if everyone
  // is trapped behind a narrow approach. Village.step handles safe release.
  if(age>=132&&e.damage.length){
    for(const fire of e.damage)v.effects.push({at:v.clock,site:fire.id,kind:'mist'})
    e.damage=[]
  }
}

export function validWatch(v:Village){
  const w=v.watch,e=v.incident
  if(!w||!Number.isSafeInteger(w.lastDay)||w.lastDay< -1||!Array.isArray(w.log)||w.log.length>7||
    !w.log.every((r,i)=>r&&typeof r.done==='boolean'&&Number.isSafeInteger(r.day)&&r.day>=0&&
      r.day<=w.lastDay&&(!i||r.day>w.log[i-1].day)))return false
  const a=w.last
  if(!a)return a===null&&!e?.daily
  const names=v.snapshot().residents.map(p=>p.name)
  if(!Number.isSafeInteger(a.day)||a.day<0||a.day>w.lastDay||!Number.isSafeInteger(a.start)||
     a.start<0||a.start>v.clock||!Number.isInteger(a.defense)||a.defense<0||a.defense>10||
     (a.soldier!==''&&!names.includes(a.soldier))||(a.interceptedBy!==''&&!names.includes(a.interceptedBy))||
     typeof a.checked!=='boolean'||!Number.isInteger(a.stolen)||a.stolen<0||a.stolen>2||
     (a.stolen?!a.checked||!Object.hasOwn(goods,a.item):a.item!==''))return false
  if(!e?.daily)return a.checked
  return e.start===a.start&&e.responding&&e.severity===1&&e.turn===0&&e.wasHit.length===1&&
    v.clock-e.start<=132&&(!a.soldier||v.team.some(w=>w.name===a.soldier))
}
