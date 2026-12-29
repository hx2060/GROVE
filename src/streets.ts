import {stage,extensionStart,postStart,onHomeBank,landing,type Region,type XY,type Hamlet} from './frontier'
import {front,extensionPaths} from './parcel-links'
import type {Village} from './village'
import {geography} from './land11'

export type Street={points:XY[],width:number,material:'earth'|'step'}
export type Court=XY & {w:number,h:number,stone:boolean}
export type StreetPlan=ReturnType<typeof streets>

// The atlas, no-art map and parcel growth use the same thresholds, front
// doors, crossing and gates. In particular, never route through a back wall.
export function streets(g:Region,v:Village,lots:Hamlet[]){
  if(v.civic?.land?.enabled&&!g.terrain)g=geography(v)
  const {hub,side,column,lane}=g
  const y=lane(0,hub.x),spine=hub.x-side*54
  const roads:Street[]=[],courts:Court[]=[]
  const draw=(width:number,points:XY[],material:Street['material']='earth')=>{
    if(points.length>1)roads.push({width,points,material})
  }
  const xs=[hub.x]
  const active=v.civic?.active
  const free=v.civic?.free?.active
  const core=lots.filter(l=>l.id>=0&&l.id<postStart&&l.phase>=(active?1:2))
  // In the new simulation, building the west store starts from this bank.
  // Never extend the lane across open water in anticipation of an upgrade.
  if(active&&!v.connected&&core.some(h=>h.id===3))xs.push(landing(g).x)
  for(const first of [-2,0,2]){
    if(first===2&&active&&!v.connected)continue
    const x=column(first)+side*54
    const ys=[y]
    const rows=[...new Set(core.map(h=>g.lots[h.id].row))].sort((a,b)=>a-b)
    for(const row of rows){
      const houses=core.filter(h=>{
        const plot=g.lots[h.id]
        return plot.row===row&&(plot.col>=first||first===-2)&&(plot.col<first+2||first===2)
      })
      if(!houses.length)continue
      const b=lane(row,x)
      const live=v.civic?.land?.enabled
      const doorstep=houses.some(h=>['lodge','clinic','guard','apiary','orchard'].includes(h.kind))
      const warehouse=houses.some(h=>['market','granary','mill','bakery','forge'].includes(h.kind))
      const court=live?row===0?first===2&&!free:doorstep&&!warehouse&&houses.length<=2:
        first===2||first===-2&&row===1||Math.abs(row)>=2&&first!==0
      if(row!==0||court){
        const ends=[x,...houses.map(h=>h.x)]
        const a=court&&row===0?b-21:b
        ys.push(a)
        if(court&&houses.length>=2)courts.push({x,y:a,w:55,h:26,stone:false})
        if(live&&warehouse&&houses.length>=2)courts.push({x,y:a,w:46,h:21,stone:true})
        draw(court?7:live&&warehouse?13:10,[{x:Math.min(...ends),y:a},{x:Math.max(...ends),y:a}],court?'step':'earth')
      }
      for(const h of houses){
        const p=g.lots[h.id]
        const a=front(g,p)
        if(row===0&&!court)xs.push(a.x)
        if(court&&!row)a.y-=21
        draw(court?7:9,[a,{x:a.x,y:h.y+17}],court?'step':'earth')
      }
    }
    if(ys.length>1){
      xs.push(x)
      draw(11,[{x,y:Math.min(...ys)},{x,y:Math.max(...ys)}])
    }
  }
  for(const [i,p] of g.gates.entries()){
    if(stage(v,i)<(active?1:2)||active&&!v.connected&&!onHomeBank(g,p))continue
    xs.push(p.x)
    if(p.x===spine)draw(13,[p,{x:spine,y}])
  }
  const left=Math.min(...xs),right=Math.max(...xs)
  if(left!==right){
    draw(18,[{x:left,y},{x:right,y}])
  }
  // A lone side street can run directly to the camp before a main road exists.
  if(left!==right||free&&lots.some(p=>p.id>=extensionStart))draw(13,[{x:hub.x,y:hub.y+16},{x:hub.x,y}])
  const crossing=(!active||v.connected)&&(side>0?right-hub.x:hub.x-left)>175
  const quay=crossing?{x:g.river[y].x,y}:undefined
  if(v.frontier.best>=3){
    const market=core.some(h=>h.kind==='stall'&&g.lots[h.id].row===0)
    const a=market?134:49
    courts.push({x:hub.x+side*(a-51)/2,y:y-18,w:a+51,h:market?84:66,stone:true})
    if(market&&crossing)draw(17,[{x:hub.x+side*a,y},{x:hub.x+side*154,y}])
  }
  const added=lots.filter(h=>h.id>=extensionStart&&h.phase>=(active?1:2)).sort((a,b)=>a.id-b.id)
  const links=extensionPaths(g,v.expansion.lots.slice(0,added.length))
  for(const h of added){
    const link=links[h.id-extensionStart]
    if(!link?.length)continue
    draw(10,link)
    draw(8,[link[0],{x:h.x,y:h.y+17}],'step')
    if(link.length===4)courts.push({...link[1],w:27,h:24,stone:false})
  }
  return {roads,courts,left,right,quay}
}
