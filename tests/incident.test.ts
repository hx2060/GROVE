import {it,expect} from 'vitest'
import {forecast,delay,raid,west,maxLoss,places,type Severity} from '../src/incident'
import {Village,position,stall} from '../src/village'
import {node,xy,route} from '../src/navigation'
import {well} from '../src/sites'
import {bridge,houses} from '../src/world'

const tiers:Severity[]=[1,2,3,4]
const reload=(v:Village)=>Village.restore(JSON.parse(JSON.stringify(v.snapshot())))
const advance=(v:Village,count:number)=>{for(let i=0;i<count;i++)v.step()}

it('keeps the camp, water supply and only crossing safe and every response point reachable',()=>{
  for(const {point,access} of places){
    expect(point).not.toEqual(well)
    expect(point).not.toEqual([bridge.x,bridge.y])
    expect(point).not.toEqual([houses[1].x,houses[1].y])
    const target=node(...access)
    expect(xy(target)).toEqual(access)
    expect(route(node(360,152),target,stall.blocks)).not.toBeNull()
  }
})
it('blocks early, duplicate and mid-construction alarms',()=>{
  const v=new Village(3)
  expect(v.requestRaid(1)).toBe(false)
  expect(v.requestAid()).toBe(false)
  expect(v.delayRisk()).toBe(false)
  const w=new Village(4)
  w.requestBuild()
  expect(w.requestRaid(2)).toBe(false)
  const y=new Village(5)
  expect(y.requestRaid(3)).toBe(true)
  expect(y.requestRaid(4)).toBe(false)
  expect(y.requestBuild()).toBe(false)
  expect(y.requestAid()).toBe(true)
  expect(y.requestAid()).toBe(false)
  expect(y.delayRisk()).toBe(false)
})
it('previews exactly the next plot, holds at the stream, caps damage, and burns out at four turns',()=>{
  const hit=new Set<number>()
  for(let level=4;level<=8;level++)for(const tier of tiers)for(let front=0;front<6;front++){
    const e=raid(level,tier,0,front)
    expect(e.wasHit).toHaveLength([1,2,2,3][tier-1])
    expect(e.wasHit.every(west)).toBe(true)
    const first=e.damage[0]
    for(let k=1;k<=10;k++){
      const next=forecast(e),size=e.damage.length
      if(!delay(e))break
      expect(e.damage.length-size).toBe(Number(next>=0))
      if(next>=0)expect(e.wasHit.at(-1)).toBe(next)
      expect(e.damage.length).toBeLessThanOrEqual(maxLoss(level))
      if(k<=2)expect(e.wasHit.every(west)).toBe(true)
      expect(first.heat>0).toBe(k<4)
    }
    expect(e.wasHit.every(i=>places[i].level<=level)).toBe(true)
    e.wasHit.forEach(i=>hit.add(i))
    expect(e.damage.every(d=>!d.heat)).toBe(true)
    expect(new Set(e.wasHit).size).toBe(e.wasHit.length)
    expect(delay(e)).toBe(false)
  }
  expect(hit.size).toBe(places.length)
})
it('holds fire, crops and all deliveries during waiting, resumes a checkpoint mid-rescue',()=>{
  const v=new Village(8)
  advance(v,72)
  expect(v.team.some(w=>w.cargo)).toBe(true)
  const before=JSON.stringify([v.stock,v.rows,v.delivered,v.wood,v.marketFish,v.team.map(w=>w.cargo)])
  v.requestRaid(3)
  const initial=JSON.stringify(v.incident!.damage)
  advance(v,800)
  expect(JSON.stringify(v.incident!.damage)).toBe(initial)
  expect(v.incident!.retreat).not.toBeNull()
  expect(v.incident!.buckets.length).toBeGreaterThan(1)
  expect(JSON.stringify([v.stock,v.rows,v.delivered,v.wood,v.marketFish,v.team.map(w=>w.cargo)])).toBe(before)
  for(let k=0;k<4;k++)v.delayRisk()
  const waiting=reload(v)
  waiting.requestAid()
  advance(waiting,21)
  const resumed=reload(waiting)
  const seen=new Set<string>()
  for(let k=0;k<400;k++){
    for(const w of resumed.team)if(w.job&&!w.path.length)seen.add(w.job.kind)
    waiting.step();resumed.step()
  }
  expect(seen.has('repair')).toBe(true)
  expect(resumed.incident).toBeNull()
  expect(resumed.lastRescue?.repaired).toBe(2)
  expect(resumed.snapshot()).toEqual(waiting.snapshot())
})
it('rejects a damaged checkpoint with no matching incident plot',()=>{
  const sim=new Village(4)
  sim.requestRaid(1)
  const data=sim.snapshot()
  data.world.incident!.damage[0].id=120
  expect(()=>Village.restore(data)).toThrow()
})
it('clears the west pen and bridge when the shepherd is returning from the east bank',()=>{
  const v=new Village(7)
  v.alarms=2
  advance(v,78)
  v.requestRaid(1)
  for(let i=0;i<3;i++)v.delayRisk()
  advance(v,78)
  const prior=v.team.map(w=>w.finished)
  v.requestAid()
  advance(v,600)
  expect(v.incident).toBeNull()
  expect(v.team.every((w,i)=>w.finished>prior[i])).toBe(true)
  expect(v.wool).toBeGreaterThan(0)
})

