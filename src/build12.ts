import type {Village} from './village'
import type {Work} from './labor'
import {designs,phases,plots,proposed} from './growth'
import {lotName} from './facilities'
import {valleyStages,valleyNames} from './valley'
import {valleyStart,extensionStart} from './frontier'
import {renewalOffers,upgrades,finishRenewalStep} from './renewal'
import {locate,options} from './council12'
import {storageNeed} from './supply12'

type Bid=Work & {finish:(who:string)=>void}
export function authorize(v:Village,limit:number){
  const c=v.civic
  if(c.pending[0]>=limit)return false
  c.pending[0]++;c.free.issued++
  return true
}
export function progressUnits(v:Village){
  return v.permitsUsed+v.renewal.used+v.valley.days+v.expansion.lots.reduce((n,l)=>n+l.phase,0)
}
function pay(v:Village,units=1){
  const c=v.civic
  if(units>c.pending[0])throw Error('施工机会不足')
  c.pending[0]-=units;c.free.spent+=units
  if(units===2)c.identity.crews--
}
function opened(v:Village,id:number,name:string,why:string,who:string){
  const q=v.civic.free
  q.starts.unshift({day:v.life.day,grant:v.frontier.grants,id,name,reason:why,who,
    role:v.team.find(w=>w.name===who)?.role??'村民'})
  q.starts.length=Math.min(60,q.starts.length)
  q.wish='';v.valley.wish=0;q.quiet=0
  v.civic.events.push(name+'定址 · '+why)
}
function renovation(v:Village):Bid|undefined{
  const r=v.renewal,pick=renewalOffers(v)[0]
  const p=r.site??(pick?{id:pick.id,stage:0 as const,proposer:pick.proposer,reason:pick.reason,lastWorker:''}:null)
  if(!p)return
  return {to:{well:1,net:6,hay:3,table:-1}[p.id],task:upgrades[p.id].steps[p.stage],wood:p.stage===1?1:0,finish:who=>{
    pay(v);r.site=p;r.used++
    finishRenewalStep(v,v.residents.find(w=>w.name===who)!)
  }}
}

// Each shift reserves at most one possible new address. If the application
// loses to a more urgent job or fails to find a worker, rollback the preview.
export function planToday(v:Village,ok:boolean,requests:Bid[]){
  const c=v.civic,q=c.free,f=v.frontier
  const choices=options(v,true)
  const hold=v.expansion.lots.at(-1)
  const active=hold&&hold.phase<4?hold:undefined
  const inherited=v.valley.lots.find(l=>l.stage<4)
  const next=choices[0]
  const waiting=v.site?designs[v.site.design].name:active?lotName(active):inherited?valleyNames[inherited.kind]:''
  q.note=waiting?waiting+' · 续建中':next?'下次考虑'+next.name+' · '+next.reason:'观察用工和余量，暂留林地'
  if(!ok||!c.pending[0])return
  const boost=c.identity.crews>0&&c.pending[0]>=2
  const old=renovation(v)
  if(!waiting&&old&&(v.renewal.site||!next||!next.urgent&&!q.wish&&c.identity.priority!==2)){
    q.note='乡亲提议 · '+old.task
    requests.push(old)
    return
  }
  if(inherited){
    const name=valleyNames[inherited.kind],i=inherited.plot
    requests.push({to:valleyStart+i,wood:inherited.stage===2?1:0,task:name+' · '+valleyStages[inherited.stage],finish:who=>{
      pay(v);inherited.stage++;inherited.worker=who;inherited.at=v.clock
      inherited.turn=++v.valley.days;v.valley.latest=i;v.valley.timeline.push(i)
      q.note=name+' · '+valleyStages[inherited.stage-1]
    }})
    return
  }
  const offer=waiting?undefined:locate(v,choices)
  const bid=offer?.bid
  const p=v.site??(bid?.home&&bid.design?proposed({plot:bid.home,design:bid.design,reason:bid.reason}):null)
  const street=active??offer?.lot
  v.expansion.blocked=!!(choices.length&&!offer&&!waiting)
  if(p){
    const id=plots.indexOf(p.plot),name=designs[p.design].name
    const units=boost&&p.stage===0?2:1
    const label=units===2?'协建标界清地':phases[p.stage]
    requests.push({to:id,wood:Number(p.stage===2||p.stage===3),task:name+' · '+label,finish:who=>{
      pay(v,units)
      if(!p.stage)opened(v,id,name,p.reason,who)
      p.lastWorker=who;p.stage+=units;v.permitsUsed+=units
      if(p.stage===2&&!p.part&&!['pier','market','crossing'].includes(p.plot))v.wood++
      p.part=0;v.site=p
      if(p.stage===5){
        v.built.push({plot:p.plot,design:p.design,reason:p.reason});v.site=null
      }
      q.note=name+' · '+label+' '+p.stage+'/5'
    }})
    return
  }
  if(street){
    if(!active)v.expansion.lots.push(street)
    const id=extensionStart+v.expansion.lots.length-1,phase=active?active.phase:0,units=boost&&!phase?2:1
    const name=lotName(street),label=units===2?'协建立桩清地':valleyStages[phase]
    let done=false
    requests.push({to:id,wood:Number(phase===2),task:name+' · '+label,finish:who=>{
      pay(v,units)
      street.phase=phase+units;street.turn=f.grants
      if(!active)opened(v,id,name,street.reason,who)
      q.note=name+' · '+label+' '+street.phase+'/4'
      done=true
    }})
    return ()=>{if(!done&&!active)v.expansion.lots.pop()}
  }
  q.quiet++
  const s=storageNeed(v)
  q.note=v.expansion.blocked?'可达街沿不足，暂缓开工':
    s.foodRefit||s.waterRefit?'储备需要空间，先评估原址扩容':
    q.ideas.length?'等需求持续后再动工':'供需平稳，暂留林地'
}
