import type {Village} from './village'
import {extensionStart,valleyStart} from './frontier'
import {dispatch,isShipment} from './supply12'
import {lotKind,type ValleyKind} from './facilities'
import {plots,type Design} from './growth'
import {benefit,deposit,supplies,withdraw} from './inventory'
import {cropYield,pollinationBonus} from './affinity10'
import {receiveFodder} from './economy'
import {observeNeed} from './renewal'
import {shore} from './trade'
import {tradeShift} from './routes13'
import type {Roster} from './labor-shift'
import {levelOf,useWorkshop,workshop} from './industry11'
import {demand,seasonalYield} from './seasons11'

function workplace(v:Village,signal:'nursery'|'repair'|'caravan'|'guest'){
  const i=v.expansion.lots.findIndex(l=>l.phase===4&&l.signal===signal)
  return i<0?-1:extensionStart+i
}
export function sites(v:Village,kind:ValleyKind){
  const ids=v.valley.lots.filter(l=>l.kind===kind&&l.stage===4).map(l=>valleyStart+l.plot)
  v.expansion.lots.forEach((l,i)=>{if(l.phase===4&&!isShipment(l.signal)&&lotKind(l)===kind)ids.push(extensionStart+i)})
  return ids
}
function site(v:Village,kind:Design){
  const plot=v.built.find(l=>l.design===kind)?.plot
  if(plot!==undefined)return plots.indexOf(plot)
  if(!v.civic?.free?.active)return -1
  const i=v.expansion.lots.findIndex(l=>l.phase===4&&!isShipment(l.signal)&&lotKind(l)===kind)
  return i<0?-1:extensionStart+i
}

export function gather(s:Roster,urgent:boolean){
  const v=s.v,n=v.team.length,need=demand(v)
  const pools=sites(v,'cistern')
  if(v.has('brook'))pools.unshift(1)
  const {food,water,waterCap}=supplies(v),free=v.civic.free?.active
  const incoming=free?v.districts[1].cargo:0
  const threshold=urgent?need.water:Math.min(Math.max(need.water,waterCap-incoming),free||v.completeTown?3*need.water+2:2*need.water)
  const spring=workshop(v,'spring')
  if(spring&&pools.includes(spring.id))pools.sort((a,b)=>Number(b===spring.id)-Number(a===spring.id))
  const size=v.renewal.built.well?8:6
  const trips=pools.length||free?Math.max(1,Math.ceil((threshold-water)/(pools.length?size:3))):1
  if(water<threshold){
    for(let i=0;i<trips;i++){
      if(free&&v.life.stock.water>=threshold)break
      const from=pools.length?pools[i%pools.length]:-1
      const trip=s.book({from,to:-1,role:'农人',kind:'fill',task:from===-1?'营地取泉水':'提水入仓',cargo:'饮水',minutes:from===-1?(free?80:52):67})
      if(!trip)break
      const add=levelOf(v,from,'spring')
      const amount=from===-1?3:size+add
      deposit(v,'water',free&&!urgent?Math.min(amount,waterCap-incoming-v.life.stock.water):amount)
      if(add)useWorkshop(v,from,'spring')
      if(v.renewal.built.well&&(!free||from>=0))v.renewal.built.well.uses++
      else if(from===1)observeNeed(v,'well',v.team.find(w=>w.name===trip.name)!)
    }
  }
  if(free){
    // Keep the first households alive even if they choose a craft before
    // farming. Gathering burns scarce time. The forest cannot substitute
    // for an entire winter's output once the village has grown.
    const next=demand(v,n+1)
    const target=urgent?need.food:Math.min(need.food+next.food+1,food+harvestRoom(v))
    const taken=v.civic.orders.filter(o=>o.task==='采集营地野果').length
    const limit=Math.max(2,Math.ceil(n/3))-taken
    for(let i=0;i<limit&&food+3*i<target;i++){
      if(!s.book({to:-1,role:'护林员',kind:'pick',task:'采集营地野果',cargo:'野果',minutes:85}))break
      if(!storeHarvest(v,'fruit',3))break
    }
    return
  }
  if((urgent||!v.has('brook'))&&food<(urgent?need.food:2*n)&&s.book({to:-1,role:'护林员',kind:'pick',task:'采集营地野果',cargo:'野果',minutes:50}))deposit(v,'fruit',3)
}

