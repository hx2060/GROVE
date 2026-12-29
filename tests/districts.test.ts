import {expect,it} from 'vitest'
import {Village} from '../src/village'
import {Journal,resumeEarned} from '../src/journal'
import {Rewards,samples} from '../src/calendar'
import {region,explore} from '../src/frontier'
import {corridor} from '../src/corridors'
import {districtView,districtStats,setFocus,validDistricts,stepDistricts} from '../src/districts'
import {deposit,withdraw,settleNeeds,supplies,items} from '../src/livelihood'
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
      // Preserve the full drawing footprint, even at the edge of a lake.
      const {x,y}=r.stop!
      expect(g.shore(x,y)).toBeLessThan(-77)
      let dry=true
      for(let row=y-50;row<=y+45;row++)if(g.shore(x,row)>=-68)dry=false
      expect(dry).toBe(true)
      expect(paths.every(path=>path.points.every(p=>Math.abs(p.x-x)>=85||Math.abs(p.y-y)>=65))).toBe(true)
      expect(paths.slice(0,i).every(p=>Math.hypot(p.stop!.x-x,p.stop!.y-y)>145)).toBe(true)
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
  expect(stops.filter(Boolean).length).toBeGreaterThanOrEqual(2)
  for(let day=65;day<=73;day++){
    book.roll(day)
    expect(book.settle('休息',day,r,v)).toBe(true)
    v.advance(70)
  }
  expect(v.districts.map(d=>d.hamlet)).toEqual(stops)
},20000)

function paidDay(v:Village){
  grantValley(v)
  explore(v,v.life.day+1)
  settleNeeds(v,'完成')
}
function emptyStocks(v:Village){
  for(const item of items)withdraw(v,item,999)
  v.pantry.tools=0
}
function twoReceipts(i:number){
  const v=atPost(i)
  for(let n=0;n<(i===3?6:2);n++){
    settleNeeds(v,'休息')
    v.advance(160)
  }
  expect(v.districts[i]).toMatchObject({trips:2,hamlet:0})
  return v
}
it.each([0,1,2,3])('compares real demand and fresh receipts at post %i, without relying on total trips',i=>{
  const busy=twoReceipts(i),stocked=load(busy),dormant=load(busy)
  deposit(stocked,'grain',999);deposit(stocked,'water',999);stocked.pantry.tools=36
  for(let day=0;day<6;day++)settleNeeds(dormant,'休息')
  emptyStocks(dormant);emptyStocks(busy)
  const baseCap=supplies(busy).waterCap
  for(const v of [busy,stocked,dormant]){
    paidDay(v)
    expect(v.districts[i].trips).toBe(2)
    expect(validDistricts(v)).toBe(true)
  }
  expect(stocked.districts[i].hamlet).toBe(0)
  expect(dormant.districts[i].hamlet).toBe(0)
  expect(busy.districts[i].hamlet).toBe(1)
  expect(supplies(busy).waterCap).toBe(baseCap+(i===1?4:0))
  if(i===0){
    for(let j=0;j<7;j++)settleNeeds(busy,'休息')
    expect(load(busy).districts[0]).toMatchObject({hamlet:1,pile:8,cargo:2})
  }
  if(i===2){
    const duration=(v:Village)=>v.districts[i].due-v.districts[i].start
    expect(duration(busy)).toBeLessThan(duration(stocked))
  }
  if(i===3){
    for(const v of [busy,stocked]){
      emptyStocks(v)
      settleNeeds(v,'休息');settleNeeds(v,'休息')
      nextEvent(v,3)
      expect(v.districts[3].phase).toBe('return')
    }
    const duration=(v:Village)=>v.districts[i].due-v.districts[i].start
    expect(duration(busy)).toBeLessThan(duration(stocked))
  }
})
it('supports all four full satellite economies even on maps with a short three-day ore line',()=>{
  const v=new Village(0,210),book=new Journal(),r=new Rewards()
  expect(corridor(region(v.seed),3).length).toBeLessThan(1100)
  for(let day=1;day<=90;day++){
    book.roll(day)
    if(day===1)book.plan('晨跑',true)
    emptyStocks(v)
    expect(book.settle('完成',day,r,v)).toBe(true)
    // Isolate the freight clock from village producers and tool consumers.
    for(let tick=0;tick<800;tick++){
      v.clock++
      stepDistricts(v)
    }
  }
  const saved=load(v)
  expect(saved.districts.map(d=>d.hamlet)).toEqual([3,3,3,3])
  for(let i=0;i<4;i++){
    const {stopName,reason,effect}=districtView(saved,i)
    expect(stopName).toBeTruthy()
    expect(reason).toContain(stopName)
    expect(reason).toContain(effect)
  }
})
it('keeps v8 settlements, ignores undated trips and rejects forged receipt ledgers',()=>{
  const v=twoReceipts(0)
  emptyStocks(v);paidDay(v)
  for(let n=0;n<6;n++){
    v.advance(160)
    emptyStocks(v)
    settleNeeds(v,'休息')
  }
  expect(v.districts[0].trips).toBeGreaterThanOrEqual(6)
  const old=JSON.parse(JSON.stringify(v.snapshot()))
  for(const row of old.world.districts)delete row.traffic
  const imported=Village.restore(old)
  for(let n=0;n<4;n++)paidDay(imported)
  expect(load(imported).districts[0].hamlet).toBe(1)
  const ledger=imported.districts[0].traffic!
  expect(ledger.atBuild).toBe(imported.districts[0].trips)
  ledger.receipts=64
  expect(()=>load(imported)).toThrow()
  ledger.receipts=1;ledger.observed++
  expect(()=>load(imported)).toThrow()
})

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
