import type {Village} from './village'
import {lotKind,type ValleyKind} from './facilities'

export const items=['grain','fish','fruit','water'] as const
export type Item=typeof items[number]
type Pantry=Record<Item,number>
export const stores=(initial=0):Pantry=>({grain:initial,fish:0,fruit:0,water:initial})

export const shippingTrades=['packing','canteen','toolshop'] as const
export function isShipment(signal:string){return shippingTrades.some(kind=>kind===signal)}
export const annexCount=(v:Village,kind:ValleyKind)=>v.expansion.lots.reduce((sum,l)=>sum+Number(l.phase===4&&!isShipment(l.signal)&&lotKind(l)===kind),0)
export const valleyCount=(v:Village,kind:ValleyKind)=>v.valley.lots.reduce((sum,l)=>sum+Number(l.stage===4&&l.kind===kind),0)+annexCount(v,kind)
const capacity=(n:number)=>n===0?36:60+12*(n-1)
function pantrySpace(v:Village){
  const barn=v.civic?.free?.active&&v.owns('granary')?1:0
  const west=v.civic?.free?.active&&v.connected?8:0
  return capacity(valleyCount(v,'granary')+barn)+west
}
export function supplies(v:Village){
  const {grain,fruit,fish,water}=v.life.stock
  let waterCap=capacity(valleyCount(v,'cistern'))+4*(v.districts?.[1]?.hamlet??0)
  let foodCap=pantrySpace(v)
  // New storage opens next shift. Once fitted, these two specialties
  // cannot be converted into a different line and lose occupied capacity.
  if(v.civic?.industry)for(const w of Object.values(v.civic.industry.done)){
    const space=12*(w.level-Number(w.day===v.life.day))
    if(w.key==='cellar')foodCap+=space
    if(w.key==='spring')waterCap+=space
  }
  return {food:grain+fruit+fish,water,foodCap,waterCap}
}
export const foodBacklog=(v:Village)=>[v.districts[0],v.districts[2]].some(d=>d.phase==='waiting'||d.pile>0)
export const quantity=(n:number)=>Number.isSafeInteger(n)&&n>=0
// Count a benefit once per sector and day. A dozen tiny deposits should
// not outweigh all the other industries in the village report.
export function benefit(v:Village,sector:number){
  const h=v.civic.industry
  if(h.served[sector]!==v.life.day){h.served[sector]=v.life.day;h.uses[sector]++}
}
export function deposit(v:Village,item:Item,n:number){
  if(!quantity(n))return 0
  const {food,water,foodCap,waterCap}=supplies(v)
  const accepted=Math.min(n,Math.max(0,item==='water'?waterCap-water:foodCap-food))
  // Credit an upgraded cellar only when goods occupy the added shelves.
  if(item!=='water'&&accepted&&v.civic?.industry&&food+accepted>pantrySpace(v))
    benefit(v,0)
  v.life.stock[item]+=accepted
  v.life.incoming[item]+=accepted
  return accepted
}
export function withdraw(v:Village,item:Item,n:number){
  if(!quantity(n))return 0
  const used=Math.min(n,v.life.stock[item])
  v.life.stock[item]-=used
  v.life.outgoing[item]+=used
  return used
}