// Share the warehouse with trucks which have already left a depot. Without
// a reservation, daily local harvests could fill all empty shelves before
// unloading, starving the forest and snow routes indefinitely. Emergency
// gathering and supper retain priority. No stock is credited in advance.
function harvestRoom(v:Village){
  const {foodCap,food}=supplies(v)
  const onRoad=v.districts[0].cargo+v.districts[2].cargo
  return Math.max(0,Math.max(demand(v).food,foodCap-onRoad)-food)
}
function storeHarvest(v:Village,k:'grain'|'fruit'|'fish',n:number){
  return deposit(v,k,Math.min(n,harvestRoom(v)))
}
function harvest(s:Roster){
  const v=s.v
  const fields:number[]=[]
  if(v.has('brook'))fields.push(1)
  if(v.has('terrace'))fields.push(2)
  if(v.has('hill'))fields.push(5)
  fields.push(...sites(v,'garden'))
  const reservoirs=sites(v,'cistern')
  if(v.has('brook'))reservoirs.push(1)
  const greenhouse=workshop(v,'glass')
  if(greenhouse)fields.sort((a,b)=>Number(b===greenhouse.id)-Number(a===greenhouse.id))
  const free=v.civic.free?.active
  const storage=[-1,...sites(v,'granary')]
  if(free&&v.owns('granary'))storage.push(0)
  if(free&&v.connected)storage.push(3)
  const rain=v.climate?.weather==='雨',early=v.climate?.season==='冬'
  const nursery=workplace(v,'nursery')
  if(early&&nursery>=0)fields.sort((a,b)=>Number(b===nursery)-Number(a===nursery))
  // Same work order covers irrigation, tending and gathering. The water
  // journey uses real paths. Rain waives the trip but never the farm labour.
  for(const field of fields){
    if(harvestRoom(v)===0){
      if(v.stock.length>=v.capacity||free&&!v.connected)break
      if(field>=valleyStart)continue
    }
    const start=rain?field:s.nearest(field,reservoirs)
    const kind=field===1?'小麦':field===2?v.crops[1]:field===5?'南瓜':'蔬菜'
    const job=s.book({from:start,to:field,role:'农人',kind:'harvest',task:(rain?'雨后收获':'灌溉收获')+kind,
      cargo:rain?'':'灌溉水',minutes:(early?214:177)+(free&&!rain&&start===-1?35:0)})
    if(!job)continue
    v.harvested++
    const item=field>=valleyStart?'fruit':'grain'
    const bonus=levelOf(v,field,'glass')
    const harvest=seasonalYield(v,field,cropYield(field,early))+(early&&field===nursery?2:0)
    const accepted=storeHarvest(v,item,harvest+bonus+(bonus&&early?1:0))
    if(early&&field===nursery&&accepted>0)benefit(v,0)
    if(accepted>harvest)useWorkshop(v,field,'glass')
    if(field===2){
      const trend=v.trends
      trend.harvests++
      if(v.has('meadow')&&trend.harvests%4===0){
        const next=v.hay<3?'胡萝卜':v.hay>=9?'甘蓝':kind
        if(next!==kind){trend.crop=next as '胡萝卜'|'甘蓝';trend.rotations++;v.civic.events.push('根据西仓草料改种'+next)}
      }
    }
    const to=s.nearest(field,storage)
    if(to!==field&&s.book({from:field,to,role:'搬运工',kind:'store',task:'运回'+kind,cargo:kind,minutes:44,notBefore:job.finish})){
      // The field retains the ordinary share. Packing adds the last basket.
      storeHarvest(v,item,1)
      if((field<valleyStart||free&&v.connected)&&v.stock.length<v.capacity)v.stock.push(kind)
    }
  }
  const orchard=site(v,'orchard'),apiary=site(v,'apiary')
  if(orchard>=0&&(v.pantry.apples<16||supplies(v).food<3*v.team.length)&&s.book({from:orchard,to:-1,role:'园丁',kind:'pick',task:'采摘苹果送仓',cargo:'苹果',minutes:116})){
    const harvest=Math.round(4*(1+pollinationBonus(v)))
    const reserve=Number(v.pantry.apples<16)
    v.pantry.apples+=reserve
    const fruit=storeHarvest(v,'fruit',harvest-reserve)
    // An orchard can supply an agricultural shipment without a wheat plot.
    // Only a spare basket, after local food needs, may go into transit.
    if(free&&v.connected&&fruit&&v.stock.length<v.capacity&&supplies(v).food>2*demand(v).food){
      withdraw(v,'fruit',1);v.stock.push('苹果')
    }
  }
  if(apiary>=0&&v.pantry.honey<16&&s.book({from:apiary,to:-1,role:'园丁',kind:'honey',task:'收蜜送仓',cargo:'蜂蜜',minutes:98}))v.pantry.honey++
}

