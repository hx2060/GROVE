import type {Village} from './village'
import {extensionStart,isPost,settlements,type Hamlet} from './frontier'
import {hashSeed} from './rng'
import {guild} from './facilities'

export const milestones=[60,120,240,365,730]
export const landmarks=['花泉石灯','藤花拱门','金铃双亭','四季钟楼','星冠天仪']
export const roofNames=['原貌','描边新檐','彩瓦飞檐','金饰屋脊']
export const yardNames=['素地','门前花木','庭院小景','繁花满庭']
type House={born:number,points:number,work:number,style:number,variant:number}
type Memory={day:number,grant:number,id:number,label:string}
export function newLegacy(){
  return {enabled:false,last:0,since:0,homes:{} as Record<number,House>,memories:[] as Memory[]}
}
// The count is lifetime successful main goals. Display, streak breaks and
// rewinding a comparison never grant progress, and there is no second clock.
export function monument(v:Village){
  return v.civic?.legacy?.enabled?milestones.filter(n=>n<=v.frontier.grants).length:0
}
export function monumentName(v:Village){
  return landmarks[monument(v)-1]??'林间广场'
}
export function nextMilestone(v:Village){
  const n=v.frontier.grants
  const target=milestones.find(x=>x>n)??(Math.floor(n/365)+1)*365
  return {target,remaining:target-n,name:landmarks[milestones.indexOf(target)]??'星冠天仪 · '+target/365+' 周年'}
}
function completed(v:Village){
  return settlements(v).filter(p=>p.id>=0&&!isPost(p.id)&&p.phase===4)
}
function detail(v:Village,l:Hamlet):House{
  const style=guild(v.expansion.lots[l.id-extensionStart]?.signal??'')?.branch??
    (['wheat','garden','carrot','orchard','apiary','pen','granary'].includes(l.kind)?0:
    ['mill','forge','bakery'].includes(l.kind)?1:['wharf','stall','market','bridge'].includes(l.kind)?2:3)
  const variant=hashSeed([v.seed,v.civic.identity.people,l.x,l.y,l.kind].join('/'))%1000
  return {born:v.frontier.grants,points:v.civic.points,work:0,style,variant}
}
export function inheritLegacy(v:Village){
  const q=newLegacy()
  q.enabled=true
  q.last=q.since=v.frontier.grants
  // Credit old goals to the monument. Do not infer local activity from age.
  for(const l of completed(v))q.homes[l.id]=detail(v,l)
  v.civic.legacy=q
}
function levels(h:House,grants:number,points:number){
  const age=grants-h.born
  const local=h.work*2+age+Math.floor((points-h.points)/3)
  const yard=Number(local>=20+h.variant%14)+Number(local>=135+h.variant%61)+Number(local>=510+h.variant%131)
  const roof=Number(local>=56+h.variant%41)+Number(local>=275+h.variant%101)+Number(local>=840+h.variant%211)
  return {yard,roof,style:h.style,variant:h.variant}
}
export function patina(v:Village,id:number){
  const q=v.civic?.legacy,h=q?.enabled&&q.homes[id]
  return h?levels(h,v.frontier.grants,v.civic.points):{roof:0,yard:0,style:0,variant:0}
}
export function legacyTotals(v:Village){
  const ids=Object.keys(v.civic.legacy.homes).map(Number)
  const list=ids.map(id=>patina(v,id))
  return {roofs:list.filter(l=>l.roof).length,yards:list.filter(l=>l.yard).length,
    changes:list.reduce((n,l)=>n+l.roof+l.yard,0),total:list.length}
}
export function recordLegacy(v:Village){
  const c=v.civic,q=c.legacy,n=v.frontier.grants,day=v.life.day
  if(!q?.enabled||n<=q.last)return
  const value=c.grade==='优秀'?3:c.grade==='达标'?2:1
  const touched=new Set(c.orders.flatMap(o=>[o.from,o.to]))
  const news:Memory[]=[]
  for(const l of completed(v)){
    const h=q.homes[l.id]
    if(!h){q.homes[l.id]=detail(v,l);continue}
    const old=levels(h,q.last,c.points-value)
    // A site can earn at most one use per successful shift, even if several
    // people visited it. Unstaffed homes benefit at the slower town rate.
    if(touched.has(l.id))h.work++
    const now=levels(h,n,c.points)
    if(now.roof>old.roof||now.yard>old.yard){
      const label=l.name+' · '+(now.roof>old.roof?roofNames[now.roof]:yardNames[now.yard])
      news.push({day,grant:n,id:l.id,label})
    }
  }
  q.last=n
  if(milestones.includes(n)||n>730&&n%365===0){
    const label=n>730?'星冠天仪 · '+n/365+' 周年':monumentName(v)
    news.unshift({day,grant:n,id:-1,label})
  }
  if(!news.length)return
  q.memories=[...news,...q.memories].slice(0,24)
  const first=news[0]
  const msg=first.id===-1?'累计守约 '+n+' 天 · '+first.label:
    first.label+(news.length>1?'，另有 '+(news.length-1)+' 处焕新':'')
  c.events.push(msg)
  if(!c.loss&&(first.id===-1||c.lastSite<0))c.reason=msg
}
export function validLegacy(v:Village){
  const q=v.civic.legacy,n=v.frontier.grants,day=v.life.day
  const uint=(x:number,max:number)=>Number.isSafeInteger(x)&&x>=0&&x<=max
  if(q?.enabled!==true||!uint(q.since,n)||q.last!==n||!q.homes||typeof q.homes!=='object'||Array.isArray(q.homes)||
     !Array.isArray(q.memories)||q.memories.length>24)return false
  const all=completed(v)
  if(Object.keys(q.homes).length!==all.length)return false
  for(const l of all){
    const h=q.homes[l.id],ref=detail(v,l)
    if(!h||!uint(h.born,n)||h.born<q.since||!uint(h.work,n-h.born)||!uint(h.points,v.civic.points)||
       h.style!==ref.style||h.variant!==ref.variant||h.points<h.born||h.points>3*h.born||
       v.civic.points-h.points<n-h.born||v.civic.points-h.points>3*(n-h.born))return false
  }
  return q.memories.every((m,i)=>m&&uint(m.day,day)&&uint(m.grant,n)&&m.grant>q.since&&
    (i===0||m.day<=q.memories[i-1].day&&m.grant<=q.memories[i-1].grant)&&
    (m.id===-1?milestones.includes(m.grant)||m.grant%365===0:Number.isSafeInteger(m.id)&&Object.hasOwn(q.homes,m.id))&&
    typeof m.label==='string'&&m.label.length>0&&m.label.length<=90)
}
