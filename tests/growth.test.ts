import {it,expect} from 'vitest'
import {Village} from '../src/village'
import {readCheckpoint,plots,land,originalMask,phases,eligible} from '../src/growth'
import {node,route,xy} from '../src/navigation'
import {bridge} from '../src/world'

it('starts on wild land and never builds from idle time',()=>{
  const v=new Village()
  v.advance(180)
  expect(v.level).toBe(0)
  expect(v.team.map(w=>w.role)).toEqual(['护林员'])
  expect(v.harvested+v.delivered+v.caught+v.flour+v.wool).toBe(0)
  expect(v.wood).toBeGreaterThan(0)
  expect(route(node(248,168),node(120,168),new Set(),originalMask(3))).toBeNull()
  expect(route(node(248,168),node(120,168),new Set(),originalMask(4))).toContain(node(bridge.x,bridge.y))
})

it.each([0,4,19,66,120])('finishes every site with one permission per phase and a %i second gap',delay=>{
  const v=new Village(0,delay)
  const seen=new Set<string>()
  for(let n=0;n<plots.length;n++){
    const plan=v.suggestions()[0]
    expect(eligible(v.built,plan.plot,plan.design)).toBe(true)
    for(let stage=0;stage<phases.length;stage++){
      const wasJoined=v.connected
      expect(v.requestBuild()).toBe(true)
      expect(v.requestBuild()).toBe(false)
      expect(v.site?.plot).toBe(plan.plot)
      expect(v.site?.stage).toBe(stage)
      for(let k=0;k<720&&v.work!=='idle';k++){
        if(!wasJoined&&!(stage===4&&plan.plot==='crossing')&&v.team.some(w=>xy(w.pos)[0]<bridge.x))throw Error('premature crossing')
        for(const w of v.team)if(w.job&&!w.path.length)seen.add(w.job.kind)
        v.step()
      }
      expect(v.work).toBe('idle')
      expect(v.level).toBe(n+Number(stage===4))
      expect(v.has(plan.plot)).toBe(stage===4)
      v.advance(delay)
      expect(v.site?.stage??0).toBe((stage+1)%5)
    }
  }
  expect(v.requestBuild()).toBe(false)
  expect(v.permitsUsed).toBe(55)
  expect(v.team).toHaveLength(9)
  expect([...seen]).toEqual(expect.arrayContaining(['stake','clear','supply','unload','foundation','build','finish']))
  v.advance(360)
  for(const n of [v.delivered,v.flour,v.wool,v.marketFish,v.ship.voyages])expect(n).toBeGreaterThan(0)
},30000)
it('keeps all primary and secondary work stops reachable',()=>{
  for(const info of Object.values(land)){
    for(const spot of [info,info.annex])if(spot)expect(route(node(320,144),node(...spot.stand))).not.toBeNull()
  }
})
it('links each stage to visible jobs and keeps unavailable work locked',()=>{
  for(let level=0;level<=8;level++){
    const v=new Village(level),jobs=new Set<string>()
    for(let n=0;n<1200;n++){
      for(const w of v.team)if(w.job)jobs.add(w.job.kind)
      v.step()
    }
    expect(jobs.has('stack')).toBe(true)
    expect(jobs.has('water')).toBe(level>=2)
    expect(jobs.has('deliver')).toBe(level>=4)
    expect(jobs.has('feed')).toBe(level>=5)
    expect(jobs.has('mill')).toBe(level>=6)
    expect(jobs.has('fish')).toBe(level>=7)
    expect(v.marketFish>0).toBe(level===8)
  }
})
it('round trips a busy village and continues without duplicating residents or inventory',()=>{
  const v=new Village()
  for(let n=0;n<20;n++){
    v.requestBuild()
    v.advance(2.3)
    const copy=Village.restore(JSON.parse(JSON.stringify(v.snapshot())))
    v.advance(60);copy.advance(60)
    expect(copy.snapshot()).toEqual(v.snapshot())
    expect(copy.level).toBe(Math.floor((n+1)/5))
  }
  expect(readCheckpoint('{')).toEqual({level:0,pending:false})
  expect(readCheckpoint('{"level":9,"pending":true}').level).toBe(0)
})
