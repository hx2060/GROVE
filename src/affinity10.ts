import {geography} from './land11'
import {dist,settlements,isPost} from './frontier'
import {plots,type Design,type Plot} from './growth'
import type {ValleyKind} from './facilities'
import type {Village} from './village'

// Field numbers are the same stable IDs as the street graph (well,
// terrace, windmill; all other field IDs are vegetable gardens).
export function cropYield(field:number,winter:boolean){
  const normal=field===2?3:field===5?2:4
  return normal-Number(winter)
}

// Bees fly a radius. Loaded villagers and cart drivers use roads instead.
// Planning and yield both evaluate this same falloff on the seeded map.
export function pollen(v:Village,fruit:Plot,hive:Plot){
  const points=geography(v).lots
  const travel=dist(points[plots.indexOf(fruit)],points[plots.indexOf(hive)])
  return Math.max(0,Math.min(.45,(340-travel)/530))
}
export function pollinationBonus(v:Village){
  if(v.civic?.free?.active){
    const local=settlements(v).filter(p=>p.phase===4&&!isPost(p.id))
    const a=local.find(p=>p.kind==='orchard'),b=local.find(p=>p.kind==='apiary')
    return a&&b?Math.max(0,Math.min(.45,(340-dist(a,b))/530)):0
  }
  const fruit=v.built.find(p=>p.design==='orchard'),hive=v.built.find(p=>p.design==='apiary')
  return fruit&&hive?pollen(v,fruit.plot,hive.plot):0
}

// This only looks at operating mills. A new site counts if its door lies
// closer to the bakery than the current source, along usable lanes.
export function flourTrip(v:Village,measure:(a:number,b:number)=>number){
  const lots=settlements(v).filter(l=>l.phase===4)
  const oven=lots.find(l=>l.kind==='bakery')
  if(!oven)return
  const distance=Math.min(...lots.filter(l=>l.kind==='mill').map(l=>measure(oven.id,l.id)))
  if(distance>440&&Number.isFinite(distance))return {to:oven.id,distance}
}

type Use=ValleyKind|Design
// Each relationship is declared once. A mill near a granary is as valuable
// as a granary near a mill, including across the old-town/valley boundary.
const partners:[Use,Use,number][]=[
  ['orchard','apiary',31],['clinic','lodge',26],['clinic','cistern',14],['lodge','market',13],
  ['cistern','garden',26],['cistern','carrot',24],['cistern','wheat',23],
  ['granary','mill',24],['granary','garden',17],['granary','wheat',20],
  ['granary','carrot',17],['granary','market',22],['mill','wheat',25],
  ['mill','bakery',28],['market','wharf',17],['market','stall',24],
  ['market','bridge',14],['market','pen',12],['market','bakery',17],
  ['guard','bridge',22],['guard','market',20],['guard','granary',17],
  ['orchard','bakery',14],['apiary','bakery',15],['pen','carrot',22],
  ['wharf','stall',25],['forge','bridge',14],['forge','mill',17]
]
export function neighbors(v:Village){
  const built=settlements(v).filter(l=>l.id>=0&&!isPost(l.id)&&l.phase===4)
  return (kind:Use,length:(id:number)=>number)=>{
    let other='',bonus=0,steps=0
    for(const [a,b,weight] of partners){
      const neighbor=a===kind?b:b===kind?a:undefined
      if(!neighbor)continue
      for(const l of built)if(l.kind===neighbor){
        // Local pairs matter most. Cap the benefit at the best operating
        // partner so a cluster of warehouses cannot inflate every proposal.
        const d=length(l.id),value=weight*Math.min(1,(520-d)/360)
        if(value>bonus){bonus=value;other=l.name;steps=Math.ceil(d/8)}
      }
    }
    const score=Math.round(bonus)
    return {score,note:score?'，沿街到'+other+'约 '+steps+' 步':''}
  }
}
