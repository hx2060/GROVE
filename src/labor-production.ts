import type {Village} from './village'
import {extensionStart,valleyStart} from './frontier'
import type {ValleyKind} from './facilities'
import {plots,type Design} from './growth'
import {deposit,supplies,withdraw} from './inventory'
import {cropYield,pollinationBonus} from './affinity10'
import {receiveFodder} from './economy'
import {observeNeed} from './renewal'
import {shore} from './trade'
import type {Roster} from './labor-shift'

export function sites(v:Village,kind:ValleyKind){
  const ids=v.valley.lots.filter(l=>l.kind===kind&&l.stage===4).map(l=>valleyStart+l.plot)
  v.expansion.lots.forEach((l,i)=>{if(l.kind===kind&&l.phase===4)ids.push(extensionStart+i)})
  return ids
}
function site(v:Village,kind:Design){
  const plot=v.built.find(l=>l.design===kind)?.plot
  return plot===undefined?-1:plots.indexOf(plot)
}

export function gather(s:Roster,urgent:boolean){
  const v=s.v,n=v.team.length
  const pools=sites(v,'cistern')
  if(v.has('brook'))pools.unshift(1)
  const {food,water,waterCap}=supplies(v)
  const threshold=urgent?n:Math.min(waterCap,v.completeTown?3*n+2:2*n)
  const size=v.renewal.built.well?8:6
  const trips=pools.length?Math.max(1,Math.ceil((threshold-water)/size)):1
  if(water<threshold){
    for(let i=0;i<trips;i++){
      const from=pools.length?pools[i%pools.length]:-1
      const trip=s.book({from,to:-1,role:'农人',kind:'fill',task:from===-1?'营地取泉水':'提水入仓',cargo:'饮水',minutes:from===-1?52:67})
      if(!trip)break
      deposit(v,'water',from===-1?3:size)
      if(v.renewal.built.well)v.renewal.built.well.uses++
      else if(from===1)observeNeed(v,'well',v.team.find(w=>w.name===trip.name)!)
    }
  }
  if((urgent||!v.has('brook'))&&food<threshold&&s.book({to:-1,role:'护林员',kind:'pick',task:'采集营地野果',cargo:'野果',minutes:50}))deposit(v,'fruit',3)
}

// Share the warehouse with trucks which have already left a depot. Without
// a reservation, daily local harvests could fill all empty shelves before
// unloading, starving the forest and snow routes indefinitely. Emergency
// gathering and supper retain priority. No stock is credited in advance.
function harvestRoom(v:Village){
  const {foodCap,food}=supplies(v)
  const onRoad=v.districts[0].cargo+v.districts[2].cargo
  return Math.max(0,Math.max(v.team.length,foodCap-onRoad)-food)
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
  const storage=[-1,...sites(v,'granary')]
  const rain=v.climate?.weather==='雨',early=v.climate?.season==='冬'
  // Same work order covers irrigation, tending and gathering. The water
  // journey uses real paths. Rain waives the trip but never the farm labour.
  for(const field of fields){
    if(harvestRoom(v)===0){
      if(v.stock.length>=v.capacity)break
      if(field>=valleyStart)continue
    }
    const start=rain?field:s.nearest(field,reservoirs)
    const kind=field===1?'小麦':field===2?v.crops[1]:field===5?'南瓜':'蔬菜'
    const job=s.book({from:start,to:field,role:'农人',kind:'harvest',task:(rain?'雨后收获':'灌溉收获')+kind,
      cargo:rain?'':'灌溉水',minutes:early?214:177})
    if(!job)continue
    v.harvested++
    const item=field>=valleyStart?'fruit':'grain'
    storeHarvest(v,item,cropYield(field,early))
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
      if(field<valleyStart&&v.stock.length<v.capacity)v.stock.push(kind)
    }
  }
  const orchard=site(v,'orchard'),apiary=site(v,'apiary')
  if(orchard>=0&&(v.pantry.apples<16||supplies(v).food<3*v.team.length)&&s.book({from:orchard,to:-1,role:'园丁',kind:'pick',task:'采摘苹果送仓',cargo:'苹果',minutes:116})){
    const harvest=Math.round(4*(1+pollinationBonus(v)))
    const reserve=Number(v.pantry.apples<16)
    v.pantry.apples+=reserve
    storeHarvest(v,'fruit',harvest-reserve)
  }
  if(apiary>=0&&v.pantry.honey<16&&s.book({from:apiary,to:-1,role:'园丁',kind:'honey',task:'收蜜送仓',cargo:'蜂蜜',minutes:98}))v.pantry.honey++
}