// Shelf stock is available from the start of a shift. New grain, fruit,
// crates and market consignments wait until the next shift. For direct
// transfers the next worker must wait for the precise end of the prior job.
function shelves(v:Village){
  return {grain:v.life.stock.grain,fruit:v.life.stock.fruit,apples:v.pantry.apples,honey:v.pantry.honey,crates:v.stock.length,rations:v.pantry.rations}
}
function craft(s:Roster,stock:ReturnType<typeof shelves>,woodReady:number){
  const v=s.v,p=v.pantry,c=v.civic
  const hearth=workshop(v,'hearth'),oven=workshop(v,'oven')
  const bakery=oven?.id??site(v,'bakery'),mills=sites(v,'mill')
  if(v.has('hill'))mills.push(5)
  const forge=site(v,'forge'),pit=hearth?.id??(forge>=0?forge:v.has('hill')?5:-1)
  const free=c.free?.active
  const handmill=free&&bakery>=0&&!mills.length
  const mill=handmill?bakery:s.nearest(bakery,mills)
  const campOven=free&&bakery<0&&mill>=0
  // Goods are available at the village warehouse only after a truck signs
  // in. A basic hearth can provide a small batch if the grove chose a bakery.
  let ingotReady=0,flourReady=0,rackReady=0
  if(c.ore>=2&&v.wood>=1&&c.ingots<4){
    const fire=s.book({notBefore:woodReady,from:-1,to:pit,role:'匠人',kind:'forge',task:forge>=0?'冶炼铁锭':'营地小炉冶炼',minutes:(forge>=0?98:158)-15*(hearth?.level??0),cargo:'矿石与木料'})
    if(fire){
      if(!c.ingots)ingotReady=fire.finish
      c.ore-=2;v.wood--;c.ingots++
      if(hearth)useWorkshop(v,pit,'hearth')
      c.events.push('消耗 2 矿石和 1 木料，冶成 1 铁锭')
    }
  }
  if(c.ingots>0&&p.tools<=24){
    const shop=workplace(v,'repair'),base=forge>=0?118:163
    const job=s.book({from:pit,to:shop,role:'匠人',kind:'forge',notBefore:ingotReady,
      task:shop>=0?'水力修造工具':'锻造工具送仓',cargo:shop>=0?'铁锭':'工具',minutes:base-(shop>=0?25:0)})
    if(job){
      const uses=(forge>=0?12:5)+2*(hearth?.level??0)+(shop>=0?2:0)
      if(shop>=0)benefit(v,1)
      if(hearth)useWorkshop(v,pit,'hearth')
      c.ingots--;p.tools+=uses;p.repaired++
      c.events.push('交付工具，可再使用 '+uses+' 次')
    }
  }
  if((mills.length||handmill)&&stock.grain>0&&v.life.stock.grain>1&&supplies(v).food>=demand(v).food+1&&p.flour<24){
    const from=s.nearest(mill,[-1,...sites(v,'granary'),...(free&&v.owns('granary')?[0]:[]),...(free&&v.connected?[3]:[])])
    const job=s.book({from,to:mill,role:'匠人',kind:'mill',task:handmill?'烤坊手磨谷物':'领谷磨粉',cargo:'谷物',minutes:handmill?174:105})
    if(job){
      if(!p.flour)flourReady=job.finish
      withdraw(v,'grain',1);p.flour++;v.flour++
    }
  }
  if(!v.coop.rack&&(bakery>=0||campOven)&&p.flour&&p.rations<=26){
    const trip=s.book({from:mill,to:bakery,role:'搬运工',kind:'collect',notBefore:flourReady,task:'送粉到炉前',cargo:'面粉',minutes:36})
    if(trip){
      rackReady=trip.finish;p.flour--;v.coop.carried++;v.coop.rack=trip.name
    }
  }
  if((bakery>=0||campOven)&&v.coop.rack&&p.rations<=26){
    const batch=s.book({from:bakery,to:-1,role:'匠人',kind:'bake',notBefore:rackReady,task:campOven?'营地炉火烤饼':'烘焙面包送仓',cargo:'面包',minutes:campOven?179:119})
    if(batch){
      let count=(campOven?1:2)+(oven?.level??0)
      if(oven)useWorkshop(v,bakery,'oven')
      if(stock.apples){p.apples--;count++}
      if(stock.honey){p.honey--;count++}
      if(v.coop.rack!==batch.name)v.coop.handovers++
      v.coop.rack='';v.coop.batches++
      p.baked+=count;p.rations+=count
    }
  }
  const dryer=workshop(v,'fruit')
  if(dryer&&stock.fruit>0&&s.onHand('fruit')&&supplies(v).food>demand(v).food+1&&p.rations<=24&&
    s.book({from:-1,to:dryer.id,role:'园丁',kind:'pick',task:'晾晒果脯',cargo:'鲜果',minutes:102})){
    withdraw(v,'fruit',1);p.rations+=1+dryer.level
    useWorkshop(v,dryer.id,'fruit')
  }
}

