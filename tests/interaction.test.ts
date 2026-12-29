import {it,expect} from 'vitest'
import {target,transform} from '../src/controls'
import {label,landmarkAt} from '../src/landmarks'
import {forecast,places} from '../src/incident'
import {lineBlocked} from '../src/trade'
import {Village,action,task} from '../src/village'
import {fields,type Point} from '../src/world'

it('keeps the selected world point between two moving fingers or under a mouse wheel',()=>{
  const view={x:310,y:190,z:1.5},start:Point=[.33,.6],end:Point=[.5,.4]
  for(const next of [start,end]){
    const moved=transform(view,start,next,2.23)
    const a=target(view,start),b=target(moved,next)
    expect(a[0]).toBeCloseTo(b[0])
    expect(a[1]).toBeCloseTo(b[1])
    expect(transform(view,start,next,5).z).toBe(3)
    expect(transform(view,start,next,.5).z).toBe(1)
  }
})
it('only exposes finished sites and labels every individual furrow',()=>{
  const wild=new Village(),v=new Village(8)
  expect(landmarkAt(wild,300,220)).toBeUndefined()
  expect(landmarkAt(wild,365,128)).toBeUndefined()
  expect(landmarkAt(wild,300,112)?.name).toBe('林间营火')
  expect(landmarkAt(v,300,112)?.name).toBe('林间木屋')
  const names=new Set<string>()
  for(const f of fields)for(let i=0;i<f.rows;i++){
    const l=landmarkAt(v,f.x+16,f.y+i*16)!
    names.add(l.name)
    expect(label(v,l)).toContain('第'+(i+1)+'垄')
  }
  expect(names.size).toBe(12)
})
it('distinguishes next risk from active and burnt sites without counting down while paused',()=>{
  const v=new Village(8)
  v.requestRaid(1)
  expect(places[forecast(v.incident!)].name).toBe('西仓')
  const l=landmarkAt(v,88,96)!
  expect(label(v,l)).toContain('下一轮')
  v.delayRisk()
  expect(label(v,l)).toContain('桶水')
  for(let i=0;i<4;i++)v.delayRisk()
  expect(label(v,l)).toContain('烧损')
})
it('withdraws the line near a passing boat and fishes again after departure',()=>{
  const v=new Village(8)
  const fisher=v.team.find(w=>w.role==='渔夫')!
  let count=0,first=-1
  for(let i=0;i<1800;i++){
    if(lineBlocked(v,fisher)){
      count++
      expect(action(fisher,v.mix,v)).toBe('idle')
      expect(task(fisher,v)).toBe('收竿让船')
      if(first<0)first=v.caught
    }
    v.step()
  }
  expect(count).toBeGreaterThan(0)
  expect(v.caught).toBeGreaterThan(first)
  expect(v.ship.voyages).toBeGreaterThan(2)
})
