import {expect,it} from 'vitest'
import {geography,region,stage,validFrontier,dist,settlements,nextStation,giftTier} from '../src/frontier'
import {items,withdraw,deposit} from '../src/livelihood'
import {Village} from '../src/village'
import {Journal} from '../src/journal'
import {Rewards} from '../src/calendar'

it('starts with a small dry woodland camp and reproducibly allocates four regions in two dimensions',()=>{
  const samples=new Set<string>()
  for(let seed=0;seed<128;seed++){
    const g=geography(seed),{hub,lots,stations}=g
    expect(g.biome(hub.x,hub.y)).toBe(0)
    expect(g.shore(hub.x,hub.y)).toBeLessThan(-80)
    const sites=[hub,...lots,...stations]
    expect(stations.map(p=>g.biome(p.x,p.y))).toEqual([0,1,2,3])
    expect(sites.every((p,i)=>g.shore(p.x,p.y)<-39&&sites.slice(0,i).every(k=>dist(p,k)>87))).toBe(true)
    expect(stations.some(p=>p.y<hub.y-140)&&stations.some(p=>p.y>hub.y+140)).toBe(true)
    expect(lots.every(p=>g.biome(p.x,p.y)===0&&dist(p,hub)<445)).toBe(true)
    samples.add(JSON.stringify(lots))
  }
  expect(samples.size).toBe(128)
  expect(geography(61).stations).toEqual(region(61).stations)
  expect(settlements(new Village(0,61)).map(p=>p.kind)).toEqual(['camp'])
})
it('uses paid successes alone, preserves direction across a reload, and completes all four posts',()=>{
  let v=new Village(0,61)
  const j=new Journal(),r=new Rewards()
  v.frontier.target=3
  for(let day=1;day<=49;day++){
    j.roll(day)
    j.plan('开拓',true)
    const result=day===1?'休息':'完成'
    expect(j.settle(result,day,r,v)).toBe(true)
    expect(j.settle('完成',day,r,v)).toBe(false)
    if(day===4){
      v=Village.restore(JSON.parse(JSON.stringify(v.snapshot())))
      expect(v.frontier.target).toBe(3)
    }
    if(day===13)expect(stage(v,3)).toBe(4)
    expect(v.frontier.order.length).toBe(Math.floor((day-1)/3))
    expect(validFrontier(v)).toBe(true)
  }
  expect([0,1,2,3].map(i=>stage(v,i))).toEqual([4,4,4,4])
  // All 49 dates were settled at the same tick. Outposts have dispatched
  // goods, but none can arrive before its carrier reaches a free store.
  expect(v.districts.every(d=>d.cargo&&d.delivered===0)).toBe(true)
  for(const item of items)withdraw(v,item,v.life.stock[item])
  v.advance(180)
  expect(v.districts.every(d=>d.trips>=1)).toBe(true)
  expect(v.life.incoming.fruit).toBeGreaterThan(0)
  expect(v.life.incoming.fish).toBeGreaterThan(0)
  expect(v.life.incoming.water).toBeGreaterThan(12)
  // The workshop may have used the repaired tools by the time all four loads arrive.
  expect(v.districts[3].delivered).toBeGreaterThanOrEqual(6)
})
it('keeps a preference when urgent water needs overrule it and releases it after completion',()=>{
  const v=new Village(0,61),j=new Journal(),r=new Rewards()
  v.frontier.target=3
  expect(nextStation(v)).toBe(3)
  for(let day=1;day<=24;day++){
    j.roll(day)
    if(day===1)j.plan('晨读',true)
    deposit(v,'grain',12)
    if(day<=12)withdraw(v,'water',999)
    else deposit(v,'water',12)
    if(day===1)expect(nextStation(v)).toBe(1)
    expect(j.settle('完成',day,r,v)).toBe(true)
    if(day===12)expect(stage(v,1)).toBe(4)
    expect(v.frontier.target).toBe(day===24?-1:3)
  }
  expect(stage(v,3)).toBe(4)
})
it('unlocks permanent streak gifts only for consecutive main goals, preserving the best across gaps',()=>{
  let v=new Village(0,61)
  const j=new Journal(),r=new Rewards()
  for(let day=1;day<=28;day++){
    j.roll(day)
    if(day===1)j.plan('晨读',true)
    expect(j.add('散步')).toBe(true)
    expect(j.bloom(0)).toBe(true)
    expect(v.frontier.streak).toBe(day-1)
    expect(j.settle('完成',day,r,v)).toBe(true)
    expect(j.settle('完成',day,r,v)).toBe(false)
    expect(v.frontier).toMatchObject({grants:day,streak:day,best:day,lastSuccess:day})
    expect(giftTier(v)).toBe([3,7,14,28].filter(t=>day>=t).length)
    if(day===7)v=Village.restore(JSON.parse(JSON.stringify(v.snapshot())))
  }
  j.roll(35)
  expect(j.settle('完成',35,r,v)).toBe(true)
  expect(v.frontier).toMatchObject({grants:29,streak:1,best:28,lastSuccess:35})
  expect(v.life.day).toBe(29)
  for(const [day,result] of [[36,'休息'],[37,'完成'],[38,'失约']] as const){
    j.roll(day)
    expect(j.settle(result,day,r,v)).toBe(true)
    expect(v.frontier.streak).toBe(result==='完成'?1:0)
    expect(giftTier(v)).toBe(4)
  }
  expect(v.frontier).toMatchObject({grants:30,best:28,lastSuccess:37})
  expect(validFrontier(v)).toBe(true)
  v.frontier.streak=31
  expect(()=>Village.restore(v.snapshot())).toThrow()
})
it('uses the date of the pending goal when catching up after a gap',()=>{
  const v=new Village(0,61),j=new Journal(),r=new Rewards()
  j.roll(2)
  j.plan('晨读',true)
  expect(j.settle('完成',2,r,v)).toBe(true)
  j.roll(3)
  expect(j.roll(10)).toBe(false)
  expect(j.settle('完成',10,r,v)).toBe(true)
  expect(v.frontier).toMatchObject({streak:2,lastSuccess:3,best:2})
  expect(j.settle('完成',10,r,v)).toBe(true)
  expect(v.frontier).toMatchObject({streak:1,lastSuccess:10,best:2,grants:3})
  expect(giftTier(v)).toBe(0)
})
it('migrates a v6 village without awarding free development and rejects invented buildings',()=>{
  const snapshot=JSON.parse(JSON.stringify(new Village(11,6).snapshot()))
  delete snapshot.world.frontier
  const v=Village.restore(snapshot)
  expect(v.frontier.order).toEqual([])
  v.frontier.order.push(2)
  expect(()=>Village.restore(v.snapshot())).toThrow()
})
