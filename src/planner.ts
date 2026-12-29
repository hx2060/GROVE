import {allowed,bit,designs,east,eligible,land,plots,type Plot,type Deed,type Design} from './growth'
import {node,route} from './navigation'
import {cupboard,flourStore,pollinationTicks,rackStop} from './cooperation'
import {hashSeed,SeededRng} from './rng'
import type {Village} from './village'
import {neighbors,pollen} from './affinity10'
import {popularity} from './land11'
import {walkLength} from './paths10'
import {settlements,valleyStart} from './frontier'
import {supplies} from './inventory'

// The street and map tooltips describe the same shifts as labor-production.
export const designEffects:Record<Design,string>={
  lodge:'提供两张床位，护林员可在木场更快修枝，木料用于施工和冶炼。',
  granary:'装箱农货的货栈上限由 24 箱增至 40 箱，通桥后可转运到西仓。',
  wheat:'农人提水、灌溉、收麦。安排搬运可多收一份，谷物可磨粉。',
  garden:'农人先种甘蓝，牧场缺草时可改种胡萝卜。雨天免去提水路程。',
  carrot:'从胡萝卜开始轮作，萝卜缨随农货送抵西仓后可喂羊。',
  bridge:'西仓收取过桥农货，村民可去对岸建设、巡防和通商。',
  pen:'牧人从西仓领草料喂羊剪毛，缺草时要先派人割草。',
  mill:'农人兼管南瓜地，匠人可从最近的粮仓领谷磨粉。',
  wharf:'钓鱼可以直接送营地。市集开张后，富余鲜鱼可留给商船。',
  stall:'鲜鱼送上摊位后，可与农货或羊毛搭配装船，两类货物即可起航。',
  orchard:'园丁采果送仓，附近有蜂场时可多收苹果。',
  apiary:'蜜蜂可为邻近果园授粉，园丁收蜜后可供面包坊使用。',
  bakery:'缺磨坊时可在烤坊手磨面粉，耗时较长。每批烤两个，苹果和蜂蜜各可再添一个。',
  forge:'匠人消耗 2 份矿石和 1 份木料炼成一锭铁，再锻成能用 12 次的工具。'
}
export type Proposal=Deed & {score:number,tradeoff:string}

// The council shows distinct choices first. It never removes a legal option
// from the full map, including a second location for the same workshop.
export function shortlist(ranked:Proposal[]):Proposal[]{
  if(ranked.length<2)return ranked.slice()
  const picks:Proposal[]=[]
  function take(test:(p:Proposal)=>boolean){
    const item=ranked.find(p=>!picks.includes(p)&&test(p))
    if(item)picks.push(item)
  }
  const different=(p:Proposal)=>picks.every(d=>p.design!==d.design&&p.plot!==d.plot)
  take(()=>true)
  take(different)
  take(p=>p.plot===picks[0].plot&&p.score>=picks[0].score-12)
  if(picks.length<3)take(different)
  for(const p of ranked)if(picks.length<3&&picks.every(d=>p.design!==d.design))picks.push(p)
  for(const p of ranked)if(picks.length<3&&!picks.includes(p))picks.push(p)
  return picks
}

// Evaluate loaded journeys against the actual street plan after construction.
// Standing villagers can delay work but cannot change a permanent site decision.
const lengths=new Map<string,number>()
function walk(from:number,to:number,roads:number){
  const key=roads+'/'+from+'/'+to
  if(!lengths.has(key))lengths.set(key,route(from,to,new Set(),roads)?.length??Infinity)
  return lengths.get(key)!
}
function haul(v:Village,p:Deed){
  if(v.civic?.active){
    const id=plots.indexOf(p.plot)
    const delivery=walkLength(v,id,-1)
    // The smelter takes ore from the village store. A bakery can collect
    // flour from the nearest operating mill, even one in the outer courts.
    const pickup=p.design==='forge'?delivery:p.design==='bakery'?
      Math.min(...settlements(v).filter(l=>l.kind==='mill'&&l.phase===4).map(l=>walkLength(v,id,l.id))):0
    return Math.ceil((delivery+pickup)/8)
  }
  const stand=node(...land[p.plot].stand),roads=v.layout|bit(p.plot)
  const delivery=walk(stand,cupboard,roads)
  const pickup=p.design==='forge'?walk(v.woodStore,stand,roads):
    p.design==='bakery'?walk(flourStore,rackStop(p.plot),roads):0
  return pickup+delivery
}

