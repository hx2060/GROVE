import {allowed,eligible,land,plots,type Plot,type Deed,type Design} from './growth'
import {hashSeed,SeededRng} from './rng'
import type {Village} from './village'

export type Proposal=Deed & {score:number}
const fit:Partial<Record<Plot,Partial<Record<Design,number>>>>={
  clearing:{orchard:8,bakery:10},ridge:{forge:11,apiary:5},lake:{apiary:9,orchard:6}
}

// Only feasible proposals enter the comparison. The same inputs produce the
// same ordering across reloads. Time spent looking at the menu cannot reroll it.
export function proposals(v:Village):Proposal[]{
  const ranked:Proposal[]=[]
  const traits=v.team.flatMap(w=>w.traits)
  const cold=v.climate?.season==='冬',wet=v.climate?.weather==='雨'
  const crowded=v.stock.length>=Math.floor(v.capacity*.6)
  const grain=v.stock.filter(k=>k==='小麦').length
  const farmers=v.team.filter(w=>w.role==='农人').length
  const waiting=v.rows.slice(0,4).filter(r=>r.stage===5||r.waiting>85).length
  const lowFood=v.stock.length<Math.max(3,v.team.length)&&v.pantry.rations<2
  const prefer=(trait:typeof traits[number])=>Math.min(12,traits.filter(t=>t===trait).length*6)
  for(const plot of plots)for(const design of allowed[plot]){
    if(!eligible(v.built,plot,design))continue
    let score=0,reason=''
    switch(design){
      case 'lodge':
        score=92+(cold?22:0)+(v.wood<3?8:0)+prefer('巧手')
        reason=cold?'冬天露宿太冷，先给大伙一个暖和的住处。':'营地还没有住处，屋旁正好能辟一片木场。'
        break
      case 'granary':
        score=86+(crowded?42:0)+(wet?14:0)+prefer('健步')
        reason=crowded?'农货已积了 '+v.stock.length+' 箱，需要更大的货栈。':'临溪潮湿，建座能住人的粮庄可以多收存 16 箱农货。'
        break
      case 'wheat':
        score=94+(wet?15:0)+(v.has('camp')?22:0)+prefer('绿手指')
        reason=wet?'雨水正好润田，趁现在开垦第一块麦地。':'还没有自家的粮食，沿溪掘井就能种麦。'
        break
      case 'garden':
        score=48+waiting*5+(lowFood?17:0)+prefer('绿手指')+(farmers<2?6:0)
        reason=waiting>=2?'麦地里有 '+waiting+' 垄等人照看，添一户农人帮忙。':'多种一片快熟的甘蓝，让农人轮换照料两片田。'
        break
      case 'carrot':
        score=49+(v.has('meadow')&&v.hay<3?35:0)+(cold?9:0)+waiting*4+prefer('热心肠')
        reason=v.has('meadow')&&v.hay<3?'西仓草料见底，萝卜缨可以给羊群加餐。':'萝卜缨可以留下当草料，为养羊做准备。'
        break
      case 'bridge':
        score=62+(crowded?53:0)+Math.min(12,v.stock.length)+prefer('健步')
        reason=crowded?'东岸货栈已有 '+v.stock.length+' 箱，打通西仓才能分流。':'一座桥能让村民运货，也能用上对岸的草甸和河湾。'
        break
      case 'pen':
        score=44+Math.min(23,v.hay*4)+(v.has('market')?46:0)+prefer('热心肠')
        reason=v.has('market')?'商船还缺羊毛，牧场是最后一块拼图。':v.hay?'西仓备了 '+v.hay+' 份草料，够羊群安家。':'西岸有连片牧草，牧人能就地割草养羊。'
        break
      case 'mill':
        score=51+Math.min(28,grain*4)+(v.harvested>6?9:0)+prefer('巧手')
        reason=grain?'货栈还有 '+grain+' 箱原麦，把新收的麦子磨成面粉。':'借东坡的风磨粉，接通通往东林的道路。'
        break
      case 'wharf':
        score=51+(lowFood?19:0)+(v.has('meadow')?11:0)+prefer('喜雨')
        reason=lowFood?'村里的口粮偏少，河湾的鱼能补上收成。':'两岸已经相通，在溪湾搭钓台，可以请渔夫来捕鱼。'
        break
      case 'stall':
        score=52+Math.min(20,v.caught*2)+(v.has('meadow')?18:0)
        reason=v.caught?'渔夫已交回 '+v.caught+' 尾鱼，有了摊位就能直接供货。':'让钓台旁有个收鱼的地方，缩短送鱼的路程。'
        break
      case 'apiary':
        score=38+(v.owns('orchard')?24:0)+(v.owns('bakery')?12:0)+prefer('绿手指')
        reason=v.owns('orchard')?'果树正缺授粉，蜂群能让苹果提前成熟。':'林边野花多，既能取蜜，也能搭配面包。'
        break
      case 'orchard':
        score=40+(lowFood?12:0)+(v.owns('apiary')?19:0)+prefer('绿手指')
        reason=v.owns('apiary')?'已有蜂群帮忙授粉，种下果树很快就有收成。':'书屋的食橱需要补给，园丁会送来新摘的苹果。'
        break
      case 'bakery':
        score=36+Math.min(22,v.pantry.flour*3)+(v.owns('apiary')||v.owns('orchard')?11:0)+prefer('巧手')
        reason=v.pantry.flour?'磨坊留了 '+v.pantry.flour+' 份面粉，烤成面包给大伙吃。':'接上磨坊的供给，用面包给忙碌的村民补充体力。'
        break
      case 'forge':
        score=39+(v.wood>=8?14:0)+prefer('巧手')
        reason=v.wood>=8?'木场已有 '+v.wood+' 捆木料，能给炉火添柴，修整农具。':'修好的工具能加快采材、耕作和施工。'
        break
    }
    const bonus=fit[plot]?.[design]??0
    const chance=new SeededRng(hashSeed([v.seed,v.built.length,plot,design].join('/'))).int(-8,8)
    ranked.push({plot,design,reason,score:score+bonus+chance})
  }
  return ranked.sort((a,b)=>b.score-a.score)
}

export function siteName(d:Deed){
  return land[d.plot].name
}
