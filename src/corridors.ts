import type {Region} from './frontier'
import {type XY,dist} from './geometry10'

type Point=XY & {angle:number}
type Span={left:number,right:number}
type Band={water:Span,blocked:Span[]}
const intersects=(s:Span,l:number,r:number)=>s.left<=r&&s.right>=l

// Shared by static map drawing, goods simulation and camera tracking.
// The river has exactly one channel per row. Every other body of water
// blocks travel, including its banks. Compute the obstacles once per row.
function obstacles(g:Region,pad:number){
  const xs=g.lots.map(l=>l.x),ys=g.lots.map(l=>l.y)
  const town={left:Math.min(...xs)-70,right:Math.max(...xs)+70}
  const top=Math.min(...ys)-70,bottom=Math.max(...ys)+70
  return (a:number,b:number):Band=>{
    const y1=Math.max(0,Math.min(a,b)-pad),y2=Math.min(g.height-1,Math.max(a,b)+pad)
    const blocked:Span[]=[]
    if(top<=y2&&bottom>=y1)blocked.push(town)
    for(const lake of g.lakes){
      const dy=Math.max(0,y1-lake.y,lake.y-y2)
      if(dy>lake.ry)continue
      // The shoreline generator displaces centres by <=12 and radii by <=5.
      const dx=lake.rx*Math.sqrt(1-(dy/lake.ry)**2)+18+pad
      blocked.push({left:lake.x-dx,right:lake.x+dx})
    }
    let left=Infinity,right=-Infinity
    for(let y=y1;y<=y2;y++){
      const r=g.river[y]
      left=Math.min(left,r.x-r.half-pad);right=Math.max(right,r.x+r.half+pad)
    }
    return {water:{left,right},blocked}
  }
}
function lines(a:number,b:number,limit:number,spacing:number,margin:number){
  const lo=Math.min(a,b),hi=Math.max(a,b)
  const n=Math.round((hi-lo)/spacing)||Number(hi!==lo)
  const values=[lo]
  for(let j=1;j<n;j++)values.push(Math.round(lo+(hi-lo)*j/n))
  if(n)values.push(hi)
  for(let offset=spacing;offset<=margin;offset+=spacing){
    if(lo-offset>=28)values.unshift(lo-offset)
    if(hi+offset<=limit-28)values.push(hi+offset)
  }
  return values
}