function synergy(v:Village,orchard:Plot,apiary:Plot){
  if(v.civic?.active)return Math.round(pollen(v,orchard,apiary)*52)
  return (pollinationTicks(orchard)-pollinationTicks(orchard,apiary))*.3
}
function pollination(v:Village,orchard:Plot,apiary:Plot){
  if(v.civic?.active){
    const extra=Math.round(pollen(v,orchard,apiary)*4)
    return extra?'每次采摘可多收 '+extra+' 份。':'距离较远，授粉不足以增产。'
  }
  const saved=1-pollinationTicks(orchard,apiary)/pollinationTicks(orchard)
  return '挂果等待缩短约 '+Math.round(saved*100)+'%。'
}

// At most 14 complete assignments in the grove. Score the best remaining
// combination for each proposal. These are forecasts, not reservations.
function compareGrove(v:Village,ranked:Proposal[]){
  const choices=ranked.filter(p=>east.includes(p.plot))
  if(!choices.length)return
  const empty=east.filter(plot=>!v.has(plot))
  const assignments:Proposal[][]=[]
  function visit(placed:Proposal[]){
    if(placed.length===empty.length){assignments.push(placed);return}
    for(const p of choices)if(p.plot===empty[placed.length]&&!placed.some(d=>d.design===p.design))
      visit([...placed,p])
  }
  visit([])
  const original=new Map(choices.map(p=>[p,p.score]))
  for(const p of choices){
    let best=-Infinity,rest:Proposal[]=[]
    for(const arrangement of assignments){
      if(!arrangement.includes(p))continue
      const others=arrangement.filter(d=>d!==p)
      const fruit=arrangement.find(d=>d.design==='orchard')
      const hive=arrangement.find(d=>d.design==='apiary')
      const pair=fruit&&hive?synergy(v,fruit.plot,hive.plot):0
      const value=others.reduce((n,d)=>n+original.get(d)!-45,pair)
      if(value>best){best=value;rest=others}
    }
    if(!Number.isFinite(best))continue
    p.score+=Math.round(best*.65)
    const omitted=choices.find(d=>d.plot===p.plot&&d!==p&&!rest.some(r=>r.design===d.design))
    const alternative=choices.find(d=>d.design===p.design&&d!==p&&haul(v,d)<haul(v,p))
    const saved=alternative&&rest.find(d=>d.plot===alternative.plot)
    if(alternative&&saved){
      p.tradeoff='比'+land[alternative.plot].name+'多走 '+(haul(v,p)-haul(v,alternative))+' 步，那里可留给'+designs[saved.design].name+'。'
    }else if(rest.length){
      const neighbor=rest.find(d=>d.design===(p.design==='apiary'?'orchard':'apiary'))??rest[0]
      const farther=choices.find(d=>d.design===p.design&&d.plot===neighbor.plot&&haul(v,d)>haul(v,p))
      p.tradeoff=farther?'比'+land[neighbor.plot].name+'少走 '+(haul(v,farther)-haul(v,p))+' 步，那里还可建'+designs[neighbor.design].name+'。':
        land[neighbor.plot].name+'还可建'+designs[neighbor.design].name+'。'
    }else if(omitted){
      p.tradeoff='东林仅余这块地，选定后就建不了'+designs[omitted.design].name+'。'
    }
  }
}

