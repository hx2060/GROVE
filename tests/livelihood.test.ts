import {it,expect} from 'vitest'
import {Village} from '../src/village'
import {Journal} from '../src/journal'
import {Rewards,samples} from '../src/calendar'
import {condition,deposit,items,provision,settleNeeds,supplies,withdraw} from '../src/livelihood'
import {chooseValley,grantValley,valleyOffers,type ValleyKind} from '../src/valley'

const reload=(v:Village)=>Village.restore(JSON.parse(JSON.stringify(v.snapshot())))
function empty(v:Village){
  for(const id of items)withdraw(v,id,9999)
}
function setup(v:Village,kind:ValleyKind){
  const offer=valleyOffers(v).find(p=>p.kind===kind)
  if(!offer)throw Error('Unreachable '+kind)
  for(let i=0;i<4;i++){
    expect(chooseValley(v,offer)).toBe(true)
    grantValley(v)
  }
}

it('collects household portions from real work, limits shared storage and leaves personal needs alone until settlement',()=>{
  const v=new Village(11,2)
  v.climate=samples[1]
  empty(v)
  const before=structuredClone(v.life.people)
  v.advance(220)
  expect(v.life.day).toBe(0)
  expect(v.life.people).toEqual(before)
  for(const id of items)expect(v.life.stock[id]).toBeGreaterThan(0)
  for(const id of items)deposit(v,id,999)
  expect(supplies(v)).toEqual({food:36,water:36,foodCap:36,waterCap:36})
  expect(deposit(v,'fruit',1)).toBe(0)
  expect(withdraw(v,'water',999)).toBe(36)
  expect(withdraw(v,'water',99)).toBe(0)
  expect(deposit(v,'water',-2)).toBe(0)
  settleNeeds(v,'休息')
  expect(v.team.every(w=>condition(v,w).thirst===38&&condition(v,w).hunger===0)).toBe(true)
  let fetched=false
  for(let i=0;i<400;i++){
    v.step()
    if(v.team.some(w=>w.job?.key==='drinkingWater'))fetched=true
  }
  expect(fetched).toBe(true)
  expect(supplies(v).water).toBeGreaterThanOrEqual(v.team.length*2)
  for(const id of items)expect(v.life.stock[id]).toBe(v.life.incoming[id]-v.life.outgoing[id])
  expect(reload(v).life).toEqual(v.life)
})

it('distributes scarce meals and water to the hungriest and thirstiest first',()=>{
  const v=new Village(11)
  for(let day=0;day<2;day++){
    empty(v)
    deposit(v,'grain',1);deposit(v,'water',1)
    settleNeeds(v,'休息')
  }
  expect(condition(v,v.team[0])).toMatchObject({hunger:32,thirst:38})
  expect(condition(v,v.team[1])).toMatchObject({hunger:0,thirst:0})
  expect(condition(v,v.team[2])).toMatchObject({hunger:64,thirst:76})
})

it('warns first, lets residents deliver cargo, preserves essential trades and brings people back after two well-stocked dates',()=>{
  let v=new Village(11,0)
  v.climate=samples[1]
  v.advance(270)
  for(let i=0;i<3;i++){
    empty(v);settleNeeds(v,'完成')
    v.advance(70)
  }
  expect(v.team.length).toBe(9)
  expect(v.team.every(w=>condition(v,w).warning)).toBe(true)
  empty(v);settleNeeds(v,'完成')
  const leaving=Object.keys(v.life.people).find(name=>v.life.people[name].pending||v.life.people[name].away)!
  expect(leaving).toBeTruthy()
  v=reload(v)
  v.advance(140)
  expect(v.life.people[leaving].away).toBe(1)
  expect(v.team.length).toBe(8)
  const away=v.snapshot().residents.find(w=>w.name===leaving)!
  expect(away).toMatchObject({job:null,path:[],cargo:''})
  expect(away.freight).toBeUndefined()
  for(const role of ['护林员','农人','渔夫','牧人','搬运工'])expect(v.team.some(w=>w.role===role)).toBe(true)
  expect(v.team.some(w=>w.role==='匠人'||w.role==='园丁')).toBe(true)
  for(let i=0;i<2;i++){
    deposit(v,'grain',999);deposit(v,'water',999)
    settleNeeds(v,'完成')
    v=reload(v)
    v.advance(30)
    expect(v.team.length).toBe(i?9:8)
  }
  expect(v.life.people[leaving]).toMatchObject({away:0,hunger:0,thirst:0,warning:false,health:75})
})

it('uses completed valley facilities and stacks extra storage, drinking water, crops and mill output',()=>{
  const v=new Village(0,6)
  empty(v)
  setup(v,'granary')
  expect(supplies(v).foodCap).toBe(60)
  setup(v,'granary')
  expect(supplies(v).foodCap).toBe(72)
  setup(v,'cistern');setup(v,'cistern')
  expect(supplies(v).waterCap).toBe(72)
  setup(v,'garden');setup(v,'garden')
  setup(v,'mill')
  provision(v,'store')
  expect(v.life.stock.grain).toBe(2)
  settleNeeds(v,'完成')
  expect(v.life.stock).toEqual({grain:2,fish:0,fruit:5,water:7})
  expect(reload(v).life).toEqual(v.life)
})
it('barters only real surplus and makes recovery depend on the clinic and lodge',()=>{
  const v=new Village(11)
  empty(v)
  settleNeeds(v,'休息')
  const p=condition(v,v.team[0])
  expect(p.health).toBe(80)
  setup(v,'market')
  deposit(v,'water',36)
  settleNeeds(v,'休息')
  expect(v.life.incoming.grain).toBe(15)
  expect(v.life.stock.water).toBe(21)
  setup(v,'lodge');setup(v,'clinic')
  const oldHealth=p.health
  deposit(v,'grain',36);deposit(v,'water',36)
  settleNeeds(v,'完成')
  expect(p.health).toBe(Math.min(100,oldHealth+7+4+10))
})
it('initialises a v5.1 save once and rejects unbalanced inventory or invalid personal state',()=>{
  const v=new Village(4,3)
  const data=JSON.parse(JSON.stringify(v.snapshot()))
  delete data.world.life;delete data.world.valley;delete data.world.watch
  const old=Village.restore(data)
  expect(supplies(old)).toMatchObject({food:12,water:12})
  settleNeeds(old,'完成')
  expect(reload(old).life).toEqual(old.life)
  const bad=structuredClone(old.snapshot())
  bad.world.life.stock.water++
  expect(()=>Village.restore(bad)).toThrow()
  bad.world.life.stock.water--
  bad.world.life.people['松果'].health=101
  expect(()=>Village.restore(bad)).toThrow()
})
it('supports 55 daily commitments from a single tent through a full village with no unearned shortages',()=>{
  let v=new Village(0,3)
  const book=new Journal(),r=new Rewards()
  v.climate=samples[1]
  for(let day=1;day<=55;day++){
    book.roll(day)
    if(day===1)book.plan('阅读',true)
    expect(book.settle('完成',day,r,v)).toBe(true)
    expect(book.settle('完成',day,r,v)).toBe(false)
    expect(v.life.day).toBe(day)
    v=reload(v)
    v.advance(60)
    for(let t=0;t<1200&&v.work!=='idle';t++)v.step()
    expect(v.work).toBe('idle')
    expect(v.team.every(w=>condition(v,w).health===100&&condition(v,w).discontent===0)).toBe(true)
  }
  expect(v.level).toBe(11)
  expect(v.team.length).toBe(9)
  expect(v.valley.days).toBe(55)
},30000)
