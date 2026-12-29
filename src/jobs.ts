import {provision} from './livelihood'
import {fields} from './world'
import {east,land} from './growth'
import {node,xy,distance} from './navigation'
import {fit,interested} from './traits'
import {hashSeed,SeededRng} from './rng'
import {cupboard,flourStore,needs,pollinationTicks,rackStop,remember,rowStops,type WorkNeed} from './cooperation'
import type {Village,Worker,Job,Kind} from './village'
export {cupboard,flourStore,groves,pools,rowStops} from './cooperation'

export const newPantry=()=>({flour:0,apples:0,honey:0,rations:0,tools:0,baked:0,repaired:0,meals:0})
export type WorkshopJob='collect'|'dropFlour'|'pick'|'honey'|'bake'|'forge'|'pantry'

export function openings(v:Village,w:Worker,board:readonly WorkNeed[]=needs(v)){
  const list:Job[]=[]
  const rng=new SeededRng(hashSeed(v.seed+'/'+w.name+'/'+w.finished))
  const offer=(kind:Kind,target:number,title:string,duration:number,priority=0,id=0,left=false,key=kind+id,assist=false,reason?:string)=>{
    const travel=distance(w.pos,target)*(w.traits.includes('健步')?0.7:1)
    const bonus=fit(w,kind,assist)+rng.int(-3,3)
    const trait=assist&&w.traits.includes('热心肠')?'热心肠':interested(w,kind)
    if(reason&&trait)reason+=' · '+trait
    list.push({kind,target,title,duration,priority:priority+bonus-travel,id,left,key,assist,reason})
  }
  const farmer=w.role==='农人',carrier=w.role==='搬运工',keeper=w.role==='护林员'
  const gardener=w.role==='园丁',artisan=w.role==='匠人',eastWorker=gardener||artisan
  // A load always determines its destination, even if a different trade
  // collected it or an alarm interrupted the trip.
  if(w.cargo){
    if(w.cargo==='木料')offer('stack',v.woodStore,v.has('camp')?'木料归堆':'临时堆放木料',4)
    else if(w.cargo==='草料')offer('feed',node(96,240),'投喂羊群',7,0,0,true)
    else if(w.cargo==='鲜鱼'){
      if(v.has('market'))offer('land',node(160,216),'鲜鱼上架',v.renewal.built.net?3:6,1,1,true)
      else offer('land',node(120,144),'渔获入仓',5,0,0,true)
    }else if(w.cargo==='面粉袋'){
      const id=w.order!,plot=east[id]
      offer('dropFlour',rackStop(plot),'送面粉到炉前',5,100,id,plot==='clearing','shop'+id,!artisan&&!carrier,
        '磨坊已领一袋，送到'+land[plot].name+'再交接')
    }else if(w.cargo==='柴火'){
      const id=w.order!
      offer('forge',node(...land[east[id]].stand),'生火修农具',22,100,id,false,'shop'+id)
    }else if(['苹果','蜂蜜','面包','农具'].includes(w.cargo)){
      offer('pantry',cupboard,'送'+w.cargo+'到书屋',6,60,w.order!,false,'cupboard')
    }else if(w.cargo!=='建材'){
      if(w.westbound)for(const x of [88,72])offer('deliver',node(x,144),'送'+w.cargo+'到西岸',5,x===88?8:0,0,false,'deliver')
      else if(v.has('hill')&&w.cargo==='小麦')offer('mill',flourStore,'磨坊磨粉',11)
      else for(const x of [296,264])offer('store',node(x,144),w.cargo+'入库',4,0,0,x>280)
    }
    return list
  }
  const urgentWood=v.wood<1&&v.work!=='idle'
  const helps=w.traits.includes('热心肠')
  const nearby=xy(w.pos)[0]>184&&xy(w.pos)[0]<560
  const tendsRows=farmer||v.has('brook')&&(keeper||carrier||helps&&!eastWorker)
  const water=v.life.stock.water
  if(v.life.day&&v.has('brook')&&v.work==='idle'&&(farmer||keeper||carrier)&&water<v.team.length*2)
    offer('fill',node(360,152),'为村里备饮水',7,water<v.team.length?105:62,0,false,'drinkingWater',!farmer,
      '村仓还剩 '+water+' 份饮水，先备足两天')
  else if(tendsRows&&!w.water&&(farmer||helps))offer('fill',node(360,152),'井边取水',7,farmer?80:0)
  for(const n of board){
    const {kind,key,id,target,title,priority,reason}=n
    switch(kind){
      case 'sow':case 'harvest':case 'water':{
        if(!tendsRows||kind==='water'&&!w.water)break
        const wait=v.rows[id].waiting
        if(!farmer&&(wait<(helps?42:90)||urgentWood||kind==='harvest'&&!helps))break
        const base=farmer?priority:Math.min(58,wait*.24)-28+(kind==='sow'?16:0)
        for(const stop of rowStops(id))offer(kind,stop,title,kind==='water'?8:10,base,id,
          xy(stop)[0]>fields[Math.floor(id/4)].x,key,!farmer,farmer?reason:'田里积了活，搭把手')
        break
      }
      case 'load':
        if(carrier||!eastWorker&&nearby&&v.stock.length>=(helps?5:12)&&!urgentWood)
          offer(kind,target,title,4,priority-(carrier?0:60),id,false,key,!carrier,reason)
        break
      case 'cut':case 'hay':case 'shear':
        if(w.role==='牧人')offer(kind,target,title,kind==='cut'?20:kind==='hay'?5:8,priority,id,kind==='shear',key,false,reason)
        break
      case 'fish':
        if(w.role==='渔夫')offer(kind,target,title,24,priority,id,false,key,false,reason)
        break
      case 'prune':
        if(!eastWorker&&(keeper||urgentWood||w.traits.includes('爱林人')&&v.wood<3))
          offer(kind,target,title,12,priority-(urgentWood||keeper?0:36),id,id===2,key,!keeper,reason)
        break
      case 'honey':case 'pick':
        if(eastWorker)offer(kind,target,title,16,priority-(gardener?0:35),id,false,key,!gardener,reason)
        break
      case 'bake':
        if(eastWorker)offer(kind,target,title,18,priority-(artisan?0:42),id,false,key,!artisan,reason)
        break
      case 'collect':{
        if(target!==flourStore){
          if(eastWorker)offer(kind,target,title,5,priority-(artisan?0:35),id,false,key,!artisan,reason)
          break
        }
        // Bakehouse pickup. Do not send the only farmer away at harvest, the
        // bridge carrier when a vessel is due, or the forester during a build.
        let cost=0,why=reason
        const far=east[id]==='lake'
        if(far&&!eastWorker)cost+=15
        if(farmer){
          if(!v.has('terrace')||board.some(b=>b.kind==='harvest'&&v.rows[b.id].waiting>40))break
          cost+=board.some(b=>b.kind==='harvest')?40:15
          why='两位农人轮值，帮面包坊领粉'
        }else if(carrier){
          if(v.stock.length||v.trading&&v.ship.phase!=='waiting'||v.has('meadow')&&!v.hay)break
          why='东仓没有积货，腾手替工坊送粉'
        }else if(keeper){
          if(v.site||v.wood<3)break
          cost+=20
          why='木场有余料，替工坊跑一趟'
        }else if(gardener){
          if(board.some(b=>b.kind==='pick'||b.kind==='honey'))cost+=55
        }else if(!artisan)break
        offer(kind,target,title,5,priority-cost,id,false,key,!artisan&&!carrier,why)
        break
      }
    }
  }
  if(eastWorker&&!list.length)offer('rest',node(816,176),'书屋旁歇脚',10)
  if(w.role==='牧人'&&v.fedUntil-v.clock>17)offer('rest',node(104,248),'看护羊群',5,80)
  if(carrier&&!v.stock.length&&w.pos!==node(240,160))offer('rest',node(240,160),'桥头候货',4,-35)
  return list.sort((a,b)=>b.priority-a.priority)
}

