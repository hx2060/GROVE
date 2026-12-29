// Executable examples for docs/INTEGRATION.md. No network or personal data.
import {expect, it} from 'vitest'
import {localDay} from '../src/calendar'
import type {Grade,Run} from '../src/civic'
import {begin,builtCount,resolveDay} from '../src/day10'
import {pack,unpack} from '../src/vault'
import {proposals} from '../src/council12'
import {supplies} from '../src/inventory'
import {settlements,isPost} from '../src/frontier'

// One slot per user/village. Cache the event ID in the host transaction.
function submit(raw:string, target:number, today:number, grade:Grade) {
  const run:Run=unpack(raw)
  const entry=run.book.current
  if(entry.day!==target || entry.result || !entry.title) return null
  if(!resolveDay(run,grade,today)) return null
  return {raw:pack(run), receipt:run.v.civic.history[0]}
}

it('records the same local date only once, including after a reload', () => {
  const day=localDay(new Date(2026, 4, 10, 12))
  const run=begin(61,day,1)
  expect(run.book.plan('阅读 20 分钟',true)).toBe(true)
  const result=submit(pack(run),day,day,'达标')!
  expect(result.receipt).toMatchObject({day,grade:'达标',points:2})
  expect(submit(result.raw,day,day,'达标')).toBeNull()
  const {v}=unpack(result.raw)
  expect(v.life.day).toBe(1)
  expect(v.frontier.grants).toBe(1)
  expect(supplies(v).food).toBeGreaterThanOrEqual(0)
  expect(settlements(v).filter(p=>p.id>=0&&!isPost(p.id)&&p.phase===4)).toHaveLength(builtCount(v))
})

it('leaves a pending day in place and skips unvisited dates after catch-up', () => {
  const day=localDay(new Date(2026, 4, 10, 12))
  const run=begin(61,day)
  run.book.plan('散步',true)
  expect(run.book.roll(day+3)).toBe(false)
  const raw=pack(run)
  expect(submit(raw,day+3,day+3,'优秀')).toBeNull()
  const result=submit(raw,day,day+3,'保持')!
  expect(result.receipt.day).toBe(day)
  const loaded=unpack(result.raw)
  expect(loaded.book.current).toMatchObject({day:day+3,title:'散步'})
  expect(loaded.v.life.day).toBe(1)
  expect(submit(result.raw,day,day+3,'保持')).toBeNull()
  const rest=unpack(submit(result.raw,day+3,day+3,'休息')!.raw)
  expect(rest.v.life.day).toBe(2)
  expect(rest.v.frontier.grants).toBe(1)
})

it('keeps reads side-effect free and refuses malformed or unsupported saves', () => {
  const run=begin(61,1)
  const raw=pack(run)
  proposals(run.v)
  settlements(run.v)
  expect(pack(run)).toBe(raw)
  expect(()=>unpack('{')).toThrow()
  expect(()=>unpack(JSON.stringify({...JSON.parse(raw),version:999}))).toThrow()
})
