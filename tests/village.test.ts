import {it,expect} from 'vitest'
import {Village,position,rowStops,stall,groves,pools,tick} from '../src/village'
import {route,node,xy,plan} from '../src/navigation'
import {bridge,ground} from '../src/world'

it('uses the only crossing and rejects blocked destinations and a closed bridge',()=>{
  const west=node(88,144), east=node(264,144), middle=node(bridge.x,bridge.y)
  expect(route(west,east)).toContain(middle)
  expect(route(west,east,new Set([middle]))).toBeNull()
  expect(route(west,node(304,112))).toBeNull()
  expect(route(west,node(392,216))).toBeNull()
  expect(route(west,node(184,168))).not.toBeNull()
})

it('finds a legal work side even on the narrowest rows',()=>{
  for(let i=0;i<12;i++)expect(rowStops(i).some(to=>route(node(360,152),to)!==null)).toBe(true)
  for(const [x,y] of [...groves,...pools])expect(route(node(360,152),node(x,y))).not.toBeNull()
})

it('does not schedule a head-on pass on the single lane bridge',()=>{
  const a={pos:node(144,168),path:route(node(144,168),node(224,168))!}
  const b={pos:node(240,168),path:[]}
  expect(plan(b,node(128,168),[a,b])).toBeNull()
})

it('does not grow a locked field even when a seed was marked wet',()=>{
  const v=new Village(1)
  v.rows[1].stage=1;v.rows[1].wet=true
  v.advance(25)
  expect(v.rows[1].stage).toBe(1)
  expect(v.rows[1].age).toBe(0)
  expect(v.harvested).toBe(0)
})

it('only grows watered seeds on cultivated land',()=>{
  const v=new Village(2)
  // Advance only the soil clock so villagers cannot water the control row.
  v.rows[0].stage=1
  v.rows[1].stage=1;v.rows[1].wet=true
  for(let k=0;k<25/tick;k++)v.advanceCrops()
  expect(v.rows[0].stage).toBe(1)
  expect(v.rows[1].stage).toBe(5)
  expect(v.delivered).toBe(0)
  expect(v.market).toBe('idle')
})

it('runs an hour without overlapping footsteps, double claims or lost goods',()=>{
  const v=new Village(7),history=new Set<string>()
  let min=Infinity,wait=0
  for(let i=0;i<3600/tick;i++){
    const locks=new Set<string>()
    for(const w of v.team){
      if(!w.job)continue
      if(locks.has(w.job.key))throw Error('duplicate work order')
      locks.add(w.job.key)
      history.add(w.job.kind)
      if(!w.path.length&&w.pos!==w.job.target)throw Error('not at work site')
    }
    for(const mix of [0,.25,.5,.75]){
      const feet=v.team.map(w=>position(w,mix))
      for(const [j,[x,y]] of feet.entries()){
        if(!['deck','path','grass'].includes(ground(x,y)))throw Error('invalid ground at '+x+','+y)
        for(let k=0;k<j;k++)min=Math.min(min,Math.hypot(x-feet[k][0],y-feet[k][1]))
      }
    }
    v.step()
    wait=Math.max(wait,...v.team.map(w=>w.stalled))
    const carrying=v.team.filter(w=>['小麦','甘蓝','胡萝卜','南瓜','面粉'].includes(w.cargo)).length
    if(1+v.harvested!==v.localUse+v.delivered+v.stock.length+carrying)throw Error('inventory mismatch')
  }
  expect(min).toBeGreaterThan(10)
  expect(wait*tick).toBeLessThan(60)
  expect(v.team.every(w=>w.finished>100)).toBe(true)
  expect(v.market).toBe('idle')
  expect([...history]).toEqual(expect.arrayContaining(['sow','water','fill','harvest','store','load','deliver','prune','stack','fish','land']))
},15000)

it.each([0,12,95,385,600])('reserves a clear site, then changes fish delivery after a request at step %i',start=>{
  const v=new Village(7)
  for(let i=0;i<start;i++)v.step()
  expect(v.requestBuild()).toBe(true)
  expect(v.requestBuild()).toBe(false)
  for(let n=0;n<600&&v.work!=='idle';n++)v.step()
  if(v.site?.plot!=='market')expect(v.revise('market','stall')).toBe(true)
  const seen=new Set()
  for(let i=0;i<1080;i++){
    if(v.work==='idle'&&!v.has('market'))v.requestBuild()
    v.step()
    seen.add(v.market)
    if(v.market!=='requested')for(const w of v.team){
      if([w.pos,...w.path].some(n=>stall.blocks.has(n)))throw Error('site crossed by '+w.name+' at '+xy(w.pos))
    }
    if(v.market!=='open'&&v.marketFish)throw Error('premature market delivery')
  }
  expect([...seen]).toEqual(expect.arrayContaining(['reserved','open']))
  expect(v.marketFish).toBeGreaterThan(0)
  expect(v.delivered).toBeGreaterThan(0)
})
