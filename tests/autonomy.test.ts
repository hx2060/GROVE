import {it,expect} from 'vitest'
import {Village,tick} from '../src/village'
import {phases,eligible,firstTown,plots,type Plot,type Design} from '../src/growth'
import {Journal,beginEarned} from '../src/journal'
import {Rewards,samples} from '../src/calendar'
import {decode} from '../src/save'
import {node,plan,route,xy} from '../src/navigation'
import {adjust,disposition} from '../src/traits'
import {landmarkAt} from '../src/landmarks'
import {validShipping} from '../src/trade'

const clone=(v:Village)=>Village.restore(JSON.parse(JSON.stringify(v.snapshot())))
function finish(v:Village){
  for(let t=0;t<680&&v.work!=='idle';t++)v.step()
  expect(v.work).toBe('idle')
}
function build(v:Village,plot:Plot,design:Design){
  expect(v.requestBuild()).toBe(true)
  finish(v)
  if(v.site?.design!==design||v.site.plot!==plot)expect(v.revise(plot,design)).toBe(true)
  for(let n=1;n<phases.length;n++){
    expect(v.requestBuild()).toBe(true)
    finish(v)
  }
  expect(v.lastBuilt).toMatchObject({plot,design})
}
it('scores scarcity before taste, rejects inaccessible plots and never rerolls the selected plan',()=>{
  const v=new Village(2,1)
  v.stock=[]
  expect(v.suggestions()[0].plot).toBe('terrace')
  v.stock=Array(20).fill('小麦')
  expect(v.suggestions()[0]).toMatchObject({plot:'crossing',design:'bridge'})
  v.requestBuild()
  finish(v)
  const before=JSON.stringify(v.site)
  v.stock=[];v.climate=samples[1];v.advance(20)
  expect(JSON.stringify(clone(v).site)).toBe(before)
  expect(v.revise('lake','forge')).toBe(false)
  expect(v.revise('pier','wharf')).toBe(false)
  expect(v.revise('hill','mill')).toBe(true)
  expect(v.permitsUsed).toBe(11)
  v.requestBuild()
  expect(v.revise('terrace','garden')).toBe(false)
  finish(v)
  expect(v.revise('crossing','bridge')).toBe(false)
  expect(v.site?.stage).toBe(2)
})
it('allows early grain, late housing and a working mill without opening the west or the garden',()=>{
  const v=new Village()
  build(v,'brook','wheat')
  v.advance(80)
  expect(v.harvested).toBeGreaterThan(0)
  expect(v.has('camp')).toBe(false)
  expect(landmarkAt(v,304,112)?.name).toBe('林间营火')
  build(v,'hill','mill')
  v.advance(120)
  expect(v.flour).toBeGreaterThan(0)
  expect(v.rows.slice(4,8).every(r=>r.stage===0&&!r.waiting)).toBe(true)
  expect(landmarkAt(v,416,110)).toBeUndefined()
  build(v,'camp','granary')
  build(v,'terrace','carrot')
  expect(v.capacity).toBe(40)
  expect(v.crops[1]).toBe('胡萝卜')
  expect(v.level).toBe(4)
  expect(v.requestRaid(2)).toBe(false)
  expect(route(node(264,144),node(88,144),new Set(),v.roads)).toBeNull()
})
it('protects unavailable buildings from spread when the bridge is an early choice',()=>{
  const v=new Village(2)
  build(v,'crossing','bridge')
  expect(v.level).toBe(3)
  expect(v.requestRaid(4)).toBe(true)
  while(v.delayRisk()){ /* burn any eligible target */ }
  const copy=clone(v)
  expect(copy.incident?.wasHit.every(i=>![3,4,7,8,11,12].includes(i))).toBe(true)
  copy.requestAid();copy.advance(180)
  expect(copy.incident).toBeNull()
  expect(copy.connected).toBe(true)
})
it('authorizes only one operation per success, across day rollover, optional tasks and rescue',()=>{
  let v=new Village()
  const book=new Journal(),r=new Rewards()
  book.roll(100);book.plan('读书',true)
  for(let n=1;n<=5;n++){
    book.roll(99+n)
    expect(book.add('散步')).toBe(true);book.bloom(0)
    expect(v.permitsUsed).toBe(n-1)
    expect(book.settle('完成',99+n,r,v)).toBe(true)
    expect(book.settle('完成',99+n,r,v)).toBe(false)
    expect(beginEarned(v,r)).toBe(false)
    v.advance(1.2);v=clone(v);finish(v)
    expect(v.permitsUsed).toBe(n)
    v.advance(120)
    expect(v.level).toBe(n===5?1:0)
    expect(v.site?.stage??0).toBe(n%5)
  }
  expect(book.flowers).toBe(5)
  expect(r.days).toBe(5)
})
it('makes the material move through the hands before a foundation can be laid, even after reload',()=>{
  let v=new Village()
  for(let k=0;k<2;k++){v.requestBuild();finish(v)}
  v.wood=0
  v.requestBuild()
  const steps:string[]=[]
  for(let n=0;n<680&&v.work!=='idle';n++){
    const worker=v.team[0]
    if(worker.job&&!worker.path.length&&steps.at(-1)!==worker.job.kind)steps.push(worker.job.kind)
    if(worker.cargo==='建材'&&worker.path.length===2)v=clone(v)
    if(worker.job?.kind==='foundation')expect(v.site?.delivered).toBe(true)
    v.step()
    expect(v.wood).toBeGreaterThanOrEqual(0)
  }
  expect(steps.indexOf('stack')).toBeGreaterThanOrEqual(0)
  expect(steps.indexOf('supply')).toBeGreaterThan(steps.indexOf('stack'))
  expect(steps.indexOf('unload')).toBeGreaterThan(steps.indexOf('supply'))
  expect(steps.indexOf('foundation')).toBeGreaterThan(steps.indexOf('unload'))
  expect(v.site?.stage).toBe(3)
})
it('matches different people to a new post, preserves identity and gives traits real work effects',()=>{
  const candidates=new Set<string>()
  for(let seed=0;seed<6;seed++){
    const v=new Village(1,seed)
    build(v,'brook','wheat')
    const farmer=v.residentAt('brook')!
    candidates.add(farmer.name)
    expect(farmer.traits).toEqual(disposition(seed,farmer.name))
    expect(clone(v).residentAt('brook')).toEqual(farmer)
  }
  expect(candidates.size).toBeGreaterThan(1)
  const v=new Village(2)
  const w=v.residentAt('brook')!
  v.climate=samples[0]
  w.traits=['绿手指','喜雨']
  const job={...v.options(w).find(j=>j.kind==='sow')!}
  const control={...job}
  adjust(v,w,job)
  w.traits=['巧手','守夜人']
  adjust(v,w,control)
  expect(job.duration).toBeLessThan(control.duration)
})
it('keeps the bridge and both warehouses reachable from every resting position',()=>{
  const v=new Village(11,47)
  for(const climate of samples){
    v.climate=climate
    for(let k=0;k<810;k++){
      for(const w of v.team){
        const j=w.job
        if(!j?.key.startsWith('life')||j.duration!==w.elapsed+1)continue
        const mover={pos:node(288,160),path:[]}
        expect(plan(mover,node(88,144),[mover,{pos:j.target,path:[]}]),String(xy(j.target))).not.toBeNull()
      }
      v.step()
    }
  }
})
it('supports multiple eastern layouts with working suppliers and conserved shipments',()=>{
  const v=new Village(8,47)
  v.climate=samples[2]
  build(v,'ridge','forge')
  build(v,'lake','apiary')
  build(v,'clearing','bakery')
  const tasks=new Set<string>()
  for(let t=0;t<720/tick;t++){
    if(!validShipping(v))throw Error('manifest changed')
    for(const w of v.team)if(w.job&&!w.path.length)tasks.add(w.job.kind)
    v.step()
  }
  expect(v.level).toBe(plots.length)
  expect(v.suggestions()).toHaveLength(0)
  expect(v.pantry.baked).toBeGreaterThan(0)
  expect(v.pantry.repaired).toBeGreaterThan(0)
  expect(v.pantry.meals).toBeGreaterThan(0)
  expect(v.ship.voyages).toBeGreaterThan(3)
  expect(v.team.some(w=>w.helped>0)).toBe(true)
  expect([...tasks]).toEqual(expect.arrayContaining(['pantry','honey','collect','forge','bake','feed','shear']))
},12000)
it('rejects invalid plot/design pairs and prevents excess old gifts funding construction',()=>{
  expect(eligible(firstTown(8),'ridge','bakery')).toBe(false)
  const v=new Village(4)
  const broken=v.snapshot()
  broken.world.built[0].plot='crossing'
  expect(()=>Village.restore(broken)).toThrow()
  const old=decode(JSON.stringify({level:8,pending:false,rewards:{days:380,last:999}}),111)
  expect(old.rewards.days).toBe(380)
  expect(beginEarned(old.sim,old.rewards)).toBe(false)
  expect(old.sim.level).toBe(8)
  expect(old.sim.suggestions().every(o=>['ridge','lake','clearing'].includes(o.plot))).toBe(true)
})