export function finishWorkshop(v:Village,w:Worker,j:Job){
  const p=v.pantry,c=v.coop
  switch(j.kind){
    case 'collect':{
      const bake=v.built.some(d=>d.plot===east[j.id]&&d.design==='bakery')
      if(bake?p.flour<1||c.rack:v.wood<=(v.site?2:1))return false
      if(bake)p.flour--;else v.wood--
      w.cargo=bake?'面粉袋':'柴火';w.order=j.id
      break
    }
    case 'dropFlour':
      if(c.rack||w.cargo!=='面粉袋'||w.order!==j.id)return false
      c.rack=w.name;c.carried++
      w.cargo='';delete w.order
      remember(v,w.name+'从磨坊送来一袋粉，放在炉前')
      break
    case 'pick':case 'honey':case 'bake':case 'forge':{
      const fruit=j.kind==='pick'
      if(j.kind==='bake'){
        // A v3 snapshot may already have a baker walking straight to the
        // oven with a sack. Complete that trip without charging the mill twice.
        const direct=w.cargo==='面粉袋'
        if(!direct&&!c.rack)return false
        if(direct)c.carried++
        else if(c.rack!==w.name){
          c.handovers++
          remember(v,w.name+'用'+c.rack+'送来的面粉烤好一炉面包')
        }
        c.rack='';c.batches++
        w.batch=2
        if(p.honey>0){p.honey--;w.batch++}
        if(p.apples>0){p.apples--;w.batch++}
      }
      const cool=fruit?pollinationTicks(east[j.id],v.built.find(d=>d.design==='apiary')?.plot):j.kind==='honey'?104:64
      v.readyAt[j.id]=v.clock+cool
      w.order=j.id
      w.cargo=fruit?'苹果':j.kind==='honey'?'蜂蜜':j.kind==='bake'?'面包':'农具'
      break
    }
    case 'pantry':
      if(w.cargo==='苹果'){p.apples=Math.min(16,p.apples+1);provision(v,'orchard')}
      if(w.cargo==='蜂蜜')p.honey=Math.min(16,p.honey+1)
      if(w.cargo==='农具'){p.repaired++;p.tools=Math.min(36,p.tools+14)}
      else{
        if(w.cargo==='面包')p.baked+=w.batch!
        p.rations=Math.min(30,p.rations+(w.batch??1))
      }
      delete w.order;delete w.batch;w.cargo=''
      break
  }
  return true
}