// Align the last approach with the gate. A* uses octant-free, long straight
// runs and a cost for turning. A bridge is one horizontal edge between banks,
// never a chain of cheap moves in the water or a diagonal across a lake.
function route(g:Region,origin:XY,gate:XY,spacing:number,pad:number,margin:number){
  const band=obstacles(g,pad)
  const vertical=Math.abs(gate.y-g.hub.y)>Math.abs(gate.x-g.hub.x)
  const dx=vertical?0:Math.sign(gate.x-g.hub.x),dy=vertical?Math.sign(gate.y-g.hub.y):0
  let lead=gate
  for(let d=156;d>=24;d-=12){
    const x=gate.x+dx*d,y=gate.y+dy*d
    const {water,blocked}=band(y,gate.y)
    const touches=(s:Span)=>intersects(s,Math.min(x,gate.x),Math.max(x,gate.x))
    if(!touches(water)&&!blocked.some(touches)){lead={x,y};break}
  }
  const xs=lines(origin.x,lead.x,g.width,spacing,margin)
  const ys=lines(origin.y,lead.y,g.height,spacing,margin)
  const cols=xs.length,count=cols*ys.length
  const rows=ys.map(y=>band(y,y)),gaps=ys.slice(1).map((y,j)=>band(ys[j],y))
  const start=(ys.indexOf(lead.y)*cols+xs.indexOf(lead.x))*2+Number(vertical)
  const scores=new Float64Array(count*2).fill(Infinity)
  const parent=new Int32Array(count*2).fill(-1)
  // Two costs for each node, one per incoming axis. The heuristic is the
  // remaining minimum rectilinear travel plus any unavoidable first turn.
  const queue:{id:number,f:number,cost:number}[]=[{id:start,f:0,cost:0}]
  scores[start]=0
  while(queue.length){
    let best=queue.length-1
    for(let k=best-1;k>=0;k--)if(queue[k].f<queue[best].f)best=k
    const {id,cost}=queue[best]
    queue[best]=queue[queue.length-1];queue.pop()
    if(cost>scores[id])continue
    const cell=id>>1,u=cell%cols,v=Math.floor(cell/cols)
    const x=xs[u],y=ys[v],row=rows[v]
    if(x===origin.x&&y===origin.y){
      const nodes:XY[]=[]
      for(let k=id;k>=0;k=parent[k]){
        const p=k>>1
        nodes.push({x:xs[p%cols],y:ys[Math.floor(p/cols)]})
      }
      if(lead!==gate)nodes.push(gate)
      return nodes.filter((b,j)=>{
        const a=nodes[j-1],c=nodes[j+1]
        return !a||!c||!(a.x===c.x&&b.x===a.x||a.y===c.y&&b.y===a.y)
      })
    }
    for(const sign of [-1,1])for(const axis of [0,1]){
      if(id===start&&sign*(axis?dy:dx)<0)continue
      let col=u,rowId=v,extra=0
      if(axis){
        rowId+=sign
        if(rowId<0||rowId>=ys.length)continue
        const cut=gaps[Math.min(v,rowId)]
        if(intersects(cut.water,x,x)||cut.blocked.some(s=>intersects(s,x,x)))continue
        // Do not drive north through the mine or warehouse behind its door.
        if(x===origin.x&&ys[rowId]===origin.y&&y<origin.y)extra+=350
      }else{
        col+=sign
        while(col>=0&&col<cols&&intersects(row.water,xs[col],xs[col]))col+=sign
        if(col<0||col>=cols)continue
        const l=Math.min(xs[col],x),r=Math.max(xs[col],x)
        if(row.blocked.some(s=>intersects(s,l,r)))continue
        if(intersects(row.water,l,r)){
          const crossing=g.river[y]
          extra=130+crossing.half*4+(row.water.right-row.water.left)*1.4
        }
      }
      const next=(rowId*cols+col)*2+axis
      const turn=axis===(id&1)?0:66
      const value=cost+Math.abs(x-xs[col])+Math.abs(y-ys[rowId])+extra+turn
      if(value>=scores[next])continue
      const hx=Math.abs(xs[col]-origin.x),hy=Math.abs(ys[rowId]-origin.y)
      scores[next]=value;parent[next]=id
      queue.push({id:next,f:value+hx+hy+((axis?hx:hy)?66:0),cost:value})
    }
  }
  return undefined
}

