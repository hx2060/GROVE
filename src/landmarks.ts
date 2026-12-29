import {fields,houses,TILE,bridge} from './world'
import {fieldPlots,homePlots,land,east,designs,type Plot} from './growth'
import {timber,well} from './sites'
import {stall,type Village} from './village'
import {forecast,places} from './incident'
import {shore} from './trade'
import {pixel,type Pen} from './pen'

type Bounds=[number,number,number,number]
export type Landmark={
  name:string,plot?:Plot,bounds:Bounds,
  describe:(v:Village)=>string
}
const homes:Landmark[]=houses.map(({x,y,wide},i)=>({
  name:['西仓','林间木屋','菜园农舍','风车磨坊'][i],
  plot:homePlots[i],
  bounds:[x-(wide?40:24),y-56,wide?80:48,59],
  describe:v=>{
    switch(i){
      case 0:return '收到 '+v.delivered+' 箱 · 余 '+shore(v,'produce')+' 箱'
      case 1:return '木料 '+v.wood+' 捆 · 待运 '+v.stock.length+' 箱'
      case 2:return '农人 '+v.team.filter(w=>w.role==='农人').length+' 位 · 已收 '+v.harvested+' 垄'
      default:{
        const miller=v.team.find(w=>w.job?.kind==='mill')
        return (miller?miller.name+(miller.path.length?'送麦途中':'磨粉中'):'等候来料')+' · 面粉 '+v.flour+' 袋'
      }
    }
  }
}))
const furrows:Landmark[]=fields.flatMap((f,k)=>Array.from({length:f.rows},(_,row)=>{
  const id=k*4+row
  return {
    name:['小麦','甘蓝','南瓜'][k]+' · 第'+(row+1)+'垄',plot:fieldPlots[k],
    bounds:[f.x-8,f.y+row*TILE-8,f.cols*TILE,16] as Bounds,
    describe(v:Village){
      const r=v.rows[id]
      const stage=!r.stage?'空垄':r.stage===5?'成熟':(r.wet?'湿土':'待浇水')+' '+r.stage+'/5'
      const farmer=v.team.find(w=>w.job?.key==='row'+id)
      if(!farmer)return stage
      const working=farmer.path.length?'在路上':r.stage===5?'在收割':r.stage===0?'在播种':'在浇水'
      return stage+' · '+farmer.name+working
    }
  }
}))
const groves:Landmark[]=timber.map(([x,y],i)=>({
  name:'采材林',bounds:[x-12,y-30,24,32],
  describe:v=>v.branchReady[i]>v.clock?'新枝生长中':v.team.some(w=>w.job?.kind==='prune'&&w.job.id===i)?'有人正在采材':'可以修枝'
}))

export const landmarks:Landmark[]=[
  ...furrows,
  ...east.map((plot,index):Landmark=>{
    const {site:[x,y],radius}=land[plot]
    return {plot,name:land[plot].name,bounds:[x-radius,y-52,2*radius,58],describe:v=>{
      const w=v.team.find(w=>w.order===index||w.job?.key==='shop'+index)
      if(w)return w.name+' · '+(w.job?.title??'准备交货')
      const d=v.built.find(d=>d.plot===plot)?.design
      if(d==='bakery'&&v.coop.rack)return v.coop.rack+'送到的面粉正在炉前等候'
      if(d==='bakery')return '已烤 '+v.pantry.baked+' 份 · 磨坊留粉 '+v.pantry.flour
      if(d==='forge')return '修整 '+v.pantry.repaired+' 批 · 工具余 '+v.pantry.tools+' 次'
      return (d==='apiary'?'蜂蜜 '+v.pantry.honey:'苹果 '+v.pantry.apples)+(v.readyAt[index]>v.clock?' · 等待采收':' · 可以采收')
    }}
  }),
  {name:'河畔鱼摊',plot:'market',bounds:[stall.x-22,stall.y-24,44,28],describe:v=>'鲜鱼 '+shore(v,'fish')+' 尾 · 已上架 '+v.marketFish+' 尾'},
  {name:'溪湾钓台',plot:'pier',bounds:[166,189,36,27],describe:v=>!v.trading?'已交鱼 '+v.caught+' 尾':
    (v.ship.phase==='moored'?'已装 '+v.ship.hold.length+'/3':v.ship.phase==='approach'?'商船进村':v.ship.phase==='leaving'?'满载离港':'正在备货')+' · 送出 '+v.ship.voyages+' 船'},
  {name:'羊圈',plot:'meadow',bounds:[12,206,69,82],describe:v=>(v.clock<v.fedUntil?'已投喂':'等候草料')+' · 羊毛 '+shore(v,'wool')+' 包'},
  {name:'木桥',plot:'crossing',bounds:[bridge.x-bridge.span/2,157,bridge.span,22],describe:v=>'两岸通行 · 累计送达 '+v.delivered+' 箱'},
  {name:'水井',plot:'brook',bounds:[well[0]-17,well[1]-23,34,26],describe:v=>{
    const farmers=v.team.filter(w=>w.role==='农人')
    const water=farmers.reduce((total,w)=>total+w.water,0)
    return '农人储水 '+water+'/'+farmers.length*(v.renewal.built.well?3:2)+' · 可灌 '+water+' 垄'
  }},
  {name:'东岸货栈',plot:'brook',bounds:[270,110,20,36],describe:v=>'待运 '+v.stock.length+' 箱'+(v.stock.length?' · 下一箱'+v.stock[0]:'')},
  ...homes,...groves,
  {name:'林间营火',bounds:[274,89,61,36],describe:v=>'已存木料 '+v.wood+' 捆'}
]
function contains([x,y,w,h]:Bounds,a:number,b:number){
  return a>=x&&a<x+w&&b>=y&&b<y+h
}
export function landmarkAt(v:Village,x:number,y:number){
  return landmarks.find(l=>(l.plot?v.has(l.plot):l.name!=='林间营火'||!v.has('camp')&&!(v.site?.plot==='camp'&&v.site.stage>=2))&&contains(l.bounds,x,y))
}
export function label(v:Village,l:Landmark){
  let detail=l.describe(v)
  const e=v.incident
  if(e){
    const damage=e.damage.find(d=>contains(l.bounds,...places[d.id].point))
    const next=forecast(e)
    if(damage)detail=damage.heat?'扑灭还需 '+damage.heat+' 桶水':'烧损待修复'
    else if(next>=0&&contains(l.bounds,...places[next].point))detail='下一轮可能波及'
    else if(l.name!=='木桥')detail='警报期间暂停作业'
  }
  let name=l.name
  if(l.plot&&east.includes(l.plot))name=designs[v.built.find(b=>b.plot===l.plot)!.design].name
  if(v.owns('granary')&&name==='林间木屋')name=designs.granary.name
  if(v.owns('carrot'))name=name.replace('菜园农舍','萝卜农舍')
  if(l.plot==='terrace')name=name.replace('甘蓝',v.crops[1])
  return name+'　'+detail+'　×'
}
export function highlight(c:Pen,l:Landmark,t:number){
  const [x,y,w,h]=l.bounds
  const n=Math.round(1+Math.sin(t*4))
  for(const a of [-1,1])for(const b of [-1,1]){
    const u=x+(a>0?w:0)+a*n,r=y+(b>0?h:0)+b*n
    pixel(c,'#69462b',u-(a>0?6:1),r-1,8,3)
    pixel(c,'#69462b',u-1,r-(b>0?5:1),3,7)
    pixel(c,'#ffe887',u-(a>0?5:0),r,6)
    pixel(c,'#ffe887',u,r-(b>0?4:0),1,5)
  }
}
