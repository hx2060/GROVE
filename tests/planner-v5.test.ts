import {it,expect} from 'vitest'
import {Village} from '../src/village'
import {samples} from '../src/calendar'
import {allowed,bit,eligible,land,plots} from '../src/growth'
import {node,route} from '../src/navigation'
import {shortlist} from '../src/planner'
import {cupboard,flourStore,pollinationTicks,rackStop} from '../src/cooperation'

it('keeps every legal alternative on the map and only shortlists distinct offers',()=>{
  for(let level=0;level<=plots.length;level++){
    const v=new Village(level,17)
    const all=v.suggestions(),picks=shortlist(all)
    const legal=plots.flatMap(plot=>allowed[plot].filter(d=>eligible(v.built,plot,d)).map(d=>plot+'/'+d))
    expect(all.map(p=>p.plot+'/'+p.design).sort()).toEqual(legal.sort())
    expect(all.every(p=>p.reason&&p.tradeoff&&Number.isFinite(p.score))).toBe(true)
    expect(picks).toHaveLength(Math.min(legal.length,3))
    expect(picks[0]).toBe(all[0])
    expect(new Set(picks).size).toBe(picks.length)
    expect(v.suggestions()).toEqual(all)
    expect(Village.restore(structuredClone(v.snapshot())).suggestions()).toEqual(all)
  }
})

it('weighs grain reserves, persistent warehouse pressure and weather independently',()=>{
  const v=new Village(2,2)
  v.stock=[]
  expect(v.suggestions()[0].plot).toBe('terrace')
  v.stock=Array(7).fill('小麦')
  expect(v.suggestions()[0].design).toBe('mill')
  v.stock=Array(20).fill('小麦')
  expect(v.suggestions()[0].design).toBe('bridge')
  v.stock=[]
  Object.assign(v.trends,{samples:16,crowded:1})
  expect(v.suggestions()[0]).toMatchObject({design:'bridge',reason:expect.stringContaining('近来')})
  const fresh=new Village(0,17)
  fresh.climate=samples[0]
  expect(fresh.suggestions()[0].design).toBe('granary')
  fresh.climate=samples[3]
  expect(fresh.suggestions()[0].design).toBe('lodge')
})

it('changes the first crop with resident interests, even before a pasture exists',()=>{
  const v=new Village(2,2)
  v.stock=[]
  for(const person of v.team)person.traits=['绿手指','晨起人']
  expect(v.suggestions()[0].design).toBe('garden')
  for(const person of v.team)person.traits=['热心肠','从容']
  expect(v.suggestions()[0].design).toBe('carrot')
  expect(v.has('meadow')).toBe(false)
})

it('reallocates the same prime site when flour becomes abundant and counts both carried legs',()=>{
  const v=new Village(8,3)
  expect(v.suggestions()[0]).toMatchObject({plot:'clearing',design:'orchard'})
  v.pantry.flour=8
  const proposals=v.suggestions()
  expect(proposals[0]).toMatchObject({plot:'clearing',design:'bakery'})
  const ovens=proposals.filter(p=>p.design==='bakery')
  expect(ovens).toHaveLength(2)
  const steps=ovens.map(p=>{
    const roads=v.layout|bit(p.plot)
    const total=route(flourStore,rackStop(p.plot),new Set(),roads)!.length+
      route(node(...land[p.plot].stand),cupboard,new Set(),roads)!.length
    expect(p.reason).toContain('约 '+total+' 步')
    return total
  })
  expect(steps[1]).toBeGreaterThan(steps[0])
  expect(ovens[1].tradeoff).toContain('多走 '+(steps[1]-steps[0])+' 步')
  expect(v.built).toHaveLength(8)
  expect(v.site).toBeNull()
})

it('uses the actual fruit cooldown for each hive location and never pads a sole remaining choice',()=>{
  const v=new Village(9,3)
  const hives=v.suggestions().filter(p=>p.design==='apiary')
  expect(hives).toHaveLength(2)
  for(const p of hives){
    const gain=1-pollinationTicks('clearing',p.plot)/pollinationTicks('clearing')
    expect(p.reason).toContain(Math.round(gain*100)+'%')
  }
  // With the clearing orchard and ridge hive built, lake cannot host a forge.
  const full=new Village(10,3)
  expect(shortlist(full.suggestions()).map(p=>p.design)).toEqual(['bakery'])
})

it('keeps several automatic paths open without player intervention in the same weather',()=>{
  const uses=new Set<string>()
  for(let seed=0;seed<12;seed++){
    const v=new Village(0,seed)
    v.climate=samples[1]
    for(let i=0;i<10;i++){
      expect(v.requestBuild()).toBe(true)
      for(let k=0;k<720&&v.work!=='idle';k++)v.step()
      expect(v.work).toBe('idle')
      if(i%5===4)v.advance(10)
    }
    for(const d of [...v.built,v.suggestions()[0]])uses.add(d.design)
  }
  for(const design of ['lodge','granary','carrot','garden'])expect(uses.has(design)).toBe(true)
},10000)
