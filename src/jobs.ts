import {fields,TILE,type Point} from './world'
import {fieldPlots,east,land,designs} from './growth'
import {node,xy,distance,open} from './navigation'
import {fit} from './traits'
import {hashSeed,SeededRng} from './rng'
import type {Village,Worker,Job,Kind} from './village'

export const pools:Point[]=[[176,208],[176,224],[160,248]]
export const groves:Point[]=[[456,136],[568,136],[248,136]]
export const rowStops=(i:number)=>{
  const f=fields[Math.floor(i/4)],y=f.y+i%4*TILE
  return [node(f.x-TILE,y),node(f.x+f.cols*TILE,y)].filter(open)
}
export const cupboard=node(760,160)
export const newPantry=()=>({flour:0,apples:0,honey:0,rations:0,tools:0,baked:0,repaired:0,meals:0})
export type WorkshopJob='collect'|'pick'|'honey'|'bake'|'forge'|'pantry'

export function openings(v:Village,w:Worker){
  const list:Job[]=[]
  const rng=new SeededRng(hashSeed(v.seed+'/'+w.name+'/'+w.finished))
  const offer=(kind:Kind,target:number,title:string,duration:number,priority=0,id=0,left=false,key=kind+id,assist=false)=>{
    const travel=distance(w.pos,target)*(w.traits.includes('健步')?0.7:1)
    const bonus=fit(w,kind,assist)+rng.int(-3,3)
    list.push({kind,target,title,duration,priority:priority+bonus-travel,id,left,key,assist})
  }
  const farmer=w.role==='农人',carrier=w.role==='搬运工',keeper=w.role==='护林员'
  const eastWorker=w.role==='园丁'||w.role==='匠人'
  const crops=v.crops
  // A load always determines its destination, even if a different trade
  // collected it or an alarm interrupted the trip.
  if(w.cargo){
    if(w.cargo==='木料')offer('stack',v.woodStore,v.has('camp')?'木料归堆':'临时堆放木料',4)
    else if(w.cargo==='草料')offer('feed',node(96,240),'投喂羊群',7,0,0,true)
    else if(w.cargo==='鲜鱼'){
      if(v.has('market'))offer('land',node(160,216),'鲜鱼上架',6,1,1,true)
      else offer('land',node(120,144),'渔获入仓',5,0,0,true)
    }else if(w.cargo==='面粉袋'||w.cargo==='柴火'){
      const id=w.order!,bake=w.cargo==='面粉袋'
      offer(bake?'bake':'forge',node(...land[east[id]].stand),bake?'揉面烤面包':'生火修农具',bake?18:22,100,id,false,'shop'+id)
    }else if(['苹果','蜂蜜','面包','农具'].includes(w.cargo)){
      offer('pantry',cupboard,'送'+w.cargo+'到书屋',6,60,w.order!,false,'cupboard')
    }else if(w.cargo!=='建材'){
      if(w.westbound)for(const x of [88,72])offer('deliver',node(x,144),'送'+w.cargo+'到西岸',5,x===88?8:0,0,false,'deliver')
      else if(v.has('hill')&&w.cargo==='小麦')offer('mill',node(536,152),'磨坊磨粉',11)
      else for(const x of [296,264])offer('store',node(x,144),w.cargo+'入库',4,0,0,x>280)
    }
    return list
  }
  if(eastWorker){
    for(const [id,plot] of east.entries()){
      const deed=v.built.find(d=>d.plot===plot)
      if(!deed||v.readyAt[id]>v.clock||v.team.some(t=>t.order===id))continue
      const {design}=deed
      const key='shop'+id
      const food=design==='orchard'||design==='apiary'
      const assist=food?w.role!=='园丁':w.role!=='匠人'
      const urgency=Math.min(130,(v.clock-v.readyAt[id])*.48)+(assist?0:35)
      if(food){
        const apple=design==='orchard'
        offer(apple?'pick':'honey',node(...land[plot].stand),apple?'采摘苹果':'花田取蜜',16,urgency,id,false,key,assist)
      }else{
        const bake=design==='bakery'
        // A construction crew has first call on the last bundle.
        if(bake?v.pantry.flour<1:v.wood<=(v.site?2:1))continue
        offer('collect',bake?node(536,152):v.woodStore,designs[design].name+(bake?'领粉':'取柴'),5,urgency,id,false,key,assist)
      }
    }
    if(!list.length)offer('rest',node(816,176),'书屋旁歇脚',10)
    return list.sort((a,b)=>b.priority-a.priority)
  }
  const urgentWood=v.wood<1&&v.work!=='idle'
  const helps=w.traits.includes('热心肠')
  // Specialists prefer their own work, but a queue, a weather change or a
  // neighbour's shortage can make another trade worth crossing the road for.
  if(farmer||v.has('brook')&&(keeper||carrier||helps)){
    if(!w.water&&(farmer||helps))offer('fill',node(360,152),'井边取水',7,farmer?80:0)
    v.rows.forEach((r,i)=>{
      const f=Math.floor(i/4)
      if(r.wet||!v.has(fieldPlots[f]))return
      const kind=r.stage===5?'harvest':r.stage===0?'sow':'water'
      if(kind==='water'&&!w.water)return
      if(!farmer&&(r.waiting<(helps?42:90)||urgentWood||kind==='harvest'&&!helps))return
      const name=crops[f]+' · 第'+(i%4+1)+'垄'
      for(const target of rowStops(i)){
        const base=farmer?r.waiting*.6:Math.min(58,r.waiting*.24)-28
        offer(kind,target,({water:'浇灌',harvest:'收割',sow:'播种'})[kind]+name,
          kind==='water'?8:10,base+(kind==='sow'?16:0),i,xy(target)[0]>fields[f].x,'row'+i,!farmer)
      }
    })
  }
  const inTransit=v.team.some(p=>p.westbound)
  const nearby=xy(w.pos)[0]>184&&xy(w.pos)[0]<560
  if(v.connected&&!inTransit&&(carrier||nearby&&v.stock.length>=(helps?5:12)&&!urgentWood)){
    if(v.stock.length)offer('load',node(264,144),'装运'+v.stock[0],4,
      (carrier?70:10)+(v.has('meadow')&&!v.hay?28:0)+v.stock.length,0,false,'load',!carrier)
    else if(carrier&&w.pos!==node(240,160))offer('rest',node(240,160),'桥头候货',4,-35)
  }
  if(w.role==='牧人'){
    if(!v.fedUntil){
      if(v.hay)offer('hay',node(80,152),'西仓取草料',5,80)
      else offer('cut',node(88,192),'西仓缺料 · 河边割草',20,68)
    }else if(v.fedUntil-v.clock<=17)offer('shear',node(96,264),'收集羊毛',8,115,0,true)
    else offer('rest',node(104,248),'看护羊群',5,80)
  }
  if(w.role==='渔夫')v.fishReady.forEach((when,i)=>{
    if(v.ship.phase==='moored'&&i<2)return
    if(when<=v.clock)offer('fish',node(...pools[i]),'河湾垂钓',24,40+(v.clock-when)*.4,i)
  })
  if(keeper||urgentWood&&v.wood<1||w.traits.includes('爱林人')&&v.wood<3){
    v.branchReady.forEach((when,i)=>{
      if(when<=v.clock)offer('prune',node(...groves[i]),'修枝取材',12,
        (urgentWood?185:keeper?28:-8)+(v.clock-when)*.6,i,i===2,'tree'+i,!keeper)
    })
  }
  return list.sort((a,b)=>b.priority-a.priority)
}

