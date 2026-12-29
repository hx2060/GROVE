import {expect,it} from 'vitest'
import {Village} from '../src/village'
import {Journal,resumeEarned} from '../src/journal'
import {Rewards,samples} from '../src/calendar'
import {region} from '../src/frontier'
import {corridor} from '../src/corridors'
import {districtView,districtStats,setFocus,validDistricts} from '../src/districts'
import {deposit,withdraw,settleNeeds} from '../src/livelihood'
import {chooseValley,grantValley} from '../src/valley'

function load(v:Village){
  return Village.restore(JSON.parse(JSON.stringify(v.snapshot())))
}
// An isolated post without any village farms makes every incoming unit traceable.
function atPost(i:number){
  const v=new Village(0,61)
  // Keep the fixture independent of which lots the current seed prefers.
  for(const plot of [0,4,5])for(let n=0;n<4;n++){
    expect(chooseValley(v,{plot,kind:'lodge'})).toBe(true)
    grantValley(v)
  }
  v.frontier.order=[i,i,i,i]
  v.frontier.grants=12
  return v
}
function nextEvent(v:Village,i:number){
  const t=districtView(v,i).nextAt
  expect(t).toBeGreaterThan(v.clock)
  while(v.clock<t)v.step()
}

it('links dry wayside stops to every route, keeping cargo outside the village housing plots',()=>{
  for(let seed=0;seed<128;seed++){
    const g=region(seed)
    const paths=g.stations.map((_,i)=>corridor(g,i))
    expect(new Set(g.gates.map(p=>p.x+','+p.y)).size).toBe(4)
    for(const [i,r] of paths.entries()){
      expect(r.at(1)).toMatchObject(g.gates[i])
      expect(r.stop).toBeDefined()
      expect(g.shore(r.stop!.x,r.stop!.y)).toBeLessThan(-77)
      expect(paths.slice(0,i).every(p=>Math.hypot(p.stop!.x-r.stop!.x,p.stop!.y-r.stop!.y)>145)).toBe(true)
      for(let j=0;j<=100;j+=5){
        const p=r.at(j/100)
        expect(g.lots.every(l=>Math.hypot(p.x-l.x,p.y-l.y)>66)).toBe(true)
      }
    }
  }
})

it('reserves stock, delivers only once, queues full carts and resumes from a partial unload',()=>{
  let v=atPost(0)
  settleNeeds(v,'休息')
  expect(districtView(v,0)).toMatchObject({cargo:2,produced:2,pile:0,moving:true})
  expect(v.life.incoming.fruit).toBe(0)
  v.advance(4)
  const progress=districtView(v,0).progress
  expect(progress).toBeGreaterThan(0)
  expect(progress).toBeLessThan(1)
  v=load(v)
  expect(districtView(v,0).progress).toBeCloseTo(progress)
  deposit(v,'grain',999)
  nextEvent(v,0)
  expect(districtView(v,0)).toMatchObject({cargo:2,delivered:0,trips:0,waiting:true})
  withdraw(v,'grain',1);nextEvent(v,0)
  expect(districtView(v,0)).toMatchObject({cargo:1,delivered:1,trips:0,waiting:true})
  v=load(v)
  withdraw(v,'grain',1);nextEvent(v,0)
  expect(districtView(v,0)).toMatchObject({cargo:0,delivered:2,trips:1,returning:true})
  nextEvent(v,0)
  expect(districtView(v,0)).toMatchObject({moving:false,delivered:2,progress:0})
  expect(v.life.incoming.fruit).toBe(2)
  expect(validDistricts(v)).toBe(true)
})

it('turns an ore delivery into tool uses only when it reaches a free workshop slot',()=>{
  const v=atPost(3)
  for(let k=0;k<3;k++)settleNeeds(v,'休息')
  expect(districtView(v,3)).toMatchObject({cargo:6,delivered:0})
  expect(v.pantry.tools).toBe(0)
  // Leave exactly two uses free at arrival. Craftspeople can consume tools en route.
  while(v.clock+1<v.districts[3].due)v.step()
  v.pantry.tools=34
  nextEvent(v,3)
  expect(v.pantry.tools).toBe(36)
  expect(districtView(v,3)).toMatchObject({cargo:4,delivered:2,waiting:true})
  v.pantry.tools-=12
  nextEvent(v,3)
  expect(v.pantry.tools).toBe(28)
  expect(districtView(v,3)).toMatchObject({cargo:0,delivered:6,returning:true})
})

