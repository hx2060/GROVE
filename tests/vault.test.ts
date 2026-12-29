import {describe,expect,it} from 'vitest'
import {beginLegacy as begin,rehearse,resolveDay} from '../src/day10'
import {pack,unpack,writeSlot} from '../src/vault'
import {advanceSlot,checkSlot} from '../src/vault-storage'
import {Village} from '../src/village'
import {Journal} from '../src/journal'
import {Rewards} from '../src/calendar'

function version9(){
  const v=new Village(0,61),book=new Journal(),rewards=new Rewards()
  book.roll(1)
  book.plan('在林间散步',true)
  expect(book.settle('完成',1,rewards,v)).toBe(true)
  // v9 still owned a working permit and carried real goods in walking jobs.
  v.team[0].cargo='木料'
  const data={book,rewards,level:v.level,pending:v.work!=='idle',snapshot:v.snapshot()}
  return {v,raw:JSON.stringify(data,(k,x)=>k==='civic'?undefined:x)}
}

describe('GROVE v10 持久化',()=>{
  it('重载保留日结等级、目标、支线、岗位引用及在途运输，继续运行与原分支一致',()=>{
    const run=begin(123,1)
    run.book.plan('每天散步',true)
    run.book.add('记录沿途的鸟')
    run.book.bloom(0)
    for(const grade of ['保持','优秀','休息','失约','达标'] as const)rehearse(run,1,grade)
    const mid=unpack(pack(run))
    expect(mid.book.flowers).toBe(1)
    expect(mid.v.civic.points).toBe(6)
    expect(mid.rewards.days).toBe(3)
    expect(resolveDay(mid,'优秀',5)).toBe(false)
    expect(pack(mid)).toBe(pack(run))
    rehearse(mid,100)
    const raw=pack(mid),copy=unpack(raw)
    expect(copy.v.civic.history).toHaveLength(90)
    expect(copy.book.history).toHaveLength(30)
    expect(copy.v.residents.length).toBeGreaterThan(9)
    expect(copy.v.team.every(w=>copy.v.residents.includes(w))).toBe(true)
    expect(copy.v.districts.some(d=>d.trips>0)).toBe(true)
    expect(pack(copy)).toBe(raw)
    rehearse(mid,8)
    rehearse(copy,8)
    expect(pack(copy)).toBe(pack(mid))
  })
  it('接受独立的 v9 导出副本。归还未完工的许可和随身货物，不重复发奖',()=>{
    const {v,raw}=version9()
    const run=unpack(raw)
    expect(v.work).not.toBe('idle')
    expect(v.team[0].cargo).toBe('木料')
    expect(run.v.work).toBe('idle')
    expect(run.v.site?.stage).toBe(v.site?.stage)
    expect(run.v.civic.pending[0]).toBe(1)
    expect(run.v.wood).toBe(v.wood+1)
    expect(run.v.team[0].cargo).toBe('')
    expect(run.v.civic.points).toBe(1)
    expect(run.v.civic.excellent).toBe(0)
    expect(run.book.current.title).toBe('在林间散步')
    expect(resolveDay(run,'优秀',1)).toBe(false)
    const saved=pack(run)
    expect(pack(unpack(saved))).toBe(saved)
    expect(pack(unpack(raw))).toBe(saved)
    rehearse(run,3)
    expect(run.rewards.days).toBe(4)
    expect(run.v.wood).toBeGreaterThanOrEqual(0)
    expect(()=>unpack(pack(run))).not.toThrow()
  })
  it('拒绝损坏和未来版本、重复日结、库存失衡、身份冲突及重叠工单',()=>{
    const run=begin(61,1)
    rehearse(run,7,'优秀')
    const saved=pack(run)
    for(const bad of ['','{','{"__proto__":{}}','{"format":"GROVE","version":999}']){
      expect(()=>unpack(bad)).toThrow()
    }
    const mutate=(fn:(file:ReturnType<typeof JSON.parse>)=>void)=>{
      const file=JSON.parse(saved)
      fn(file)
      expect(()=>unpack(JSON.stringify(file))).toThrow()
    }
    mutate(f=>f.version++)
    mutate(f=>f.mapVersion++)
    mutate(f=>f.book.current.day--)
    mutate(f=>f.snapshot.world.civic.history[0].points++)
    mutate(f=>f.snapshot.world.civic.history.push(f.snapshot.world.civic.history[0]))
    mutate(f=>f.snapshot.world.life.stock.water++)
    mutate(f=>f.snapshot.world.districts[0].cargo++)
    mutate(f=>f.snapshot.world.step=0)
    mutate(f=>f.snapshot.order.push(f.snapshot.order[0]))
    mutate(f=>f.snapshot.world.civic.orders.push(f.snapshot.world.civic.orders[0]))
    mutate(f=>{delete f.snapshot.world.renewal})
    expect(pack(run)).toBe(saved)
  })
  it('拒绝旧窗口覆盖并轮转最近的有效备份，损坏时只允许显式恢复',async()=>{
    const run=begin(61,1)
    const a=pack(run),empty=checkSlot(undefined)
    const first=advanceSlot(empty,0,a,false,unpack).next
    rehearse(run,1)
    const b=pack(run),second=advanceSlot(first,1,b,false,unpack).next
    expect(second).toEqual({rev:2,raw:b,backup:a})
    expect(()=>advanceSlot(second,1,a,true,unpack)).toThrow(/另一个窗口/)
    const damaged={...second,raw:'{'}
    expect(()=>advanceSlot(damaged,2,a,false,unpack)).toThrow(/原存档已损坏/)
    expect(advanceSlot(damaged,2,a,true,unpack)).toEqual({
      rejected:'{',next:{rev:3,raw:a,backup:a}
    })
    expect(()=>checkSlot({...damaged,rev:0})).toThrow()
    await expect(writeSlot(2,'{',true)).rejects.toThrow(/解析/)
    expect(damaged).toEqual({rev:2,raw:'{',backup:a})
  })
})
