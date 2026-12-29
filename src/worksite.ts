import {designs,land,phases,type Site} from './growth'
import {distance,node} from './navigation'
import {fit} from './traits'
import type {Village,Worker,Job} from './village'

export type Construction='stake'|'clear'|'supply'|'unload'|'foundation'|'build'|'finish'
const kindByStep:Construction[]=['stake','clear','foundation','build','finish']
export function twoStops(s:Site){
  return !!land[s.plot].annex&&(s.stage===4||s.stage===1&&s.plot!=='crossing')
}
export function activeArea(s:Site){
  const area=land[s.plot]
  return s.part&&twoStops(s)?area.annex!:area
}
export function atWork(v:Village){
  return v.team.find(w=>w.job?.key==='construction'||w.cargo==='建材')
}

export function construction(v:Village,w:Worker):Job|undefined{
  const s=v.site
  if(!s||v.work!=='working'||w.freight||w.cargo&&w.cargo!=='建材')return
  const carrying=v.team.find(p=>p.cargo==='建材')
  if(carrying&&carrying!==w)return
  const site=activeArea(s)
  let kind=kindByStep[s.stage],target=node(...site.stand)
  let title=phases[s.stage]+(s.part?' · '+(s.plot==='crossing'?'西仓':s.plot==='brook'?'水井':'田地'):' · '+designs[s.design].name)
  let duration=[10,18,15,19,16][s.stage]
  if((s.stage===2||s.stage===3)&&!s.delivered){
    if(carrying){
      kind='unload';title='运料 · '+designs[s.design].name;duration=5
    }else if(v.wood>0){
      kind='supply';title='领取施工木料';duration=5;target=v.woodStore
    }else return
  }
  const trade=kind==='supply'||kind==='unload'?'搬运工':kind==='clear'?'护林员':'匠人'
  const assist=w.role!==trade&&w.role!=='护林员'
  const experience=w.role===trade?25:w.role==='护林员'?12:0
  const priority=300+experience+fit(w,kind,assist)-distance(w.pos,target)*(w.traits.includes('健步')?.35:.72)
  return {kind,target,title,duration,priority,key:'construction',id:0,left:site.site[0]<site.stand[0],assist}
}

export function workSummary(v:Village){
  const s=v.site
  if(!s)return ''
  const w=atWork(v)
  if(v.work==='requested')return '等行人让出摊位'
  if(w)return w.name+' · '+(w.job?.title??'准备运料')
  if((s.stage===2||s.stage===3)&&!s.delivered&&v.wood<1)return '木场缺料，等待采材'
  return '村民正在交接手头的活'
}