function river(s:Roster,stock:ReturnType<typeof shelves>){
  const v=s.v
  const free=v.civic.free?.active
  const market=v.has('market')?7:free&&v.has('pier')?s.nearest(6,sites(v,'market')):-1
  const manifest=['produce','fish','wool'] as const
  const offered=manifest.filter(tag=>v.ship.hold.includes(tag)||shore(v,tag)>0)
  const load=free?2:3
  const ready=offered.length>=load
  let hayReady=0
  if(v.connected&&stock.crates){
    const cart=s.book({from:-1,to:3,role:'搬运工',kind:'deliver',task:'送农货到西仓',cargo:v.stock[0],minutes:50})
    if(cart){
      if(!v.hay)hayReady=cart.finish
      receiveFodder(v,v.stock.shift()!)
      v.delivered++
    }
  }
  if(v.has('meadow')&&(!free||v.connected)){
    if(!v.hay){
      const job=s.book({to:3,role:'牧人',kind:'cut',task:'河边割草',cargo:'草料',minutes:91})
      if(job){hayReady=job.finish;v.hay++;observeNeed(v,'hay',v.team.find(w=>w.name===job.name)!)}
    }
    if(v.hay&&s.book({from:3,to:4,role:'牧人',kind:'shear',task:'喂羊剪毛',notBefore:hayReady,cargo:'草料',minutes:159})){
      v.hay--;v.wool++
    }
  }
  if(v.has('pier')){
    const job=s.book({from:6,to:market>=0?market:free&&!v.connected?-1:3,role:'渔夫',kind:'fish',task:'钓鱼上岸',cargo:'鲜鱼',minutes:v.renewal.built.net?108:165})
    if(job){
      const sell=market>=0&&(!free||supplies(v).food>=demand(v).food)
      storeHarvest(v,'fish',free&&sell?1:2);v.caught++
      if(sell)v.marketFish++
      if(v.renewal.built.net)v.renewal.built.net.uses++
      else observeNeed(v,'net',v.team.find(w=>w.name===job.name)!)
    }
  }
  if(!v.trading||!ready||free&&(!v.connected||!v.has('pier')||market<0))return
  const quay=workshop(v,'pier')
  const choices=[{tag:'produce',role:'搬运工',id:3,name:'农货'},{tag:'fish',role:'渔夫',id:market,name:'鲜鱼'},
    {tag:'wool',role:'牧人',id:4,name:'羊毛'}] as const
  for(const g of choices){
    if(!offered.includes(g.tag)||v.ship.hold.includes(g.tag))continue
    if(!s.book({from:g.id,to:6,role:g.role,kind:'board',task:g.name+'装船',cargo:g.name,minutes:55-10*(quay?.level??0)}))continue
    if(quay)useWorkshop(v,quay.id,'pier')
    v.ship.phase='moored'
    v.ship.hold.push(g.tag)
  }
  if(v.ship.hold.length>=load){
    if(free)for(const k of v.ship.hold)v.civic.free.shipments.shipped[k]++
    v.ship.voyages++
    v.ship.hold=[];v.ship.phase='waiting';v.ship.ticks=0
  }
}