// Shelf stock is available from the start of a shift. New grain, fruit,
// crates and market consignments wait until the next shift. For direct
// transfers the next worker must wait for the precise end of the prior job.
function shelves(v:Village){
  return {grain:v.life.stock.grain,apples:v.pantry.apples,honey:v.pantry.honey,crates:v.stock.length}
}
function craft(s:Roster,stock:ReturnType<typeof shelves>,woodReady:number){
  const v=s.v,p=v.pantry,c=v.civic
  const bakery=site(v,'bakery'),mills=sites(v,'mill')
  if(v.has('hill'))mills.push(5)
  const forge=site(v,'forge'),pit=forge>=0?forge:v.has('hill')?5:-1
  const mill=s.nearest(bakery,mills)
  // Goods are available at the village warehouse only after a truck signs
  // in. A basic hearth can provide a small batch if the grove chose a bakery.
  let ingotReady=0,flourReady=0,rackReady=0
  if(c.ore>=2&&v.wood>=1&&c.ingots<20){
    const fire=s.book({notBefore:woodReady,from:-1,to:pit,role:'匠人',kind:'forge',task:forge>=0?'冶炼铁锭':'营地小炉冶炼',minutes:forge>=0?98:158,cargo:'矿石与木料'})
    if(fire){
      if(!c.ingots)ingotReady=fire.finish
      c.ore-=2;v.wood--;c.ingots++
      c.events.push('消耗 2 矿石和 1 木料，冶成 1 铁锭')
    }
  }
  if(c.ingots>0&&p.tools<=24){
    const job=s.book({from:pit,to:-1,role:'匠人',kind:'forge',notBefore:ingotReady,task:'锻造工具送仓',cargo:'工具',minutes:forge>=0?118:163})
    if(job){
      const uses=forge>=0?12:5
      c.ingots--;p.tools+=uses;p.repaired++
      c.events.push('交付工具，可再使用 '+uses+' 次')
    }
  }
  if(mills.length&&stock.grain>0&&v.life.stock.grain>1&&supplies(v).food>=v.team.length+1&&p.flour<24){
    const from=s.nearest(mill,[-1,...sites(v,'granary')])
    const job=s.book({from,to:mill,role:'匠人',kind:'mill',task:'领谷磨粉',cargo:'谷物',minutes:105})
    if(job){
      if(!p.flour)flourReady=job.finish
      withdraw(v,'grain',1);p.flour++;v.flour++
    }
  }
  if(!v.coop.rack&&bakery>=0&&p.flour&&p.rations<=26){
    const trip=s.book({from:mill,to:bakery,role:'搬运工',kind:'collect',notBefore:flourReady,task:'送粉到炉前',cargo:'面粉',minutes:36})
    if(trip){
      rackReady=trip.finish;p.flour--;v.coop.carried++;v.coop.rack=trip.name
    }
  }
  if(bakery>=0&&v.coop.rack&&p.rations<=26){
    const batch=s.book({from:bakery,to:-1,role:'匠人',kind:'bake',notBefore:rackReady,task:'烘焙面包送仓',cargo:'面包',minutes:119})
    if(batch){
      let count=2
      if(stock.apples){p.apples--;count++}
      if(stock.honey){p.honey--;count++}
      if(v.coop.rack!==batch.name)v.coop.handovers++
      v.coop.rack='';v.coop.batches++
      p.baked+=count;p.rations+=count
    }
  }
}

