import {hashSeed,SeededRng} from './rng'
import type {Village,Worker,Job,Kind,Role} from './village'

export const traitNotes={
  绿手指:'偏爱种植和照料果树，农活更快。',
  巧手:'优先参加营造，擅长装配、烘焙和修工具。',
  健步:'乐意接下远处的差事，装卸和交货更快。',
  热心肠:'更愿意跨行帮忙，优先照看积压的工作。',
  爱林人:'偏爱林间作业，修枝、清地和采果更快。',
  晨起人:'清晨更早开工，上午做事利索。',
  守夜人:'夜里愿意多值一班，晚上劳作更快。',
  喜雨:'下雨时较少避雨，雨天户外作业更快。',
  从容:'喜欢一气做完手上的活，更擅长磨粉、垂钓和剪毛。',
  好客:'常和邻居一起用餐，乐意帮忙送餐和备货。'
}
export type Trait=keyof typeof traitNotes
const talents:Trait[]=['绿手指','巧手','健步','热心肠','爱林人']
const habits:Trait[]=['晨起人','守夜人','喜雨','从容','好客']
export function disposition(seed:number,name:string){
  const rng=new SeededRng(hashSeed(seed+'/'+name))
  const traits=[rng.pick(talents),rng.pick(habits)]
  if(rng.next()<.32)traits.push(rng.pick(talents.filter(t=>t!==traits[0])))
  return traits
}
// Posts come with an address and trade. The people who take them retain
// their appearance and preferences across saves. Never reassign a resident.
export const aptitudes:Record<Role,Trait[]>={
  农人:['绿手指','晨起人','喜雨'],搬运工:['健步','热心肠','守夜人'],
  牧人:['热心肠','从容','晨起人'],渔夫:['从容','喜雨','守夜人'],
  园丁:['绿手指','爱林人','喜雨'],匠人:['巧手','从容','健步'],护林员:['爱林人','巧手','晨起人']
}
export function chooseApplicant(post:Worker,people:Worker[],seed:number){
  const weights=aptitudes[post.role]
  let best=post,score=-1
  for(const w of people){
    const skill=weights.reduce((total,t,i)=>total+(w.traits.includes(t)?[7,4,3][i]:0),0)
    const draw=skill+new SeededRng(hashSeed([seed,w.name,post.role].join('/'))).next()*3
    if(draw>score){best=w;score=draw}
  }
  if(best!==post){
    const {name,hair,traits}=post
    Object.assign(post,{name:best.name,hair:best.hair,traits:best.traits})
    Object.assign(best,{name,hair,traits})
  }
}
const interests:Partial<Record<Trait,Kind[]>>={
  绿手指:['sow','harvest','water','fill','pick','honey'],
  巧手:['stake','foundation','build','finish','mill','forge','bake'],
  健步:['load','deliver','supply','unload','pantry','collect','pack','board','store','stack'],
  爱林人:['prune','clear','pick','cut'],
  好客:['pack','pantry','collect','load','deliver','feed'],
  从容:['mill','fish','shear','honey']
}
export function interested(w:Worker,kind:Kind){
  return w.traits.find(t=>interests[t]?.includes(kind))
}
export function fit(w:Worker,kind:Kind,assist=false){
  return (interested(w,kind)?14:0)+(assist&&w.traits.includes('热心肠')?24:0)
}
export const usesTool=(kind:Kind)=>['prune','clear','sow','harvest','build','foundation','finish','shear'].includes(kind)
export function adjust(v:Village,w:Worker,job:Job){
  if(job.kind==='rest'||v.incident)return
  const a=v.climate
  const keen=interested(w,job.kind)
  const helper=job.assist&&w.traits.includes('热心肠')
  const active=a&&(a.hour>=5&&a.hour<10&&w.traits.includes('晨起人')?'晨起人':
    (a.hour>=20||a.hour<6)&&w.traits.includes('守夜人')?'守夜人':
    a.weather==='雨'&&w.traits.includes('喜雨')?'喜雨':undefined)
  let speed=1+(keen?0.24:0)+(helper?0.18:0)+(active?0.14:0)
  const boosts:string[]=[]
  if(keen||helper||active)boosts.push(keen??(helper?'热心肠':active!))
  if(v.owns('lodge')&&(job.kind==='prune'||job.kind==='stack'))speed+=.16
  if(usesTool(job.kind)&&v.pantry.tools>0){
    v.pantry.tools--;speed+=.3;boosts.push('新工具')
  }
  if(w.fed>0){
    speed+=.2;boosts.push('饱餐');w.fed--
  }
  if(boosts.length)job.bonus=boosts.join(' · ')
  // Movement uses the shared reservation clock. Shorten only on-site work.
  job.duration=Math.max(2,Math.round(job.duration/speed))
}
