import {observeExpansion,settleExpansion} from './expansion'
import {explore} from './frontier'
import {grantValley} from './valley'
import {settleNeeds} from './livelihood'
import {recordDay} from './watch'
import {phases,plots} from './growth'
import {upgradeIds} from './renewal'
import type {Rewards} from './calendar'
import type {Village} from './village'

export const gifts=[
  [42,'桥头花带'],[50,'麦田风车'],[60,'灯笼小径'],[75,'溪畔蝴蝶'],
  [90,'丰收彩旗'],[120,'河上花灯'],[180,'星光花园'],[270,'庆典气球'],[365,'周年烟花']
] as const
export function nextGift(days:number):readonly [number,string]{
  return gifts.find(([goal])=>goal>days)??[365+30*(1+Math.floor((days-365)/30)),'新一季花色']
}
export function beginEarned(v:Village,r:Rewards){
  if(!v.completeTown)return r.days-r.renewals>v.permitsUsed&&v.requestBuild()
  if(r.renewals<=v.renewal.used||!v.requestRenewal(r.preference))return false
  delete r.preference
  return true
}
// Only automatic redemption of an existing backlog waits. A new daily
// completion is an explicit action and can still start work immediately.
export function resumeEarned(v:Village,r:Rewards){
  if(v.editable&&(v.reflag||v.clock-v.openedAt<48))return false
  return beginEarned(v,r)
}
export type Result='完成'|'休息'|'失约'
interface Day{
  day:number
  title:string
  result?:Result
  extras:{name:string,done:boolean}[]
}
const blank=(day:number,title=''):Day=>({day,title,extras:[]})
export const dateLabel=(day:number)=>new Date(day*86400000).toISOString().slice(0,10)
export class Journal {
  current=blank(-1)
  history:Day[]=[]
  repeat=''
  flowers=0
  misses=0
  static read(data:unknown){
    const book=new Journal()
    if(!data||typeof data!=='object')return book
    const d=data as Journal
    const valid=(entry:Day)=>entry&&Number.isInteger(entry.day)&&Math.abs(entry.day)<1000000&&
      typeof entry.title==='string'&&[undefined,'完成','失约','休息'].includes(entry.result)&&
      Array.isArray(entry.extras)&&entry.extras.length<=4&&entry.extras.every(e=>e&&typeof e.name==='string'&&typeof e.done==='boolean')
    if(valid(d.current)&&Array.isArray(d.history)&&d.history.every(valid)&&typeof d.repeat==='string'&&
      [d.flowers,d.misses].every(n=>Number.isSafeInteger(n)&&n>=0)){
      book.current=d.current;book.history=d.history.slice(0,30)
      book.repeat=d.repeat;book.flowers=d.flowers;book.misses=d.misses
    }
    return book
  }
  // Keep exactly one outstanding commitment. Unvisited dates never create debt.
  roll(today:number){
    const c=this.current
    if(today<=c.day||c.title&&!c.result)return false
    if(c.title||c.extras.length)this.history=[c,...this.history].slice(0,30)
    this.current=blank(today,this.repeat)
    return true
  }
  plan(title:string,repeat:boolean){
    const name=title.trim().slice(0,60)
    if(!name||this.current.result)return false
    this.current.title=name
    this.repeat=repeat?name:''
    return true
  }
  add(name:string){
    const clean=name.trim().slice(0,60)
    const items=this.current.extras
    if(!clean||items.length>=4||items.some(i=>i.name===clean)||clean===this.current.title)return false
    items.push({name:clean,done:false})
    return true
  }
  bloom(index:number){
    const item=this.current.extras[index]
    if(!item||item.done)return false
    item.done=true;this.flowers++
    return true
  }
  settle(result:Result,today:number,r:Rewards,v:Village){
    const c=this.current
    if(!c.title||c.result||today<c.day||c.day<=r.last)return false
    if(!recordDay(v,result,c.day))return false
    if(result==='完成'){
      if(!r.claim(c.day))return false
      grantValley(v)
      explore(v,c.day)
      // Reserve the unfinished village first, including already queued stages.
      // Only today's new success can become a minor works credit.
      const reserved=v.permitsUsed+(plots.length-v.level)*phases.length-
        (v.site?.stage??0)-Number(!!v.site&&v.work!=='idle')
      if(r.days>reserved+r.renewals&&r.renewals<upgradeIds.length*3)r.renewals++
      if(v.incident)v.requestAid()
      else beginEarned(v,r)
    }else{
      v.frontier.streak=0
      if(result==='失约')this.misses++
    }
    const needs=observeExpansion(v)
    settleNeeds(v,result)
    settleExpansion(v,result,needs)
    c.result=result
    this.roll(today)
    return true
  }
}
