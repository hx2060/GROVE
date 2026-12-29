import {expect,it} from 'vitest'
import {Village} from '../src/village'
import {importWatch,recordDay,watchStatus} from '../src/watch'
import {Journal} from '../src/journal'
import {Rewards,samples} from '../src/calendar'
import {node} from '../src/navigation'
import {withdraw} from '../src/livelihood'
import {chooseValley,grantValley} from '../src/valley'

function reload(v:Village){
  return Village.restore(JSON.parse(JSON.stringify(v.snapshot())))
}
function finish(v:Village){
  let n=0
  while(v.incident&&n<144){v.step();n++}
  expect(v.incident).toBeNull()
  expect(n).toBeLessThanOrEqual(132)
  expect(v.lastRescue).not.toBeNull()
  return n
}
function train(v:Village,n=7){
  for(let i=1;i<=n;i++)expect(recordDay(v,'完成',i)).toBe(true)
}
it('counts only actual decisions, never rests or days away, and protects the early village',()=>{
  const v=new Village(3)
  expect(recordDay(v,'完成',1)).toBe(true)
  expect(recordDay(v,'完成',1)).toBe(false)
  expect(recordDay(v,'休息',30)).toBe(true)
  expect(recordDay(v,'失约',50)).toBe(true)
  expect(v.incident).toBeNull()
  expect(watchStatus(v)).toMatchObject({trained:1,wins:1,total:2,soldier:'',active:false})
  for(let i=51;i<=58;i++)recordDay(v,'完成',i)
  expect(watchStatus(v)).toMatchObject({trained:3,wins:7,total:7})
  expect(reload(v).watch).toEqual(v.watch)
})
it('a trained volunteer actually takes the defense job, arrives at the west bank and protects stores',()=>{
  const v=new Village(8,21)
  train(v)
  expect(watchStatus(v).soldier).toBeTruthy()
  const before=structuredClone(v.life.stock),soldier=watchStatus(v).soldier
  expect(recordDay(v,'失约',8)).toBe(true)
  expect(v.incident?.daily).toBe(true)
  expect(v.delayRisk()).toBe(false)
  expect(watchStatus(v)).toMatchObject({active:true,defense:8,soldier})
  let assigned=false,atPost=false
  for(let i=0;i<144&&v.incident;i++){
    v.step()
    const defender=v.team.find(w=>w.job?.kind==='defend')
    if(defender?.name===soldier){
      assigned=true
      if(!defender.path.length&&defender.pos===node(64,184))atPost=true
    }
  }
  expect(assigned&&atPost).toBe(true)
  expect(v.watch.last?.interceptedBy).toBe(soldier)
  expect(v.watch.last?.stolen).toBe(0)
  expect(v.life.stock).toEqual(before)
  expect(watchStatus(v).report).toContain('仓库无损')
  expect(watchStatus(v).active).toBe(false)
  expect(v.incident).toBeNull()
})
it('deducts loot once from real supplies across reloads and does not touch in-flight goods',()=>{
  const v=new Village(8,0)
  // Make one fixture item the clear majority.
  withdraw(v,'water',9)
  const reserved=v.team.map(w=>[w.cargo,w.freight])
  expect(recordDay(v,'失约',1)).toBe(true)
  expect(recordDay(v,'失约',1)).toBe(false)
  expect(v.incident?.damage).toHaveLength(1)
  v.advance(3)
  const saved=reload(v)
  saved.advance(2)
  expect(saved.watch.last).toMatchObject({checked:true,item:'grain',stolen:2})
  expect(saved.life.stock.grain).toBe(10)
  const restored=reload(saved)
  expect(restored.team.map(w=>[w.cargo,w.freight])).toEqual(reserved)
  finish(restored)
  finish(v)
  expect(v.life.stock.grain).toBe(10)
  expect(restored.snapshot()).toEqual(v.snapshot())
  expect(watchStatus(restored).report).toContain('损失 2')
  const completed=reload(restored)
  expect(recordDay(completed,'失约',1)).toBe(false)
  expect(completed.alarms).toBe(1)
})
it('trains a guard at a finished watchtower without requiring an extra successful day',()=>{
  const v=new Village(8,12)
  for(let i=0;i<4;i++){
    expect(watchStatus(v).soldier).toBe('')
    expect(chooseValley(v,{plot:0,kind:'guard'})).toBe(true)
    grantValley(v)
  }
  const restored=reload(v)
  expect(watchStatus(restored)).toMatchObject({trained:3,wins:0,total:0,defense:3})
  recordDay(restored,'失约',1)
  expect(restored.watch.last?.soldier).toBeTruthy()
  finish(restored)
  expect(restored.watch.last!.stolen).toBeLessThanOrEqual(1)
})
it('respects construction, prevents repeated losses and keeps manual alarms separate',()=>{
  const v=new Village(8)
  expect(v.requestBuild()).toBe(true)
  expect(recordDay(v,'失约',12)).toBe(false)
  expect(v.watch.log).toEqual([])
  v.advance(150)
  const before=structuredClone(v.life.stock)
  expect(v.requestRaid(3)).toBe(true)
  expect(recordDay(v,'失约',12)).toBe(true)
  v.advance(100)
  expect(v.incident).toBeTruthy()
  expect(v.watch.last).toBeNull()
  expect(v.life.stock).toEqual(before)
  expect(v.requestAid()).toBe(true)
  v.advance(150)
  expect(v.incident).toBeNull()
})
it('credits additional watchtowers only after completion and caps village defense at ten',()=>{
  const v=new Village(8,13)
  const picks=[{plot:0,kind:'guard'},{plot:2,kind:'mill'},{plot:4,kind:'guard'}] as const
  for(const [n,pick] of picks.entries()){
    for(let i=0;i<4;i++){
      expect(chooseValley(v,pick)).toBe(true)
      grantValley(v)
      expect(watchStatus(v).defense).toBe(n===0&&i<3?0:n===2&&i===3?4:3)
    }
  }
  train(v)
  expect(watchStatus(reload(v))).toMatchObject({posts:2,wins:7,total:7,defense:10})
})
it('restores older snapshots and rejects corrupt alarms and impossible loot',()=>{
  const v=new Village(8)
  const data=JSON.parse(JSON.stringify(v.snapshot()))
  delete data.world.watch
  expect(Village.restore(data).watch).toEqual(v.watch)
  recordDay(v,'失约',2)
  const raw=structuredClone(v.snapshot())
  raw.world.watch.last!.stolen=5
  expect(()=>Village.restore(raw)).toThrow()
  const broken=structuredClone(v.snapshot())
  broken.world.watch.last=null
  expect(()=>Village.restore(broken)).toThrow()
})
it('trains from an older journal without replaying missed dates, loot or alarms',()=>{
  const v=new Village(8,7),book=new Journal()
  book.current={day:40,title:'',extras:[]}
  book.history=Array.from({length:10},(_,n)=>({
    day:39-n,title:'走路',extras:[],result:n===1?'休息':n===4?'失约':'完成'
  }))
  const before=structuredClone(v.life.stock)
  importWatch(v,book)
  importWatch(v,book)
  expect(watchStatus(reload(v))).toMatchObject({total:7,wins:6,active:false})
  expect(v.life.stock).toEqual(before)
  expect(v.watch.lastDay).toBe(39)
  expect(v.alarms).toBe(0)
  expect(recordDay(v,'完成',40)).toBe(true)
})
it('ends unattended daily alarms on all six approaches, then resumes production',()=>{
  for(const level of [4,5,7,8,11])for(let i=0;i<6;i++){
    const v=new Village(level,i)
    v.advance([0,6,20,42,58,75][i])
    train(v,i)
    v.alarms=i
    const before=v.team.map(w=>w.finished)
    expect(recordDay(v,'失约',8)).toBe(true)
    finish(v)
    v.advance(240)
    if(!v.team.every((w,j)=>w.finished>before[j]))throw Error('A worker was stuck after '+level+' / '+i)
  }
},15000)