export function finishWorkshop(v:Village,w:Worker,j:Job){
  const p=v.pantry
  switch(j.kind){
    case 'collect':{
      const bake=v.built.some(d=>d.plot===east[j.id]&&d.design==='bakery')
      if(bake?p.flour<1:v.wood<=(v.site?2:1))return
      if(bake)p.flour--;else v.wood--
      w.cargo=bake?'面粉袋':'柴火';w.order=j.id
      break
    }
    case 'pick':case 'honey':case 'bake':case 'forge':{
      const fruit=j.kind==='pick'
      const cooldown=fruit?(v.owns('apiary')?74:124):j.kind==='honey'?104:64
      v.readyAt[j.id]=v.clock+cooldown
      w.order=j.id
      w.cargo=fruit?'苹果':j.kind==='honey'?'蜂蜜':j.kind==='bake'?'面包':'农具'
      if(j.kind==='bake'){
        w.batch=2
        if(p.honey>0){p.honey--;w.batch++}
        if(p.apples>0){p.apples--;w.batch++}
      }
      break
    }
    case 'pantry':
      if(w.cargo==='苹果')p.apples=Math.min(16,p.apples+1)
      if(w.cargo==='蜂蜜')p.honey=Math.min(16,p.honey+1)
      if(w.cargo==='农具'){p.repaired++;p.tools=Math.min(36,p.tools+14)}
      else{
        if(w.cargo==='面包')p.baked+=w.batch!
        p.rations=Math.min(30,p.rations+(w.batch??1))
      }
      delete w.order;delete w.batch;w.cargo=''
      break
  }
}
