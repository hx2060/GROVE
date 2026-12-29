import {node,xy} from './navigation'
import {river,type Point} from './world'
import type {Job,Village,Worker} from './village'

export type Freight='produce'|'fish'|'wool'
export const cargoTypes:Freight[]=['produce','fish','wool']
export const cargoName={produce:'农货',fish:'鲜鱼',wool:'羊毛'}
export const berth=node(184,208)
const supplier={
  搬运工:{kind:'produce',stop:node(88,144),source:'西仓'},
  渔夫:{kind:'fish',stop:node(160,216),source:'鱼摊'},
  牧人:{kind:'wool',stop:node(96,264),source:'牧场'}
} as const
export type Shipping={
  phase:'waiting'|'approach'|'moored'|'leaving',
  ticks:number,voyages:number,hold:Freight[]
}
export function newShipping():Shipping{
  return {phase:'waiting',ticks:0,voyages:0,hold:[]}
}
// Lifetime production counters are not balances. Each parcel is in exactly
// one location: shore, a worker's hands, the boat, or a completed shipment.
export function shore(v:Village,kind:Freight){
  const made=kind==='produce'?v.delivered:kind==='fish'?v.marketFish:v.wool
  const free=v.civic?.free
  const sent=free?.active?free.shipments.shipped[kind]:v.ship.voyages
  return made-sent-Number(v.ship.hold.includes(kind))-Number(v.team.some(w=>w.freight===kind))
}
export function validShipping(v:Village){
  const s=v.ship
  if(!s||!['waiting','approach','moored','leaving'].includes(s.phase)||
    !Number.isSafeInteger(s.ticks)||s.ticks<0||!Number.isSafeInteger(s.voyages)||s.voyages<0||
    !Array.isArray(s.hold)||s.hold.some(k=>!cargoTypes.includes(k))||
    s.phase==='leaving'&&s.hold.length!==3)return false
  if(v.civic?.free?.active){
    const sent=v.civic.free.shipments?.shipped
    if(!sent||cargoTypes.some(k=>!Number.isSafeInteger(sent[k])||sent[k]<0||sent[k]>s.voyages)||
       sent.produce+sent.fish+sent.wool<2*s.voyages)return false
  }
  const hands=v.team.flatMap(w=>w.freight?[w.freight]:[])
  const all=[...hands,...s.hold]
  if(new Set(all).size!==all.length||!v.trading&&(s.voyages||all.length||s.phase!=='waiting')||
    hands.length&&s.phase!=='moored'||all.length&&s.phase!=='moored'&&s.phase!=='leaving')return false
  return v.team.every(w=>!w.freight||(!w.cargo&&w.role in supplier&&
    supplier[w.role as keyof typeof supplier].kind===w.freight))&&cargoTypes.every(k=>shore(v,k)>=0)
}
export function freightJob(v:Village,w:Worker):Job|null{
  const {ship}=v
  if(ship.phase!=='moored'||w.cargo||!(w.role in supplier))return null
  if(w.freight)return {
    kind:'board',target:berth,id:0,key:'berth',title:'装船 · '+cargoName[w.freight],
    left:false,duration:7,priority:100
  }
  const {kind,stop,source}=supplier[w.role as keyof typeof supplier]
  if(ship.hold.includes(kind)||shore(v,kind)<1)return null
  return {kind:'pack',target:stop,id:cargoTypes.indexOf(kind),key:'pack'+kind,title:source+'取'+cargoName[kind],
    left:kind!=='produce',duration:5,priority:100}
}

const crossing=26
export function advanceShipping(v:Village){
  const s=v.ship
  s.ticks++
  switch(s.phase){
    case 'waiting':
      // No speculative orders. All suppliers have finished a production loop.
      if(s.ticks>=(s.voyages?56:6)&&cargoTypes.every(k=>shore(v,k)>0)){
        s.phase='approach';s.ticks=0
      }
      break
    case 'approach':
      if(s.ticks>=crossing){s.phase='moored';s.ticks=0}
      break
    case 'moored':
      if(s.hold.length<3)s.ticks=0
      else if(s.ticks>=12){s.phase='leaving';s.ticks=0}
      break
    case 'leaving':
      if(s.ticks>=crossing){
        s.voyages++;s.phase='waiting';s.ticks=0;s.hold=[]
      }
      break
  }
}
export function boatPosition(v:Village):Point{
  const {phase,ticks}=v.ship
  const progress=Math.min(1,(ticks+(v.incident?0:v.mix))/crossing)
  const distance=phase==='approach'?1-progress:phase==='leaving'?progress:phase==='moored'?0:1
  // Ease into the west pier. At the widest bend leave room for a passing duck.
  const y=209+188*distance**1.35
  const {mid}=river(y)
  const bend=Math.exp(-(((y-303)/32)**2))
  return [mid+4*Math.max(0,1-distance*6)-5*bend,y]
}
// The line extends downriver from a fishing spot. Let the boat pass
// before casting again. A moored boat occupies the two northern spots.
export function lineBlocked(v:Village,w:Worker){
  if(v.ship.phase==='waiting'||w.job?.kind!=='fish'||w.path.length)return false
  if(v.ship.phase==='moored')return w.job.id<2
  const dy=boatPosition(v)[1]-xy(w.pos)[1]
  return dy>-18&&dy<55
}
export function tradeText(v:Village){
  const {phase,hold,voyages}=v.ship
  if(v.civic?.free?.active)return '两类货物即可开船，有余力可加装第三类。累计出航 '+voyages+' 趟。'
  if(phase==='waiting'){
    const missing=cargoTypes.filter(k=>shore(v,k)<1).map(k=>cargoName[k])
    if(missing.length)return '河畔集市在备货，还缺'+missing.join('、')+'。备齐后商船就会来。'
    return '西仓、鱼摊和牧场备好了货，等待下一趟商船。'
  }
  if(phase==='approach')return '第 '+(voyages+1)+' 趟商船正从下游驶来。'+v.team.filter(w=>w.role in supplier).map(w=>w.name).join('、')+'准备装货。'
  if(phase==='leaving')return '商船载着农货、鲜鱼和羊毛沿溪南下。村民已回到日常工作。'
  if(hold.length===3)return '三份货物已装齐，船夫准备离港。'
  const loading=v.team.filter(w=>w.freight).map(w=>w.name+'送'+cargoName[w.freight!])
  return '商船靠岸，已装 '+hold.length+' / 3。'+(loading.length?loading.join('、')+'。':'村民正在取货。')
}