it('runs the same freight clock at three simulation levels, without camera-dependent rewards',()=>{
  const far=atPost(1),near=load(far),local=load(far)
  const g=region(far.seed),p=g.stations[1]
  setFocus(local,p.x,p.y)
  setFocus(near,p.x+640,p.y)
  expect(districtView(local,1).mode).toBe('local')
  expect(districtView(near,1).mode).toBe('near')
  expect(districtView(far,1).mode).toBe('far')
  for(const v of [far,near,local]){
    for(let k=0;k<8;k++)settleNeeds(v,'休息')
    expect(districtView(v,1)).toMatchObject({produced:16,pile:12,cargo:4})
    v.advance(600)
    expect(districtView(v,1)).toMatchObject({produced:16,pile:0,cargo:0,delivered:16,trips:4,hamlet:0})
    expect(validDistricts(v)).toBe(true)
  }
  expect(districtStats(far).updates).toBeLessThan(districtStats(near).updates)
  expect(districtStats(near).updates).toBeLessThan(districtStats(local).updates)
  expect(far.snapshot()).toEqual(local.snapshot())
  expect(far.snapshot()).toEqual(near.snapshot())
  setFocus(far,p.x,p.y)
  expect(districtView(far,1).mode).toBe('local')
  expect(far.snapshot()).toEqual(local.snapshot())
})

it('preserves the arrival tick while the camera follows and leaves a moving cart',()=>{
  const v=atPost(0),path=corridor(region(v.seed),0)
  settleNeeds(v,'休息')
  const far=load(v),due=districtView(v,0).nextAt
  for(let step=0;step<=due;step++){
    const pos=path.at(districtView(v,0).progress),close=step%2===0
    setFocus(v,close?pos.x:0,close?pos.y:0,16,16)
    expect(districtView(v,0).mode).toBe(close?'local':'far')
    expect(districtView(v,0).progress).toBeCloseTo(districtView(far,0).progress)
    expect(v.life.incoming.fruit).toBe(step===due?2:0)
    v.step();far.step()
  }
  expect(v.snapshot()).toEqual(far.snapshot())
})

it('develops waystations from traffic on paid days alone, with no overnight auto-construction',()=>{
  let v=new Village(0,61)
  const book=new Journal(),r=new Rewards()
  v.climate=samples[1]
  for(let day=1;day<=64;day++){
    book.roll(day)
    if(day===1)book.plan('晨读',true)
    const previous=v.districts.map(d=>d.hamlet)
    expect(book.settle('完成',day,r,v)).toBe(true)
    expect(book.settle('完成',day,r,v)).toBe(false)
    const changes=v.districts.filter((d,i)=>d.hamlet!==previous[i])
    expect(changes.length).toBeLessThanOrEqual(1)
    for(const d of changes){
      expect(d.lastBuild).toBe(day)
      expect(d.trips).toBeGreaterThanOrEqual(2)
    }
    const current=v.districts.map(d=>d.hamlet)
    for(let n=0;n<2400;n++){
      v.step()
      if(n>=239&&v.work==='idle'&&!resumeEarned(v,r))break
    }
    expect(v.districts.map(d=>d.hamlet)).toEqual(current)
    for(const d of v.districts)expect(d.produced).toBe(d.pile+d.cargo+d.delivered)
    expect(validDistricts(v)).toBe(true)
    if(day%5===0)v=load(v)
    if(day===48)expect(current.some(n=>n>0)).toBe(true)
  }
  expect(v.districts.some(d=>d.hamlet===3)).toBe(true)
  const stops=v.districts.map(d=>d.hamlet)
  expect(stops.filter(Boolean).length).toBeLessThanOrEqual(3)
  for(let day=65;day<=73;day++){
    book.roll(day)
    expect(book.settle('休息',day,r,v)).toBe(true)
    v.advance(70)
  }
  expect(v.districts.map(d=>d.hamlet)).toEqual(stops)
},20000)

it('starts old v7 saves without retroactive shipments and rejects invented cargo',()=>{
  const v=atPost(2)
  const raw=JSON.parse(JSON.stringify(v.snapshot()))
  delete raw.world.districts
  delete raw.world.frontier.streak
  delete raw.world.frontier.best
  delete raw.world.frontier.lastSuccess
  const resumed=Village.restore(raw)
  expect(resumed.frontier).toMatchObject({streak:0,best:0,lastSuccess:-1})
  expect(districtView(resumed,2)).toMatchObject({cargo:0,delivered:0,trips:0})
  resumed.advance(30)
  expect(resumed.life.stock).toEqual(v.life.stock)
  settleNeeds(resumed,'休息')
  resumed.districts[2].cargo++
  expect(()=>load(resumed)).toThrow()
})
