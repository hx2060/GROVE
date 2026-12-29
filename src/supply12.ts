import type {Village} from './village'
import {valleyStart,extensionStart} from './frontier'
import {lotKind} from './facilities'
import {benefit,shippingTrades,supplies} from './inventory'
import {guilds} from './facilities'
import type {Roster} from './labor-shift'
export {isShipment} from './inventory'
import {demand} from './seasons11'

// A cellar belongs to an actual store or bridge warehouse. A spring needs
// a working well. Don't evict an occupied shop to "make room" on paper.
function canExtend(v:Village,key:'spring'|'cellar'){
  const h=v.civic.industry
  if(h.site?.key===key)return true
  const kind=key==='spring'?'cistern':'granary'
  const places:number[]=[]
  if(key==='spring'&&v.has('brook'))places.push(1)
  if(key==='cellar'){
    if(v.owns('granary'))places.push(0)
    if(v.connected)places.push(3)
  }
  for(const l of v.valley.lots)if(l.stage===4&&l.kind===kind)places.push(valleyStart+l.plot)
  v.expansion.lots.forEach((l,i)=>{
    if(l.phase===4&&lotKind(l)===kind)places.push(extensionStart+i)
  })
  return places.some(id=>{
    if(h.site?.id===id)return false
    const old=h.done[id]
    // Waiting through a refit's cooldown is cheaper than immediately
    // occupying another parcel. A new level opens at the next shift.
    return !old||old.key===key&&(old.level<2||old.day===v.life.day)
  })
}

// Capacity and supply are separate decisions. An empty warehouse calls for
// workers and a food source. A loaded wagon reserves just its actual load,
// not all potential future output of the depot.
export function storageNeed(v:Village){
  const n=v.team.length,now=demand(v),s=supplies(v)
  const [forest,oasis,snow]=v.districts
  // Four ordinary meals, or today's seasonal meal and two more, whichever
  // is greater. Leave two additional shares for potential residents.
  const food=Math.max(4*n,3*now.food+2)+forest.cargo+snow.cargo
  const water=Math.max(4*n,3*now.water+2)+oasis.cargo
  const foodGap=Math.max(0,food-s.foodCap),waterGap=Math.max(0,water-s.waterCap)
  return {food,water,foodGap,waterGap,
    foodRefit:foodGap>0&&canExtend(v,'cellar'),
    waterRefit:waterGap>0&&canExtend(v,'spring')}
}

export function newShipments(v?:Village){
  const old=v?.ship.voyages??0
  return {shipped:{produce:old,fish:old,wool:old},day:v?.life.day??0,seen:v?traffic(v,v.ship.voyages):[0,0,0],batches:[0,0,0],repairs:0,meals:0,last:['','','']}
}
export function shipmentReport(v:Village):string[]{
  const h=v.civic.free?.shipments
  if(!h)return []
  return shippingTrades.flatMap((signal,i)=>{
    if(!v.expansion.lots.some(l=>l.phase===4&&l.signal===signal))return []
    const title=guilds[signal].name
    const status=['商船靠岸才收富余农货',`余 ${h.meals} 趟行粮`,`余 ${h.repairs} 趟检修`][i]
    return [`${title} · 完成交货 ${h.batches[i]} 次 · ${status} · ${h.last[i]||'等候首单'}`]
  })
}

type Balance={voyages:number,crates:number,tools:number,rations:number}
function traffic(v:Village,voyages:number){
  return [voyages,v.districts.reduce((total,d)=>total+d.trips,0),v.districts[3].trips]
}

// Only new traffic offers business. Declined loads leave as well, so a
// workshop built later cannot claim a whole village history of orders.
export function dispatch(s:Roster,opening:Balance){
  const v=s.v,h=v.civic.free.shipments
  if(!v.civic.free.active||h.day===v.life.day)return
  const arrivals=traffic(v,opening.voyages)
  const need=demand(v),stock=supplies(v)
  const spare=stock.food>=2*need.food&&stock.water>=need.water
  for(const [i,signal] of shippingTrades.entries()){
    if(arrivals[i]<=h.seen[i]||!spare)continue
    const index=v.expansion.lots.findIndex(l=>l.phase===4&&l.signal===signal)
    if(index<0)continue
    const to=extensionStart+index
    const job=signal==='packing'?{
      ready:opening.crates>=4&&v.wood<9,task:'打包积压农货',cargo:'两箱农货',minutes:105,
      deliver:()=>{v.stock.splice(0,2);v.wood++;return '用两箱农货换回一捆木料'}
    }:signal==='canteen'?{
      ready:opening.rations>=12&&!h.meals,task:'为车队备餐',cargo:'三份餐包',minutes:111,
      deliver:()=>{v.pantry.rations-=3;h.meals=3;return '备好三份行粮，接下来三趟载货车速提高 12%'}
    }:{
      ready:opening.tools>=20&&!h.repairs,task:'检修货车',cargo:'六次工具用量',minutes:128,
      deliver:()=>{v.pantry.tools-=6;h.repairs=3;return '消耗六次工具用量，接下来三趟返程车速提高 20%'}
    }
    if(!job.ready)continue
    const work=s.book({from:-1,to,strict:signal==='toolshop',role:signal==='toolshop'?'匠人':'搬运工',kind:signal==='toolshop'?'forge':'pack',
      task:job.task,cargo:job.cargo,minutes:job.minutes})
    if(!work)continue
    h.batches[i]++
    h.last[i]='第 '+v.life.day+' 天，'+work.name+job.deliver()
    v.civic.events.push(guilds[signal].name+' · '+h.last[i])
    benefit(v,guilds[signal].branch)
  }
  h.day=v.life.day;h.seen=arrivals
}

export function validShipments(v:Village){
  const h=v.civic.free.shipments
  const count=(x:number,max:number)=>Number.isSafeInteger(x)&&x>=0&&x<=max
  if(!h||h.day!==v.life.day||![h.seen,h.batches,h.last].every(row=>Array.isArray(row)&&row.length===3)||
    !count(h.repairs,3)||!count(h.meals,3)||h.meals&&!h.batches[1]||h.repairs&&!h.batches[2])return false
  const arrivals=traffic(v,v.ship.voyages)
  return shippingTrades.every((signal,i)=>count(h.seen[i],arrivals[i])&&count(h.batches[i],Math.min(h.day,h.seen[i]))&&
    typeof h.last[i]==='string'&&h.last[i].length<=140&&!!h.batches[i]===!!h.last[i]&&
    (!h.batches[i]||v.expansion.lots.some(l=>l.signal===signal&&l.phase===4)))
}
