import {stage,extensionStart,postStart,type Region,type XY,type Hamlet} from './frontier'
import {front,extensionPaths} from './land-planner'
import type {Village} from './village'

export type Street={points:XY[],width:number,material:'earth'|'step'}
export type Court=XY & {w:number,h:number,stone:boolean}
export type StreetPlan=ReturnType<typeof streets>

// The atlas, no-art map and parcel growth use the same thresholds, front
// doors, crossing and gates. In particular, never route through a back wall.
export function streets(g:Region,v:Village,lots:Hamlet[]){
  const {hub,side,column,lane}=g
  const y=lane(0,hub.x),spine=hub.x-side*54
  const roads:Street[]=[],courts:Court[]=[]
  const draw=(width:number,points:XY[],material:Street['material']='earth')=>{
    if(points.length>1)roads.push({width,points,material})
  }
  const xs=[hub.x]
  const core=lots.filter(l=>l.id>=0&&l.id<postStart&&l.phase>=2)
  for(const first of [-2,0,2]){
    const x=column(first)+side*54
    const ys=[y]
    for(const row of [-1,0,1,2]){
      const houses=core.filter(h=>{
        const plot=g.lots[h.id]
        return plot.row===row&&plot.col>=first&&plot.col<first+2
      })
      if(!houses.length)continue
      const b=lane(row,x)
      const court=first===2||first===-2&&row===1
      if(row!==0||court){
        const ends=[x,...houses.map(h=>h.x)]
        const a=court&&row===0?b-21:b
        ys.push(a)
        if(court&&houses.length>=2)courts.push({x,y:a,w:55,h:26,stone:false})
        draw(court?7:10,[{x:Math.min(...ends),y:a},{x:Math.max(...ends),y:a}],court?'step':'earth')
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
    if(stage(v,i)<2)continue
    xs.push(p.x)
    if(p.x===spine)draw(13,[p,{x:spine,y}])
  }
  const left=Math.min(...xs),right=Math.max(...xs)
  if(left!==right){
    draw(18,[{x:left,y},{x:right,y}])
    draw(13,[{x:hub.x,y:hub.y+16},{x:hub.x,y}])
  }
  const crossing=(side>0?right-hub.x:hub.x-left)>175
  const quay=crossing?{x:g.river[y].x,y}:undefined
  if(v.frontier.best>=3){
    const market=core.some(h=>h.kind==='stall')
    const a=market?134:49
    courts.push({x:hub.x+side*(a-51)/2,y:y-18,w:a+51,h:market?84:66,stone:true})
    if(market)draw(17,[{x:hub.x+side*a,y},{x:hub.x+side*154,y}])
  }
  const added=lots.filter(h=>h.id>=extensionStart&&h.phase>=2)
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
