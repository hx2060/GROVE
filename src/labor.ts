import type {Village} from './village'

import {Roster} from './labor-shift'
import {prepareCrew,recruit,supper} from './labor-crew'
import {gather,operate} from './labor-production'
import {deposit} from './inventory'
import {useWorkshop,workshop} from './industry11'
import {postStart,extensionStart} from './frontier'
export {prepareCrew}
export type Work={to:number,task:string,wood:number}
export function newLabor(){
  return {
    beds:1,posts:{} as Record<string,number>,homes:{} as Record<string,number>,
    hours:{} as Record<string,number>,total:0,used:0,waiting:[] as string[],joined:0,
    pressure:0,healed:0,worked:[] as number[],water:0,food:0,
    lastJoin:0,clinic:0,host:0,patrol:0
  }
}


const shifts=new WeakMap<Village,Roster>()

export function runShift(v:Village,works:Work[]):{builders:(string|null)[],staffed:boolean[]}{
  prepareCrew(v)
  const c=v.civic,b=c.labor,s=new Roster(v)
  shifts.set(v,s)
  // Responding to a raid is a separate order from crewing an actual tower.
  if(c.defender)s.book({to:c.fire?3:-1,worker:c.defender,role:'护林员',kind:'defend',task:c.fire?'西仓灭火':'协防村口',minutes:70})
  if(v.climate?.weather==='雨')deposit(v,'water',v.team.length)
  gather(s,true)

  const saw=workshop(v,'kiln'),source=saw?.id??(v.has('camp')?0:-1)
  const need=works.reduce((n,w)=>n+w.wood,0)
  let fresh=0,onHand=v.wood
  if(v.wood<Math.max(3,need)){
    const job=s.book({to:source,role:'护林员',kind:'prune',task:'修枝采木',minutes:v.owns('lodge')?44:62,cargo:'木料'})
    if(job){
      v.wood+=3+(saw?.level??0);fresh=job.finish
      if(saw)useWorkshop(v,source,'kiln')
    }
  }
  const builders=works.map(w=>{
    if(v.wood<w.wood){b.waiting.push(w.task+'缺木料');return null}
    const far=w.to>=postStart&&w.to<extensionStart
    const worker=s.book({to:w.to,from:w.wood?source:undefined,role:'匠人',kind:'build',
      minutes:far?140:w.wood?282:245,remote:far?w.to-postStart:undefined,
      task:w.task,cargo:w.wood?'木料':'',notBefore:w.wood>onHand?fresh:0})
    if(!worker)return null
    onHand=Math.max(0,onHand-w.wood)
    v.wood-=w.wood
    return worker.name
  })
  const staffed=s.stations()
  operate(s,onHand?0:fresh)
  s.end()
  return {builders,staffed}
}

export function finishMeals(v:Village){
  supper(v)
  const shift=shifts.get(v)
  if(shift)recruit(v,shift)
  shifts.delete(v)
}
