import {it,expect} from 'vitest'
import {climate,localDay,samples,Rewards} from '../src/calendar'
import {Village} from '../src/village'
import {phases,plots} from '../src/growth'
import {open} from '../src/navigation'

it('requires 55 separate local dates, with no loss after a gap',()=>{
  const book=new Rewards()
  let d=0
  for(let i=0;i<plots.length;i++){
    expect(book.days).toBe(5*i)
    for(let n=0;n<phases.length;n++){
      d+=3
      expect(book.claim(d)).toBe(true)
      expect(book.claim(d)).toBe(false)
      expect(book.claim(d-1)).toBe(false)
      expect(book.days).toBe(5*i+n+1)
    }
  }
  expect(book.days).toBe(55)
  expect(localDay(new Date(2026,2,1))-localDay(new Date(2026,1,28,23))).toBe(1)
  expect([2,5,8,11].map(m=>climate(new Date(2026,m,1)).season)).toEqual(['春','夏','秋','冬'])
})
it('rain waters seedlings, not empty or ripe rows',()=>{
  const v=new Village(3)
  v.climate=samples[0]
  v.rows[1].stage=2;v.rows[2].stage=5
  v.advanceCrops()
  expect(v.rows.slice(0,3).map(r=>r.wet)).toEqual([false,true,false])
})
for(const a of samples)it(a.season+a.hour+' keeps routes open, resumes deliveries and answers alarms',()=>{
  let v=new Village()
  v.climate=a
  for(let level=0;level<plots.length;level++){
    for(const _ of phases){
      v.advance(8)
      expect(v.requestBuild()).toBe(true)
      for(let i=0;i<600&&v.work!=='idle';i++)v.step()
      expect(v.work).toBe('idle')
    }
    expect(v.level).toBe(level+1)
  }
  const rested=new Set<string>()
  for(let i=0;i<1600;i++){
    v.step()
    for(const w of v.team){
      const job=v.options(w)[0]
      if(job?.key.startsWith('life'))expect(open(job.target),w.name).toBe(true)
      if(w.job?.key.startsWith('life')&&!w.path.length)rested.add(w.name)
    }
  }
  expect(rested.size).toBeGreaterThanOrEqual(4)
  v=Village.restore(JSON.parse(JSON.stringify(v.snapshot())))
  expect(v.requestRaid(4)).toBe(true)
  v.advance(9);v.delayRisk();v.requestAid();v.advance(150)
  expect(v.incident).toBe(null)
  const trips=v.ship.voyages
  v.advance(650)
  expect(v.ship.voyages).toBeGreaterThan(trips)
},20000)
