import {newCivic,type Run} from './civic'
import type {Village,Worker} from './village'
import {decode} from './save'
import {remapLegacyParcels} from './land-planner'
import {prepareCrew} from './labor'
import {valleyOffers} from './valley'
import {deposit} from './inventory'
import {region} from './frontier'
import type {ExtensionLot} from './expansion'

function returnCargo(v:Village,w:Worker){
  // A worker's hands and the oven shelf have already debited the source.
  // Move each parcel exactly once. Do not replay work or issue experience.
  switch(w.cargo){
    case '':break
    case '木料':case '建材':case '柴火':v.wood++;break
    case '草料':v.hay++;break
    case '面粉袋':v.pantry.flour++;break
    case '面包':v.pantry.baked+=w.batch??1;v.pantry.rations+=w.batch??1;break
    case '苹果':v.pantry.apples++;break
    case '蜂蜜':v.pantry.honey++;break
    case '农具':v.pantry.repaired++;v.pantry.tools=Math.min(36,v.pantry.tools+14);break
    case '鲜鱼':
      if(!deposit(v,'fish',1))v.marketFish++
      break
    case '甘蓝':case '南瓜':case '小麦':case '面粉':case '胡萝卜':
      v.stock.push(w.cargo);break
    default:throw Error('旧工单货物无法识别，请保留原件。')
  }
  // Freight is a reservation against lifetime counters. Releasing it returns
  // the goods to shore without incrementing delivered/marketFish/wool.
  w.cargo='';w.job=null;w.path=[];w.elapsed=w.stalled=0
  delete w.freight;delete w.westbound;delete w.order;delete w.batch
}

function checkLegacyAddresses(seed:number,lots:ExtensionLot[]){
  if(!lots.length)return
  // Both generators use the same coordinate grid. The 23 buildings and
  // square in v9 occupied a 6 × 4 rectangle. New wings grew one edge at a time.
  const g=region(seed),used=new Set<string>()
  for(let x=-2;x<=3;x++)for(let y=-1;y<=2;y++)used.add(x+','+y)
  for(const {col,row,x,y} of lots){
    const p=g.parcel(col,row),key=col+','+row
    const edge=[[1,0],[-1,0],[0,1],[0,-1]].some(([dx,dy])=>
      (col>=2)===(col+dx>=2)&&used.has((col+dx)+','+(row+dy)))
    if(![col,row,x,y].every(Number.isSafeInteger)||used.has(key)||!edge||x!==p.x||y!==p.y||
        x<74||y<88||x>=g.width-74||y>=g.height-88||g.biome(x,y)!==0)
      throw Error('旧存档拓街地址无效，已保留原件。')
    used.add(key)
  }
}

export function migrate9(input:unknown):Run{
  const data=input as {snapshot:{world:ReturnType<Village['snapshot']>['world']}}
  const state=data.snapshot?.world
  if(!state||state.schema!==2||Object.hasOwn(state,'civic')||!state.expansion||!state.districts||
    !state.life||!state.frontier||!state.watch||!state.renewal||!state.pantry||!state.ship||
    !state.coop||!state.valley||!Array.isArray(state.stock)||!Array.isArray(state.rows)||
    !Number.isSafeInteger(state.seed)||state.seed<0||state.seed>0xffffffff||
    !Array.isArray(state.expansion.lots)||state.expansion.lots.length>2048)
    throw Error('需要完整的 v9 导出副本或 v1.0 至 v1.3 村庄存档。')
  // Relocate expansion addresses before the old decoder verifies reachability.
  // The parser made a private copy. Never edit the source slot or raw bytes.
  checkLegacyAddresses(state.seed,state.expansion.lots)
  const old=state.expansion.lots.map(p=>[p.x,p.y])
  remapLegacyParcels(state as unknown as Village)
  const {sim:v,book,rewards}=decode(JSON.stringify(data),state.seed,true)
  v.civic=newCivic()
  const c=v.civic
  c.active=true
  c.points=rewards.days
  const choice=v.valley.choice
  if(choice&&!valleyOffers(v).some(o=>o.kind===choice.kind&&o.plot===choice.plot)){
    v.valley.choice=null
    c.events.push('旧的远谷意向暂不可达，通桥后可重新选址。')
  }
  const moved=v.expansion.lots.filter((p,i)=>p.x!==old[i][0]||p.y!==old[i][1]).length
  c.events.push('从 v9 副本迁入，旧达标每次保留一枚松果，未补发优秀奖励。')
  if(moved)c.events.push('按新街道调整了 '+moved+' 处拓街地址，用途和阶段已保留。')
  if(v.work!=='idle'){
    if(v.site)v.permitsUsed=Math.max(0,v.permitsUsed-1)
    else if(v.renewal.site)v.renewal.used=Math.max(0,v.renewal.used-1)
    c.events.push('旧工地保留已完成的阶段，未完成的许可归回施工队列。')
  }
  if(v.site){
    if(v.site.delivered){v.wood++;v.site.delivered=false}
    // v9 recovers timber after the first of two clearance stops. Preserve
    // that marker so finishing the same phase in v10 cannot mint more wood.
    if(v.site.stage!==1)v.site.part=0
  }
  v.work='idle';v.reflag=false
  c.pending[0]=Math.max(0,Math.min(67,rewards.days)-v.permitsUsed-v.renewal.used)
  if(v.incident){
    c.events.push('旧有警报已解除，保留已发生的损失。')
    if(v.watch.last)v.watch.last.checked=true
    v.incident=null;v.effects=[]
  }
  if(v.team.some(w=>w.cargo||w.freight)||v.coop.rack)c.events.push('手持物资已归仓，外区货车保留在途记录。')
  for(const w of v.residents)returnCargo(v,w)
  if(v.coop.rack){v.pantry.flour++;v.coop.rack='';v.coop.carried--}
  prepareCrew(v)
  return {v,book,rewards}
}
