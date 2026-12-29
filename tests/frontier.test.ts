import {expect,it} from 'vitest'
import {geography,region,stage,validFrontier,dist,settlements} from '../src/frontier'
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
    expect(sites.every((p,i)=>g.shore(p.x,p.y)<-50&&sites.slice(0,i).every(k=>dist(p,k)>116))).toBe(true)
    expect(stations.some(p=>p.y<hub.y-140)&&stations.some(p=>p.y>hub.y+140)).toBe(true)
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
  expect(v.life.incoming.fruit).toBeGreaterThan(0)
  expect(v.life.incoming.fish).toBeGreaterThan(0)
  expect(v.life.incoming.water).toBeGreaterThan(12)
  expect(v.pantry.tools).toBeGreaterThan(0)
})
it('migrates a v6 village without awarding free development and rejects invented buildings',()=>{
  const snapshot=JSON.parse(JSON.stringify(new Village(11,6).snapshot()))
  delete snapshot.world.frontier
  const v=Village.restore(snapshot)
  expect(v.frontier.order).toEqual([])
  v.frontier.order.push(2)
  expect(()=>Village.restore(v.snapshot())).toThrow()
})