// Fillet only the corners. Sampling by arc length prevents the car from
// speeding up or stalling through a curve. Straight bridge decks stay level.
function sample(g:Region,nodes:XY[],rail:boolean){
  let length=0,from=nodes[0]
  const points:Point[]=[]
  function straight(to:XY){
    const d=dist(from,to)
    if(!d)return
    const dx=(to.x-from.x)/d,dy=(to.y-from.y)/d,angle=Math.atan2(dy,dx)
    const n=Math.ceil(d)
    for(let i=0;i<n;i++)points.push({x:from.x+dx*d*i/n,y:from.y+dy*d*i/n,angle})
    length+=d;from=to
  }
  for(let i=1;i<nodes.length-1;i++){
    const a=nodes[i-1],b=nodes[i],c=nodes[i+1]
    const u=Math.sign(b.x-a.x),v=Math.sign(b.y-a.y),dx=Math.sign(c.x-b.x),dy=Math.sign(c.y-b.y)
    const river=g.river[b.y]
    const radius=Math.min(rail?52:34,Math.floor(dist(a,b)*.46),Math.floor(dist(b,c)*.46),
      Math.max(0,Math.abs(b.x-river.x)-river.half-10))
    straight({x:b.x-radius*u,y:b.y-radius*v})
    const angle=Math.atan2(v,u),sign=u*dy-v*dx
    const n=Math.ceil(radius*Math.PI/2)
    for(let j=0;j<n;j++){
      const t=j*Math.PI/(2*n),x=radius*Math.sin(t),y=radius*(1-Math.cos(t))
      points.push({x:from.x+x*u+y*dx,y:from.y+x*v+y*dy,angle:angle+sign*t})
    }
    length+=radius*Math.PI/2
    from={x:b.x+radius*dx,y:b.y+radius*dy}
  }
  straight(nodes[nodes.length-1])
  points.push({...from,angle:points[points.length-1].angle})
  return {points,length}
}
function stopAt(g:Region,points:Point[],i:number,fine=false):{stop:XY|undefined,entrance:Point}{
  let stop:XY|undefined,entrance=points[0],best=Infinity
  const offsets=fine?Array.from({length:30},(_,n)=>114+n*8):[120,158,202,248]
  for(let j=fine?0:Math.round(points.length*.05);j<points.length*.88;j+=fine?3:12){
    const p=points[j]
    const horizontal=Math.abs(Math.sin(p.angle))<.001
    if(!horizontal&&Math.abs(Math.cos(p.angle))>=.001)continue
    for(const sign of [-1,1])for(const offset of offsets){
      const x=Math.round(p.x+(horizontal?0:sign*offset))
      const y=Math.round(p.y+(horizontal?sign*offset:0))-14
      if(dist({x,y},g.stations[i])<164||dist({x,y},g.hub)<520||x<100||x>=g.width-100||y<100||y>=g.height-100)continue
      const score=Math.abs(j/points.length-.4)*214+offset+(g.biome(x,y)===i?0:360)
      if(score>=best)continue
      let dry=true
      for(let h=-52;h<=52&&dry;h+=4)if(g.shore(x,y+h)>=-80)dry=false
      for(let k=0;k<=offset&&dry;k+=4){
        if(g.shore(p.x+(horizontal?0:sign*k),p.y+(horizontal?sign*k:0))>=-12)dry=false
      }
      for(let k=0;k<points.length&&dry;k+=12){
        if(Math.abs(x-points[k].x)<94&&Math.abs(y-points[k].y)<85)dry=false
      }
      if(dry){best=score;stop={x,y};entrance=p}
    }
  }
  // An inlet can hide a usable strip near the start. Widen the search only
  // for lines where the coarse scan found no safe site in their own region.
  if(!fine&&(!stop||g.biome(stop.x,stop.y)!==i)){
    const other=stopAt(g,points,i,true)
    if(other.stop&&(!stop||g.biome(other.stop.x,other.stop.y)===i))return other
  }
  return {stop,entrance}
}
function plan(g:Region,i:number){
  const start=g.stations[i],end=g.gates[i],origin={x:start.x,y:start.y+24}
  const nodes=route(g,origin,end,48,15,384)??route(g,origin,end,32,8,768)??route(g,origin,end,24,0,1080)
  if(!nodes)throw Error('No safe freight route for map '+g.seed+', station '+i)
  const {points,length}=sample(g,nodes,i===3)
  const at=(k:number)=>points[Math.max(0,Math.min(points.length-1,Math.round((points.length-1)*k)))]
  return {points,length,at,start,end,...stopAt(g,points,i)}
}
export type Corridor=ReturnType<typeof plan>
const plans=new WeakMap<Region,Corridor[]>()
export function corridor(g:Region,i:number){
  // Freight geometry belongs to the terrain, independent of town proposals.
  g=g.terrain??g
  let routes=plans.get(g)
  if(!routes){routes=[];plans.set(g,routes)}
  return routes[i]??(routes[i]=plan(g,i))
}
