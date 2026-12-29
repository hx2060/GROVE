import {expect,it} from 'vitest'
import {isPost,region,settlements,type XY} from '../src/frontier'
import {streets} from '../src/streets'
import {extensionPaths,nextParcel,validParcel} from '../src/land-planner'
import {grantValley} from '../src/valley'
import {Village} from '../src/village'

function town(seed:number){
  const v=new Village(11,seed)
  for(let k=0;k<48;k++)grantValley(v)
  v.frontier.order=[0,1,2,3].flatMap(i=>[i,i,i,i])
  return v
}

// Rasterise centre lines only. Overlapping art cannot mask disconnected roads.
function checkNetwork(v:Village){
  const g=region(v.seed),lots=settlements(v).filter(l=>!isPost(l.id))
  const plan=streets(g,v,lots),y=g.lane(0,g.hub.x)
  expect(plan.quay).toEqual({x:g.river[y].x,y})
  const key=(x:number,y:number)=>x+y*g.width
  const occupied=new Set<number>()
  function dot(p:XY){
    if(g.shore(p.x,p.y)>=0&&p.y!==y)throw Error('Unbridged water')
    occupied.add(key(p.x,p.y))
  }
  for(const road of plan.roads)for(let k=1;k<road.points.length;k++){
    const p=road.points[k-1],q=road.points[k]
    expect(p.x===q.x||p.y===q.y).toBe(true)
    const dx=q.x-p.x,dy=q.y-p.y
    for(let n=0;n<=Math.abs(dx)+Math.abs(dy);n++)dot({x:p.x+n*Math.sign(dx),y:p.y+n*Math.sign(dy)})
  }
  const queue=[key(g.hub.x,y)]
  const seen=new Set(queue)
  for(const q of queue)for(const d of [1,-1,g.width,-g.width]){
    if(!seen.has(q+d)&&occupied.has(q+d)){queue.push(q+d);seen.add(q+d)}
  }
  expect(seen.size).toBe(occupied.size)
  for(const p of g.gates)expect(seen.has(key(p.x,p.y))).toBe(true)
  for(const l of lots)if(l.id>=0&&l.phase>=2)expect(seen.has(key(l.x,l.y+17))).toBe(true)
}
it('joins doors, yards and freight gates to one straight bridge on either bank',()=>{
  for(const seed of [1,4,61,78,122,1095])checkNetwork(town(seed))
})
it('can grow past two more sets of 23 without moving or rerouting older plots',()=>{
  for(const seed of [1,9,61,78]){
    const v=town(seed),g=region(seed),extra=v.expansion.lots
    const original=g.lots.map(p=>({...p}))
    let first:XY[][]=[]
    for(let k=0;k<50;k++){
      const p=nextParcel(v,'granary')!
      expect(p).toBeDefined()
      expect(g.biome(p.x,p.y)).toBe(0)
      expect([...original,...extra].some(q=>Math.abs(q.col-p.col)+Math.abs(q.row-p.row)===1)).toBe(true)
      extra.push({...p,kind:'granary',hits:3,signal:'granary',reason:'测试',start:60+k*6,turn:63+k*6,phase:4})
      expect(validParcel(v,k)).toBe(true)
      if(k===9)first=extensionPaths(g,extra)
    }
    expect(g.lots).toEqual(original)
    expect(extensionPaths(g,extra).slice(0,10)).toEqual(first)
    checkNetwork(v)
  }
})