it('keeps an old pending commitment open across midnight and awards only its original date',()=>{
  const original=new Village(8,4),book=new Journal(),rewards=new Rewards()
  book.roll(30)
  book.plan('读书',true)
  book.history=[{day:29,title:'读书',result:'完成',extras:[]}]
  rewards.days=original.permitsUsed
  rewards.last=29
  const data=JSON.parse(JSON.stringify(original.snapshot()))
  delete data.world.watch
  const sim=Village.restore(data)
  importWatch(sim,book)
  expect(book.roll(46)).toBe(false)
  expect(sim.watch.lastDay).toBe(29)
  expect(book.settle('完成',46,rewards,sim)).toBe(true)
  expect(sim.watch.lastDay).toBe(30)
  expect(rewards.last).toBe(30)
  expect(rewards.days).toBe(original.permitsUsed+1)
  expect(book.current).toMatchObject({day:46,title:'读书'})
  expect(book.settle('完成',46,rewards,sim)).toBe(true)
  expect(book.settle('完成',46,rewards,sim)).toBe(false)
  expect(sim.watch.log.map(d=>d.day)).toEqual([29,30,46])
  expect(sim.life.day).toBe(2)
})

it('compares the same raid on sixteen villages with zero, three, five and seven kept promises',()=>{
  const losses=[0,0,0,0],wins=[0,3,5,7]
  for(let seed=0;seed<16;seed++){
    const initial=new Village(11,seed)
    initial.climate=samples[1]
    initial.advance(30)
    for(const [i,n] of wins.entries()){
      const v=reload(initial)
      train(v,n)
      expect(recordDay(v,'失约',9)).toBe(true)
      finish(v)
      const event=v.watch.last!
      if(n>=3){
        expect(event.soldier).toBeTruthy()
        expect(event.interceptedBy).toBe(event.soldier)
      }
      losses[i]+=event.stolen
    }
  }
  expect(losses[1]).toBeLessThan(losses[0])
  expect(losses[2]).toBeLessThanOrEqual(losses[1])
  expect(losses[3]).toBe(0)
},15000)