function spendSurplus(s:Roster){
  for(let i=0;i<2;i++){
    const item=s.onHand('fruit')?'fruit':s.onHand('fish')?'fish':'grain'
    withdraw(s.v,item,1)
  }
}
function service(s:Roster,openingBread:number){
  const v=s.v,b=v.civic.labor
  for(const id of [...sites(v,'market'),...(v.civic.free?.active&&v.has('market')?[7]:[])]){
    const {water,food}=supplies(v),need=demand(v)
    const grain=food<need.food&&water>=need.water+2&&s.onHand('water')>=2
    const drink=water<need.water&&food>=need.food+2
    const tools=!v.civic.ingots&&!v.civic.ore&&food>3*need.food+3&&v.pantry.tools<3
    if(!grain&&!drink&&!tools)break
    if(!grain&&s.onHand('fruit')+s.onHand('fish')+s.onHand('grain')<2)break
    if(!s.book({from:-1,to:id,role:'搬运工',kind:'pack',task:grain?'余水换粮':drink?'余粮换水':'余粮换工具',cargo:grain?'饮水':'口粮',minutes:64}))continue
    if(grain){withdraw(v,'water',2);deposit(v,'grain',1)}
    else{
      spendSurplus(s)
      if(drink)deposit(v,'water',1)
      else v.pantry.tools++
    }
  }
  const fair=workplace(v,'caravan')
  // Reserve the emergency meal before trading. A cart must have actually
  // delivered goods on the preceding shift, not merely opened its route.
  if(fair>=0&&openingBread>=10&&v.pantry.rations>=10&&v.wood<7&&
    v.civic.trips.some(t=>t.cargo>0&&t.b===1)&&supplies(v).food>=2*demand(v).food&&
    s.book({from:-1,to:fair,role:'搬运工',kind:'pack',task:'行商以餐包换木',cargo:'餐包',minutes:83})){
    v.pantry.rations-=2;v.wood+=2;benefit(v,2)
    v.civic.events.push('行旅集市售出 2 份餐包，换回 2 木。')
  }
  const guild=workshop(v,'exchange')
  if(guild&&v.wood<7&&supplies(v).food>3*demand(v).food+3&&
    s.onHand('fruit')+s.onHand('fish')+s.onHand('grain')>=2&&
    s.book({from:-1,to:guild.id,role:'搬运工',kind:'pack',task:'余粮换木料',cargo:'口粮',minutes:78})){
    spendSurplus(s);v.wood+=guild.level;useWorkshop(v,guild.id,'exchange')
  }
  const sick=v.team.filter(w=>v.life.people[w.name].health<100)
  const herb=workshop(v,'herb'),inn=workshop(v,'inn')
  for(const id of new Set([...(herb?[herb.id]:[]),...sites(v,'clinic')])){
    if(sick.length<=b.clinic)break
    if(s.book({to:id,role:'园丁',kind:'pick',task:'药舍轮值',minutes:70})){
      b.clinic+=3+2*levelOf(v,id,'herb')
      useWorkshop(v,id,'herb')
    }
  }
  const guest=workplace(v,'guest')
  for(const id of new Set([...(guest>=0?[guest]:[]),...(inn?[inn.id]:[]),...sites(v,'lodge')])){
    if(b.host)break
    if(s.book({to:id,role:'搬运工',kind:'pack',task:'客舍照看',minutes:141-25*levelOf(v,id,'inn')-(id===guest?30:0)})){
      if(id===guest)benefit(v,3)
      b.host++;useWorkshop(v,id,'inn')
    }
  }
  const beacon=workshop(v,'beacon')
  const guards=sites(v,'guard').sort((a,b)=>Number(b===beacon?.id)-Number(a===beacon?.id))
  for(const id of guards){
    if(!s.book({to:id,role:'护林员',kind:'patrol',task:'哨塔巡防',minutes:149-30*levelOf(v,id,'beacon')}))break
    b.patrol++;useWorkshop(v,id,'beacon')
  }
}

export function operate(s:Roster,woodReady:number){
  const v=s.v,stock=shelves(v)
  harvest(s)
  gather(s,false)
  const tools=v.pantry.tools,batches=v.coop.batches
  craft(s,stock,woodReady)
  const delivered=v.delivered,voyages=v.ship.voyages,afterForge=v.pantry.tools
  river(s,stock)
  const rations=v.pantry.rations,afterRiver=v.pantry.tools
  service(s,stock.rations)
  // Same-shift production is not for export. Deduct the old stock used
  // by the west bank, the shepherd or the caravan before offering a deal.
  if(v.civic.free?.active)dispatch(s,{
    voyages,crates:stock.crates-(v.delivered-delivered),
    tools:tools-(afterForge-afterRiver),rations:stock.rations-(rations-v.pantry.rations)
  })
  if(v.civic.routes?.enabled){
    // Each trade can spend only opening inventory still unallocated after
    // the oven, caravan and specialist merchant orders.
    const counter=v.has('market')?7:s.nearest(-1,sites(v,'market'))
    tradeShift(s,{
      rations:stock.rations-(rations-v.pantry.rations),honey:Math.max(0,stock.honey-(v.coop.batches-batches)),
      tools:tools-Math.max(0,afterForge-v.pantry.tools)
    },counter)
  }
}