function river(s:Roster,stock:ReturnType<typeof shelves>){
  const v=s.v
  const manifest=['produce','fish','wool'] as const
  const ready=manifest.every(tag=>v.ship.hold.includes(tag)||shore(v,tag)>0)
  let hayReady=0
  if(v.connected&&stock.crates){
    const cart=s.book({from:-1,to:3,role:'搬运工',kind:'deliver',task:'送农货到西仓',cargo:v.stock[0],minutes:50})
    if(cart){
      if(!v.hay)hayReady=cart.finish
      receiveFodder(v,v.stock.shift()!)
      v.delivered++
    }
  }
  if(v.has('meadow')){
    if(!v.hay){
      const job=s.book({to:3,role:'牧人',kind:'cut',task:'河边割草',cargo:'草料',minutes:91})
      if(job){hayReady=job.finish;v.hay++;observeNeed(v,'hay',v.team.find(w=>w.name===job.name)!)}
    }
    if(v.hay&&s.book({from:3,to:4,role:'牧人',kind:'shear',task:'喂羊剪毛',notBefore:hayReady,cargo:'草料',minutes:159})){
      v.hay--;v.wool++
    }
  }
  if(v.has('pier')){
    const job=s.book({from:6,to:v.has('market')?7:3,role:'渔夫',kind:'fish',task:'钓鱼上岸',cargo:'鲜鱼',minutes:v.renewal.built.net?108:165})
    if(job){
      storeHarvest(v,'fish',2);v.caught++
      if(v.has('market'))v.marketFish++
      if(v.renewal.built.net)v.renewal.built.net.uses++
      else observeNeed(v,'net',v.team.find(w=>w.name===job.name)!)
    }
  }
  if(!v.trading||!ready)return
  const choices=[{tag:'produce',role:'搬运工',id:3,name:'农货'},{tag:'fish',role:'渔夫',id:7,name:'鲜鱼'},
    {tag:'wool',role:'牧人',id:4,name:'羊毛'}] as const
  for(const g of choices){
    if(v.ship.hold.includes(g.tag))continue
    if(!s.book({from:g.id,to:6,role:g.role,kind:'board',task:g.name+'装船',cargo:g.name,minutes:55}))continue
    v.ship.phase='moored'
    v.ship.hold.push(g.tag)
  }
  if(v.ship.hold.length===3){
    v.ship.voyages++
    v.ship.hold=[];v.ship.phase='waiting';v.ship.ticks=0
  }
}

function service(s:Roster){
  const v=s.v,b=v.civic.labor
  for(const id of sites(v,'market')){
    const {water,food}=supplies(v),n=v.team.length
    const grain=food<n&&water>=n+2,drink=water<n&&food>=n+2
    const tools=!v.civic.ingots&&!v.civic.ore&&food>3*n+3&&v.pantry.tools<3
    if(!grain&&!drink&&!tools)break
    if(!s.book({from:-1,to:id,role:'搬运工',kind:'pack',task:grain?'余水换粮':drink?'余粮换水':'余粮换工具',cargo:grain?'饮水':'口粮',minutes:64}))continue
    if(grain){withdraw(v,'water',2);deposit(v,'grain',1)}
    else{
      for(let k=0;k<2;k++)if(!withdraw(v,'fruit',1)&&!withdraw(v,'fish',1))withdraw(v,'grain',1)
      if(drink)deposit(v,'water',1)
      else v.pantry.tools++
    }
  }
  const sick=v.team.filter(w=>v.life.people[w.name].health<100)
  for(const id of sites(v,'clinic')){
    if(sick.length<=b.clinic)break
    if(s.book({to:id,role:'园丁',kind:'pick',task:'药舍轮值',minutes:70}))b.clinic+=3
  }
  for(const id of sites(v,'lodge')){
    if(b.host)break
    if(s.book({to:id,role:'搬运工',kind:'pack',task:'客舍照看',minutes:141}))b.host++
  }
  const guards=sites(v,'guard')
  if(!b.patrol&&guards.length&&s.book({to:guards[0],role:'护林员',kind:'patrol',task:'哨塔巡防',minutes:149}))b.patrol++
}

export function operate(s:Roster,woodReady:number){
  const stock=shelves(s.v)
  harvest(s)
  gather(s,false)
  craft(s,stock,woodReady)
  river(s,stock)
  service(s)
}
