import {expect,it} from 'vitest'
import {Village} from '../src/village'
import {Journal} from '../src/journal'
import {Rewards} from '../src/calendar'
import {suggest,chooseValley,grantValley,pastValley,valleyOffers,valleyBuilt,validValley,valleyPlots} from '../src/valley'
import {deposit,withdraw} from '../src/livelihood'
import {decode} from '../src/save'

it('advances the two settlements together once per actual date and remembers a chosen parcel',()=>{
  const sim=new Village(0,37),book=new Journal(),rewards=new Rewards()
  book.roll(2);book.plan('晨跑',true)
  const pick=valleyOffers(sim).at(-1)!
  expect(chooseValley(sim,pick)).toBe(true)
  expect(chooseValley(sim,{plot:100,kind:'mill'})).toBe(false)
  book.settle('休息',2,rewards,sim)
  book.roll(20)
  expect(sim.valley.days).toBe(0)
  expect(book.settle('完成',20,rewards,sim)).toBe(true)
  expect(book.settle('完成',20,rewards,sim)).toBe(false)
  expect(sim.valley.lots[0]).toMatchObject({plot:pick.plot,kind:pick.kind,stage:1})
  expect(sim.permitsUsed).toBe(1)
  sim.advance(120)
  expect(sim.valley.days).toBe(1)
  const raw=JSON.stringify({level:0,pending:false,snapshot:sim.snapshot(),book,rewards})
  expect(decode(raw,0,true).sim.valley).toEqual(sim.valley)
})

it('offers a temporary preference without forcing a site or changing the project under construction',()=>{
  const v=new Village(0,61)
  const before=valleyOffers(v)
  expect(suggest(v,2)).toBe(true)
  const updated=valleyOffers(v)
  expect(updated.length).toBe(before.length)
  for(const p of before){
    const delta=updated.find(a=>a.plot===p.plot&&a.kind===p.kind)!.score-p.score
    expect(delta).toBe(['market','mill'].includes(p.kind)?13:0)
  }
  const copy=Village.restore(JSON.parse(JSON.stringify(v.snapshot())))
  expect(copy.valley.wish).toBe(2)
  expect(chooseValley(copy,before[0])).toBe(true)
  grantValley(copy)
  expect(copy.valley.wish).toBe(2)
  for(let i=0;i<4&&copy.valley.lots.length===1;i++)grantValley(copy)
  expect(copy.valley.wish).toBe(0)
  expect(suggest(copy,4)).toBe(false)
})

it('replays the true sequence read-only, allows two sites, follows terrain and never stalls',()=>{
  const signatures=new Set<string>()
  let simultaneous=0
  for(let seed=0;seed<32;seed++){
    const v=new Village(11,seed)
    for(let turn=1;turn<=63;turn++){
      const l=grantValley(v)
      expect(valleyPlots[l.plot].allowed).toContain(l.kind)
      expect(validValley(v)).toBe(true)
      if(v.valley.lots.filter(l=>l.stage<4).length===2)simultaneous++
      if(turn===48)expect(valleyBuilt(v)).toBe(12)
    }
    signatures.add(v.valley.lots.map(l=>l.plot+l.kind).join(','))
    const before=JSON.stringify(v.snapshot())
    for(let n=0;n<=48;n++){
      const p=pastValley(v,n)
      expect(p.valley.lots.reduce((a,l)=>a+l.stage,0)).toBe(n)
      if(n)expect(p.valley.latest).toBe(v.valley.timeline[n-1])
    }
    expect(JSON.stringify(v.snapshot())).toBe(before)
    expect(v.valley.festivals).toBe(15)
    expect(Village.restore(JSON.parse(before)).valley).toEqual(v.valley)
  }
  expect(signatures.size).toBeGreaterThan(25)
  expect(simultaneous).toBeGreaterThan(0)
})

it('changes what gets built first when otherwise identical villages face different shortages',()=>{
  const v=new Village(11,7)
  const score=(kind:string)=>Math.max(...valleyOffers(v).filter(o=>o.kind===kind).map(o=>o.score))
  const before=score('cistern')
  deposit(v,'water',24)
  expect(score('cistern')).toBeLessThan(before)
  const garden=score('garden')
  deposit(v,'grain',24)
  expect(score('garden')).toBeLessThan(garden)
  withdraw(v,'grain',36)
  expect(score('garden')).toBe(garden)
})

it('rejects damaged timeline, unfunded growth and missing records, while accepting real v5.1 snapshots',()=>{
  const v=new Village(11,123)
  const old=JSON.parse(JSON.stringify(v.snapshot()))
  delete old.world.life;delete old.world.watch;delete old.world.valley
  const data={level:11,pending:false,snapshot:old,rewards:{days:130,last:104}}
  expect(decode(JSON.stringify(data),12).sim.valley.days).toBe(0)
  grantValley(v)
  expect(()=>decode(JSON.stringify({...data,snapshot:v.snapshot(),rewards:{days:0,last:-1}}),1)).toThrow()
  const damaged=JSON.parse(JSON.stringify(v.snapshot()))
  damaged.world.valley.timeline[0]=99
  expect(()=>Village.restore(damaged)).toThrow()
  delete damaged.world.valley.timeline
  expect(()=>Village.restore(damaged)).toThrow()
})