it('restores a burnt furrow as bare soil ready for new seeds',()=>{
  const v=new Village(8)
  v.alarms=1;v.requestRaid(2)
  while(v.delayRisk()){ /* exhaust all burning plots */ }
  expect(v.incident!.damage.some(d=>places[d.id].row===0)).toBe(true)
  v.requestAid()
  for(let i=0;i<300&&v.incident;i++)v.step()
  expect(v.incident).toBeNull()
  expect(v.rows[0].stage).toBe(0)
  expect(v.rows[0].wet).toBe(false)
  advance(v,180)
  expect(v.rows[0].stage).toBeGreaterThan(0)
})

it('finishes rescues, keeps the bridge clear and resumes work across levels and approach routes',()=>{
  // Level 6 / step 131 previously left four people facing a blocked bridge.
  const observed=new Set<string>()
  for(let level=4;level<=8;level++)for(const tier of tiers)for(let front=0;front<6;front++){
    const v=new Village(level)
    v.alarms=front
    const start=[131,0,42,92,270,307][front]
    advance(v,start)
    const finished=v.team.map(w=>w.finished)
    v.requestRaid(tier)
    for(let i=0;i<(front+3)%8;i++)v.delayRisk()
    advance(v,start%90)
    v.requestAid()
    const check=()=>{
      const busy=new Set<string>()
      for(const w of v.team){
        if(w.job){
          if(busy.has(w.job.key))throw Error('double assignment')
          busy.add(w.job.key)
          if(!w.path.length){
            if(w.pos!==w.job.target)throw Error('remote work')
            observed.add(w.job.kind)
          }
        }
      }
      for(const t of [0,.5]){
        const feet=v.team.map(w=>position(w,t))
        for(const [i,[x,y]] of feet.entries())for(let j=0;j<i;j++){
          if(Math.hypot(x-feet[j][0],y-feet[j][1])<10)throw Error('blocked crossing')
        }
      }
      const carrying=v.team.filter(w=>['小麦','甘蓝','胡萝卜','南瓜','面粉'].includes(w.cargo)).length
      if(1+v.harvested!==v.localUse+v.delivered+v.stock.length+carrying)throw Error('missing stock')
      v.step()
    }
    for(let i=0;i<340&&v.incident;i++)check()
    expect(v.incident).toBeNull()
    expect(v.level).toBe(level)
    expect(v.lastRescue).toBeTruthy()
    for(let i=0;i<550;i++)check()
    expect(v.team.every((w,i)=>w.finished>finished[i])).toBe(true)
  }
  expect([...observed]).toEqual(expect.arrayContaining(['defend','fetch','douse','repair','deliver','harvest']))
},20000)
