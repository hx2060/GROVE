import {type Region,type XY,dist} from './frontier'
import {SeededRng} from './rng'

// Lines run from the loading platform to a gate on the edge of town.
// Preserve the same stop and terrain alignment across camera and save changes.
export function corridor(g:Region,i:number){
  const start=g.stations[i],end=g.gates[i],rng=new SeededRng(g.seed+i*1479)
  const n=Math.ceil(dist(start,end))
  const dx=(end.x-start.x)/n,dy=(end.y-start.y)/n
  const amplitude=rng.int(28,77)*rng.pick([-1,1]),curl=rng.int(-37,37)
  const curve=(k:number)=>Math.sin(k*Math.PI)*amplitude+Math.sin(k*Math.PI*2)*curl
  const points=Array.from({length:n+1},(_,j)=>{
    const k=j/n,w=curve(k)
    const angle=Math.atan2(dy+dx*(curve(k+.001)-w)*1000/n,dx-dy*(curve(k+.001)-w)*1000/n)
    return {x:start.x+dx*j-dy*w,y:start.y+dy*j+dx*w+20*(1-k),angle}
  })
  const at=(fraction:number)=>points[Math.max(0,Math.min(n,Math.round(n*fraction)))]
  let stop:XY|undefined,entrance=at(.5),best=Infinity
  for(let j=24;j<=76;j+=2){
    const p=at(j/100)
    for(const sign of [-1,1])for(const offset of [76,110,148,192]){
      const x=Math.round(p.x-Math.sin(p.angle)*sign*offset),y=Math.round(p.y+Math.cos(p.angle)*sign*offset)
      if(dist({x,y},g.hub)<448||![-44,-24,0,24,44].every(d=>g.shore(x,y+d)<-77))continue
      const score=Math.abs(j-50)*3+offset+Math.abs(g.shore(x,y))*.035
      if(score<best){best=score;stop={x,y};entrance=p}
    }
  }
  return {points,at,start,end,stop,entrance}
}
export type Corridor=ReturnType<typeof corridor>