// Only feasible proposals enter the comparison. The same inputs produce the
// same ordering across reloads. Time spent looking at the menu cannot reroll it.
export function proposals(v:Village):Proposal[]{
  const ranked:Proposal[]=[]
  const traits=v.team.flatMap(w=>w.traits)
  const cold=v.climate?.season==='冬',wet=v.climate?.weather==='雨'
  const crowded=v.stock.length>=Math.floor(v.capacity*.6)
  const live=v.civic?.active,fit=live?neighbors(v):undefined
  const grain=live?v.life.stock.grain:v.stock.filter(k=>k==='小麦').length
  const farmers=v.team.filter(w=>w.role==='农人').length
  const waiting=v.rows.slice(0,4).filter(r=>r.stage===5||r.waiting>85).length
  const lowFood=live?supplies(v).food+v.pantry.rations<2*v.team.length:
    v.stock.length<Math.max(3,v.team.length)&&v.pantry.rations<2
  const prefer=(trait:typeof traits[number])=>Math.min(10,traits.filter(t=>t===trait).length*5)
  // A new settlement has no history. As observations accumulate, normal
  // inventory swings matter less than a shortage lasting several journeys.
  const history=v.trends,weight=Math.min(.7,history.samples/16)
  const blend=(now:number,average:number)=>now*(1-weight)+average*weight
  const food=blend(Number(lowFood),history.lowFood)
  const pressure=blend(Number(crowded),history.crowded)
  const fodder=blend(Number(v.has('meadow')&&v.hay<3),history.lowHay)
  const flour=blend(v.pantry.flour,history.flour),wood=blend(v.wood,history.wood)
  const help=46+Math.min(12,waiting*4)+(farmers<2?6:0)
  const grower=v.team.find(w=>w.role==='农人'&&w.traits.includes('绿手指'))
  const friend=v.team.find(w=>w.traits.includes('热心肠'))
  const orchard=v.built.find(b=>b.design==='orchard')
  const apiary=v.built.find(b=>b.design==='apiary')
  for(const plot of plots)for(const design of allowed[plot]){
    if(!eligible(v.built,plot,design))continue
    let score=0,reason='',tradeoff=''
    switch(design){
      case 'lodge':
        score=92+(cold?18:0)+(wood<3?5:0)+prefer('巧手')+prefer('爱林人')
        reason=cold?'冬天露宿太冷，先给大伙一个暖和的住处。':'营地还没有住处，屋旁正好能辟一片木场。'
        tradeoff='修枝和归堆更快，货栈仍只能存 24 箱。'
        break
      case 'granary':
        score=91+pressure*42+(wet?14:0)+Math.min(9,v.stock.length*2)+prefer('健步')+prefer('好客')
        reason=crowded?'农货已积了 '+v.stock.length+' 箱，需要更大的货栈。':'临溪潮湿，建座能住人的粮庄可以多收存 16 箱农货。'
        tradeoff='能存 40 箱农货，修枝和归堆仍用原来的工夫。'
        break
      case 'wheat':
        score=94+(wet?15:0)+(v.has('camp')?22:0)+prefer('绿手指')
        reason=wet?'雨水正好润田，趁现在开垦第一块麦地。':'还没有自家的粮食，沿溪掘井就能种麦。'
        tradeoff=v.has('camp')?'麦田开出后，可修桥、建磨坊或开菜地。':'先有收成，等营火坡有了住处才能修桥。'
        break
      case 'garden':
        score=help+food*12+prefer('绿手指')+prefer('晨起人')+(wet?5:0)
        reason=waiting>=2?'麦地有 '+waiting+' 垄等人照看，添一户农人帮忙。':grower?
          grower.name+'有绿手指，擅长照看快熟的甘蓝。':food>.6?'粮食偏紧，种一茬快熟的甘蓝。':'多种一片甘蓝，让农人轮换照料两片田。'
        tradeoff='首茬甘蓝早熟。若草料常缺，收完可换种胡萝卜。'
        break
      case 'carrot':
        score=help+food*8+fodder*32+(cold?9:0)+prefer('热心肠')+prefer('从容')
          +(v.hay>=9?-10:v.connected?10:v.has('camp')?5:0)
        reason=v.has('meadow')?'西仓有 '+v.hay+' 份草料，萝卜缨也能给羊群加餐。':
          v.connected?'桥已通，先送萝卜缨到西仓，为养羊备草料。':
            friend?friend.name+'热心助人，愿意为将来的羊群早备草料。':'先种一茬胡萝卜，通桥后可以给西岸送草料。'
        tradeoff='比甘蓝晚熟，每箱送抵西岸可补 3 份草料。'
        break
      case 'bridge':
        score=60+pressure*47+Math.min(12,v.stock.length)+prefer('健步')+(v.owns('carrot')?12:0)
        reason=crowded?'东岸货栈已有 '+v.stock.length+' 箱，打通西仓才能分流。':
          pressure>.55?'近来货栈常满六成，建桥把农货分流到西仓。':'一座桥能让村民运货，也能用上对岸的草甸和河湾。'
        tradeoff='西岸从此可用，失约后也可能需要渡溪救援。'
        break
      case 'pen':
        score=46+Math.min(19,v.hay*4)+(v.has('market')?38:0)+prefer('热心肠')+(v.owns('carrot')?10:0)
        reason=v.has('market')?'商船还缺羊毛，牧场是最后一块拼图。':v.hay?'西仓备了 '+v.hay+' 份草料，够羊群安家。':'西岸有连片牧草，牧人能就地割草养羊。'
        tradeoff='羊毛能装船，草料不够时牧人得先去河边割草。'
        break
      case 'mill':
        score=51+Math.min(28,grain*4)+(v.harvested>6?9:0)+prefer('巧手')
        reason=grain?'货栈还有 '+grain+' 箱原麦，把新收的麦子磨成面粉。':'借东坡的风磨粉，接通通往东林的道路。'
        tradeoff=v.has('camp')?'新麦要先绕路磨粉，东林也有了开工的条件。':'新麦要先绕路磨粉，东林还需等营火坡建成。'
        break
      case 'wharf':
        score=51+food*14+(v.has('meadow')?11:0)+prefer('喜雨')
        reason=v.has('meadow')?'牧场能备羊毛，河湾再添鲜鱼，就能筹办集市。':'两岸已经相通，在溪湾搭钓台，可以请渔夫来捕鱼。'
        tradeoff='先把鱼送到西仓，还需鱼摊才能供给商船。'
        break
      case 'stall':
        score=52+Math.min(20,v.caught*2)+(v.has('meadow')?18:0)
        reason=v.caught?'渔夫已交回 '+v.caught+' 尾鱼，有了摊位就能直接供货。':'让钓台旁有个收鱼的地方，缩短送鱼的路程。'
        tradeoff=v.has('meadow')?'等农货、鲜鱼和羊毛备齐，商船才能靠岸。':'鱼可以上架了，还要建羊圈才能一起装船。'
        break
      case 'apiary':
        score=40+(orchard?synergy(v,orchard.plot,plot):0)+(v.owns('bakery')?9:0)+prefer('绿手指')+food*7
        reason=orchard?'为'+land[orchard.plot].name+'授粉，'+pollination(v,orchard.plot,plot):'林边野花多，既能取蜜，也能搭配面包。'
        tradeoff='取蜜后园丁要把蜂蜜送到书屋。'
        break
      case 'orchard':
        score=42+food*14+(apiary?synergy(v,plot,apiary.plot):0)+prefer('绿手指')+prefer('爱林人')*.6
        reason=apiary?land[apiary.plot].name+'已有蜜蜂，'+pollination(v,plot,apiary.plot):'园丁采果补充口粮，无须再等磨坊出粉。'
        tradeoff=apiary?'蜂场越近，果树再次挂果就越快。':'附近若建蜂场，果树还能更快挂果。'
        break
      case 'bakery':
        score=30+Math.min(30,flour*5)+(apiary||orchard?8:0)+prefer('巧手')+(flour>=1?food*8:-12)
        reason=v.pantry.flour?'磨坊有 '+v.pantry.flour+' 袋面粉，可烤面包。':'先建好面包坊，等磨坊出粉后开炉。'
        tradeoff='匠人要等运粉到店，有苹果或蜂蜜就能多烤。'
        break
      case 'forge':
        score=32+Math.min(22,Math.max(0,wood-2)*2)+prefer('巧手')+(wood<3?-10:0)
        reason=v.wood>=8?'木场已有 '+v.wood+' 捆木料，能给炉火添柴，修整农具。':'修好的工具能加快采材、耕作和施工。'
        tradeoff='取柴要让施工先领料，修好的工具能加快农活。'
        break
    }
    if(fit){
      const id=plots.indexOf(plot),length=(other:number)=>walkLength(v,id,other)
      const distance=length(-1)
      if(!Number.isFinite(distance))continue
      const relation=fit(design,length)
      const interest=popularity(v,design)
      score+=relation.score+Math.round(interest*53)
      if(v.civic.shortage>=2&&['brook','terrace','crossing','meadow','pier',...east].includes(plot))score+=14
      if(design==='forge'){
        if(v.civic.ore>=2||v.civic.ingots)score+=18
        else if(v.pantry.tools>2)score-=10
        reason=v.civic.ore>=2?'矿石已到仓，匠人可领料炼铁。':'铁匠铺要等矿石送抵村仓才能炼铁。'
        tradeoff='两份矿石和一份木料可冶一锭铁，锻成的工具可用 12 次。'
      }
      if(design==='granary')reason=crowded?'待运农货积了 '+v.stock.length+' 箱，货栈需要扩容。':'货栈可多收存 16 箱农货，为丰收和通商留出余地。'
      if(design==='mill'){
        reason=grain?'村仓还有 '+grain+' 份谷物，可安排磨粉。':'建好磨坊，趁下一茬谷物入仓时磨粉。'
        tradeoff='磨粉需领谷物，面包坊还需有人接力运粉。'
      }
      if(design==='stall')reason='在桥头开设鱼摊，让渔夫把鲜鱼交给商船。'
      if(design==='bridge')reason='从这侧河岸架桥，通往对岸货栈、草甸和河湾。'
      if(design==='apiary')tradeoff='园丁收蜜送仓，烤面包时可以加蜜。'
      if(design==='orchard')tradeoff='就近养蜂可增加收成，采摘送仓仍需要园丁。'
      if(design==='garden'||design==='carrot'){
        if(design==='carrot')reason=v.has('meadow')?'西仓还剩 '+v.hay+' 份草料，萝卜缨能给羊群加餐。':'种一茬胡萝卜，把萝卜缨留给将来的牧场。'
        if(design==='garden'&&!grower)reason=lowFood?'口粮不足两天，种一茬甘蓝。':'开出第二块农田，分担日常供餐。'
        const reservoirs=v.valley.lots.filter(l=>l.kind==='cistern'&&l.stage===4).map(l=>l.plot+valleyStart)
        const irrigation=Math.min(...[1,...reservoirs].map(length))
        score+=Math.max(0,12-irrigation/32)
        tradeoff='晴天要从最近的水源引水，沿街约 '+Math.ceil(irrigation/8)+' 步。'
      }
      if(interest>.38)reason=reason.replace(/。$/,'')+'，也符合村民的专长。'
      if(relation.score)reason=reason.replace(/。$/,'')+relation.note+'。'
      if(!east.includes(plot)){
        score-=distance/38
        reason+='到村心约 '+Math.ceil(distance/8)+' 步。'
      }
    }
    if(east.includes(plot)){
      const steps=haul(v,{plot,design,reason})
      if(!Number.isFinite(steps))continue
      const supply=design==='bakery'||design==='forge'
      // Count both carried legs for workshops, harvest to pantry for gardens.
      score+=(supply?12:5)-steps*(supply ? .17 : .21)
      reason+=(supply?'运料和交货':live?'送回村仓':'送到书屋')+'约 '+steps+' 步。'
    }
    const chance=new SeededRng(hashSeed([v.seed,v.built.length,plot,design].join('/'))).int(-6,6)
    ranked.push({plot,design,reason,tradeoff,score:Math.round(score+chance)})
  }
  compareGrove(v,ranked)
  return ranked.sort((a,b)=>b.score-a.score)
}

export function siteName(d:Deed){
  return land[d.plot].name
}
