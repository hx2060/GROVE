import {expect,it} from 'vitest'
import {Rewards,samples} from '../src/calendar'
import {expansionStatus,observeExpansion,validExpansion} from '../src/expansion'
import {Journal,resumeEarned,type Result} from '../src/journal'
import {validParcel} from '../src/land-planner'
import {deposit,items,supplies,withdraw} from '../src/livelihood'
import {decode} from '../src/save'
import {grantValley,suggest} from '../src/valley'
import {Village} from '../src/village'

function settled(){
  const v=new Village(11,61)
  for(let i=0;i<48;i++)grantValley(v)
  return v
}
function stock(v:Village,water:number,grain=26){
  for(const item of items)withdraw(v,item,v.life.stock[item])
  deposit(v,'grain',grain)
  deposit(v,'water',water)
}
function diary(){
  const book=new Journal(),rewards=new Rewards()
  let day=0
  return (v:Village,result:Result='完成')=>{
    book.roll(++day)
    if(!book.current.title)book.plan('每天散步',true)
    expect(book.settle(result,day,rewards,v)).toBe(true)
    expect(book.settle('完成',day,rewards,v)).toBe(false)
  }
}
const clone=(v:Village)=>JSON.parse(JSON.stringify(v.snapshot()))

it('waits for all 23 sites and ignores a preference without current demand',()=>{
  const old=new Village(0,61),log=diary()
  for(let i=0;i<48;i++)grantValley(old)
  for(let i=0;i<5;i++){stock(old,0);log(old)}
  expect(old.expansion.recent).toEqual([])
  expect(old.expansion.lots).toEqual([])
  const v=settled(),day=diary()
  suggest(v,1)
  // Earlier observations expire. One drought after five stable days is not a trend.
  for(const water of [0,0,25,25,25,25,25,0]){stock(v,water);day(v)}
  expect(v.expansion.recent).toHaveLength(5)
  expect(expansionStatus(v)).toContain('1/3')
  expect(v.expansion.lots).toEqual([])
  expect(v.valley.wish).toBe(1)
  stock(v,25);day(v)
  expect(expansionStatus(v)).toContain('供需平稳')
})

it('requires three readings, then four paid dates, preserving an active job across a reload',()=>{
  let v=settled()
  const day=diary()
  for(const water of [0,25,0,25]){stock(v,water);day(v)}
  expect(v.expansion.lots).toHaveLength(0)
  stock(v,0);day(v)
  const cap=supplies(v).waterCap
  expect(v.expansion.lots).toMatchObject([{kind:'cistern',phase:1,hits:3,start:5}])
  v=Village.restore(clone(v))
  v.advance(120)
  day(v,'休息');day(v,'失约')
  expect(v.expansion.lots[0].phase).toBe(1)
  expect(supplies(v).waterCap).toBe(cap)
  day(v);day(v)
  expect(v.expansion.lots[0].phase).toBe(3)
  expect(supplies(v).waterCap).toBe(cap)
  day(v)
  expect(v.expansion.lots[0]).toMatchObject({phase:4,turn:8})
  expect(supplies(v).waterCap).toBe(cap+12)
  expect(v.expansion.recent).toEqual([])
  expect(Village.restore(clone(v)).expansion).toEqual(v.expansion)
})

it('stops expanding water storage once a week of reserves plus the incoming water fit',()=>{
  const v=settled(),day=diary()
  const queued=()=>{
    stock(v,999)
    v.districts[1].pile=4
    return observeExpansion(v)
  }
  expect(queued()).toContain('waterBacklog')
  for(let i=0;i<12;i++){stock(v,0);day(v)}
  expect(v.expansion.lots.map(l=>l.kind)).toEqual(['cistern','cistern'])
  expect(queued()).not.toContain('waterBacklog')
  // A subsequent shortage can still trigger construction at the same capacity.
  stock(v,0)
  expect(observeExpansion(v)).toContain('cistern')
})

it('lets a one-use preference break a tie only between actual needs',()=>{
  for(const choice of [0,2]){
    const v=settled(),day=diary()
    suggest(v,choice)
    for(let i=0;i<3;i++){stock(v,26,6);day(v)}
    expect(v.expansion.lots[0].kind).toBe(choice===0?'garden':'mill')
    expect(v.valley.wish).toBe(0)
  }
})

it('imports a v8 world without extra land, and refuses invalid land, progress and observations',()=>{
  const old=settled(),snapshot=clone(old)
  delete snapshot.world.expansion
  const {sim:v}=decode(JSON.stringify({level:11,pending:false,snapshot,rewards:{days:55,last:-1}}),61)
  expect(v.expansion.lots).toHaveLength(0)
  const day=diary()
  for(let i=0;i<9;i++){stock(v,0);day(v)}
  expect(v.expansion.lots.map(l=>l.phase)).toEqual([4,1])
  expect(validExpansion(v)).toBe(true)
  for(const mutate of [
    (s:Village['expansion'])=>s.lots[0].x++,
    (s:Village['expansion'])=>s.lots[1].turn++,
    (s:Village['expansion'])=>s.lots[1].phase++,
    (s:Village['expansion'])=>s.lots[0].hits=2,
    (s:Village['expansion'])=>s.recent.push(['garden','garden']),
    (s:Village['expansion'])=>s.lots[1].reason='无记录',
    (s:Village['expansion'])=>Object.assign(s.lots[1],s.lots[0],{start:9,turn:9,phase:1})
  ]){
    const snapshot=clone(v)
    mutate(snapshot.world.expansion)
    expect(()=>Village.restore(snapshot)).toThrow()
  }
})

it('grows from actual freight queues in the seed 61 demo, with no injected stock or scripted choices',()=>{
  const v=new Village(0,61),book=new Journal(),rewards=new Rewards()
  v.climate=samples[1]
  let exchanged=false
  for(let day=1;day<=90;day++){
    book.roll(day)
    if(!book.current.title)book.plan('坚持阅读',true)
    expect(book.settle('完成',day,rewards,v)).toBe(true)
    if(day<=55)expect(v.expansion.lots).toHaveLength(0)
    exchanged||=v.life.events.some(s=>s.includes('换回')&&s.includes('工具'))
    for(let t=0;t<3200;t++){
      v.step()
      if(t>=239&&v.work==='idle'&&!resumeEarned(v,rewards))break
    }
  }
  const lots=v.expansion.lots
  expect(lots.filter(l=>l.phase===4).length).toBeGreaterThanOrEqual(3)
  expect(lots.some(l=>l.kind==='granary')).toBe(true)
  expect(exchanged).toBe(true)
  expect(lots.every((l,i)=>validParcel(v,i)&&(!i||l.start>=lots[i-1].turn+3))).toBe(true)
  expect(Village.restore(clone(v)).expansion).toEqual(v.expansion)
},20000)
