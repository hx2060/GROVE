import {townName} from '../src/identity11'
import {refitReport} from '../src/industry11'
import {seasonReport} from '../src/seasons11'
import {geography} from '../src/land11'
import {region,nextStation,outposts,lands,yields,steps,stage,settlements,isPost,giftTier,streakGifts,streakDays,type XY} from '../src/frontier'
import {corridor} from '../src/corridors'
import {districtView} from '../src/districts'
import {expansionStatus} from '../src/expansion'
import {streets} from '../src/streets'
import {begin,builtCount,rehearse} from '../src/day10'
import type {Grade} from '../src/civic'
import {samples} from '../src/calendar'
import {walkPath,lengthOf} from '../src/paths10'
import {designs,plots} from '../src/growth'
import {items,supplies} from '../src/inventory'
import {watchStatus} from '../src/watch'
import {upgrades} from '../src/renewal'
import {chooseValley,valleyBuilt,valleyEffects,valleyNames,valleyOffers,valleyPlots,valleyStages} from '../src/valley'

const el=(id:string)=>document.getElementById(id)!
const show=(id:string,value:string)=>{el(id).textContent=value}
function add<K extends keyof HTMLElementTagNameMap>(parent:HTMLElement,tag:K,text=''){
  const part=document.createElement(tag)
  part.textContent=text
  parent.append(part)
  return part
}

const params=new URLSearchParams(location.search)
const seed=Number(params.get('seed')??61)>>>0
const start=Math.min(220,Number(params.get('days'))>>>0)
const run=begin(seed,1,Number(params.get('people'))>>>0)
const {v,rewards}=run
const {civic}=v
let selected=0,trace=-1
const notes:string[]=[]
function settle(grade:Grade){
  const tier=giftTier(v),previous=v.valley.days
  rehearse(run,1,grade)
  if(previous<v.valley.days)selected=v.valley.latest
  trace=-1
  const last=civic.history[0]
  const news=civic.events.filter(text=>!civic.loss||!text.startsWith(civic.loss))
  const text=[civic.loss,...news].filter(Boolean).join('　')||last.note
  const award=last.points?'　松果 +'+last.points:''
  const gift=giftTier(v)>tier?'　连续达标的礼物 · '+streakGifts[tier]:''
  notes.unshift('第 '+v.life.day+' 天 · '+grade+award+'　'+text+gift)
  notes.length=Math.min(notes.length,6)
}
function redrawLots(){
  const offers=valleyOffers(v),picked=v.valley.choice
  const next=offers.find(p=>p.plot===picked?.plot&&p.kind===picked.kind)??offers[0]
  const board=el('lots')
  board.replaceChildren()
  valleyPlots.forEach((plot,i)=>{
    const lot=v.valley.lots.find(l=>l.plot===i)
    const phase=lot?.stage??0
    const tile=add(board,'button')
    tile.className='lot '+(phase===4?'ready':phase?'active':'')
    tile.setAttribute('aria-pressed',String(i===selected))
    tile.dataset.plot=String(i)
    tile.onclick=()=>{
      selected=i;redrawLots()
      if(closeView)drawMap()
      el('lots').querySelectorAll('button')[i].focus({preventScroll:true})
    }
    add(tile,'span',plot.name)
    add(tile,'b',lot?valleyNames[lot.kind]:offers.some(p=>p.plot===i)?'可规划':'林地')
    add(tile,'i',lot?.tier?'花灯 '+lot.tier+' 季':lot?valleyStages[phase-1]:next?.plot===i?'下次优先':'尚未动工')
    const grid=add(tile,'span')
    grid.className='gauge'
    for(let n=1;n<=4;n++)add(grid,'span').className=n<=phase?'done':''
  })
  show('count',valleyBuilt(v)+' / '+valleyPlots.length+' 处落成 · '+v.valley.festivals+' 次花灯')
  const current=v.valley.lots.find(l=>l.plot===selected)
  show('plot',valleyPlots[selected].name+(current?' · '+valleyNames[current.kind]:''))
  const options=offers.filter(p=>p.plot===selected)
  show('detail',current?current.reason+'。'+valleyEffects[current.kind]+'。':
    options.length?'点选方案可优先排进下次施工。缺人或缺料时会暂缓动工。':'村民会沿着已开垦的聚落拓展，优先接续搁置的工地。')
  const buttons=el('offers')
  buttons.replaceChildren()
  for(const item of options){
    const b=add(buttons,'button',current?'继续 · '+valleyStages[item.stage]:valleyNames[item.kind])
    b.setAttribute('aria-pressed',String(picked?.plot===selected&&picked.kind===item.kind))
    b.title=valleyEffects[item.kind]
    b.onclick=()=>{chooseValley(v,item);redrawLots()}
  }
  el('auto').hidden=!picked
  show('next',next?(picked?'你的优先项':'村民首选')+' · '+valleyPlots[next.plot].name+' / '+valleyNames[next.kind]+
    ' / '+valleyStages[next.stage]+'。'+next.reason+'。':'拓街 · '+expansionStatus(v)+'。村民按近期供需选址，施工需要达标机会、人手和材料。')
}
function row(body:HTMLElement,values:(string|number)[]){
  const item=add(body,'tr')
  for(const value of values)add(item,'td',String(value))
  return item
}
function redrawPeople(){
  const {food,foodCap,water,waterCap}=supplies(v)
  const bars=el('bars')
  bars.replaceChildren()
  function gauge(name:string,value:number,max:number){
    const label=add(bars,'label',name)
    add(label,'b',value+' / '+max)
    const bar=add(bars,'meter')
    bar.max=max;bar.value=value;bar.low=v.team.length;bar.optimum=max
    bar.setAttribute('aria-label',name)
  }
  gauge('口粮',food,foodCap)
  gauge('饮水',water,waterCap)
  show('days','按当前人数可供 '+Math.floor(Math.min(food,water)/v.team.length)+' 天')
  const ledger=el('ledger')
  ledger.replaceChildren()
  const names={grain:'粮蔬',fish:'鲜鱼',fruit:'鲜果',water:'饮水'}
  for(const id of items)row(ledger,[names[id],v.life.incoming[id],v.life.outgoing[id],v.life.stock[id]])
  const people=el('people')
  people.replaceChildren()
  let absent=0,warning=0
  for(const [name,h] of Object.entries(v.life.people)){
    const w=v.team.find(p=>p.name===name)
    const status=h.away?'离村':h.pending?'交接':w?.role??'返程'
    const person=row(people,[name+' · '+status,civic.labor.hours[name]??0,h.hunger,h.thirst,h.health,h.discontent])
    if(h.warning||h.away){person.className='alert';warning++}
    if(h.away)absent++
  }
  show('roster',v.team.length+' 人在村 · '+civic.labor.beds+' 张床位'+(absent?' · '+absent+' 人暂离':''))
  el('care').className=warning?'alert':''
  show('care',warning?'不满达 65 会预警，长期缺水缺粮可能离村。连续两天备足余粮和水可接回。':'每人每天至少各消耗一份口粮和饮水。饥渴和不满越低越好。')
  const watch=watchStatus(v)
  show('defense','防御 '+watch.defense+' / 10')
  show('guard',watch.detail)
  show('report',civic.loss||watch.report)
}
let g=region(seed)
const routes=g.stations.map((_,i)=>corridor(g,i))
const map=el('worldmap') as HTMLCanvasElement
const c=map.getContext('2d')!
const camera=(center:XY,span:number)=>{
  const scale=map.width/span
  const left=center.x-span/2,top=center.y-map.height/scale/2
  const X=(p:XY)=>Math.round((p.x-left)*scale)
  const Y=(p:XY)=>Math.round((p.y-top)*scale)
  return {scale,left,top,X,Y}
}
const overview=camera({x:g.width/2,y:g.height/2},Math.max(g.width,g.height))
let village=camera(g.center,930),framed=-1
let closeView=true

// Sample only the pixels needed by this view. No full-world texture or sprites.
function terrain(view:typeof overview){
  const colors=[[125,178,102],[241,193,122],[206,228,235],[156,145,166],[63,158,180],[246,221,159]]
  const layer=c.createImageData(map.width,map.height)
  for(let y=0;y<map.height;y++)for(let x=0;x<map.width;x++){
    const u=view.left+x/view.scale,b=view.top+y/view.scale
    const shore=g.shore(u,b)
    const shade=shore>=0?4:shore>=-8?5:g.biome(u,b)
    const j=(y*map.width+x)*4
    layer.data.set(colors[shade],j)
    layer.data[j+3]=255
  }
  return layer
}
const base=terrain(overview)
let detail:ImageData|undefined
// Keep the full village legible as the outermost occupied cells change.
function fitVillage(){
  if(framed===v.life.day)return
  const all=[...g.lots,...v.expansion.lots]
  const xs=all.map(p=>p.x),ys=all.map(p=>p.y)
  const left=Math.min(...xs),right=Math.max(...xs),top=Math.min(...ys),bottom=Math.max(...ys)
  const span=Math.max(930,right-left+184,(bottom-top+184)*map.width/map.height)
  village=camera({x:(left+right)/2,y:(top+bottom)/2},span)
  framed=v.life.day
  detail=undefined
}
const tileSize=()=>Math.min(28,Math.floor(village.scale*47))
const pins=g.stations.map((s,i)=>({
  x:Math.min(map.width-46,Math.max(46,overview.X(s))),y:overview.Y(s),i
}))
function prioritize(i:number){
  if(i<0||stage(v,i)<4)v.frontier.target=v.frontier.target===i?-1:i
  drawMap()
}
el('unpin').onclick=()=>prioritize(-1)
el('zoom').onclick=()=>{
  closeView=!closeView
  drawMap()
}
map.onclick=e=>{
  const area=map.getBoundingClientRect()
  const x=(e.clientX-area.left)/area.width*map.width,y=(e.clientY-area.top)/area.height*map.height
  if(closeView){
    const half=tileSize()
    const p=g.lots.slice(plots.length).findIndex(l=>Math.abs(village.X(l)-x)<=half&&Math.abs(village.Y(l)-y)<=half)
    if(p!==-1){selected=p;redrawLots();drawMap()}
    return
  }
  const pin=pins.find(p=>Math.abs(p.x-x)<48&&Math.abs(p.y-y)<25)
  if(pin)prioritize(pin.i)
  else if(Math.abs(x-overview.X(g.center))<76&&Math.abs(y-overview.Y(g.center))<64)el('zoom').click()
}
function drawMap(){
  if(closeView)fitVillage()
  const view=closeView?village:overview
  const {X,Y}=view
  c.putImageData(closeView?(detail??=terrain(village)):base,0,0)
  const next=nextStation(v),lots=settlements(v,g).filter(l=>!isPost(l.id))
  function pin(p:XY,size:number,color:string){
    c.fillStyle='#203f35';c.fillRect(X(p)-size-2,Y(p)-size-2,2*size+4,2*size+4)
    c.fillStyle=color;c.fillRect(X(p)-size,Y(p)-size,2*size,2*size)
  }
  function path(points:XY[],color:string,width:number){
    c.beginPath();c.moveTo(X(points[0]),Y(points[0]))
    for(const p of points)c.lineTo(X(p),Y(p))
    c.strokeStyle=color;c.lineWidth=width;c.stroke()
  }
  const plan=streets(g,v,lots)
  for(const r of plan.roads){
    path(r.points,r.material==='earth'?'#eed08b':'#fff3d2',Math.max(1.5,r.width*view.scale))
  }
  for(const court of plan.courts){
    const width=court.w*view.scale,height=court.h*view.scale
    c.fillStyle=court.stone?'#e5ceb3':'#fff3d2'
    c.fillRect(X(court)-width/2,Y(court)-height/2,width,height)
  }
  for(const [i,route] of routes.entries()){
    const phase=stage(v,i)
    if(phase<2)continue
    const line=phase===2?route.points.slice(Math.floor(route.points.length*.56)):route.points
    path(line,i===3?'#463d41':'#946c45',closeView?10:5)
    if(i===3)c.setLineDash([2,4])
    path(line,i===3?'#c6c5b7':'#f5d596',closeView?7:3)
    c.setLineDash([])
    const d=districtView(v,i)
    if(d.hamlet&&route.stop){
      path([route.stop,route.entrance],'#f5d596',3)
      pin(route.stop,3+d.hamlet,'#fcab84')
    }
    if(d.moving||d.waiting)pin(route.at(d.progress),closeView?7:4,d.cargo?'#ffdb32':'#d8ebe3')
  }
  const half=tileSize()
  c.textAlign='center';c.font='bold '+Math.min(15,Math.max(10,Math.floor(half*.6)))+'px sans-serif'
  if(closeView){
    for(const [i,l] of g.lots.slice(plots.length).entries()){
      const x=X(l),y=Y(l)
      c.strokeStyle=selected===i?'#90411c':'#e4edb0'
      c.lineWidth=selected===i?4:1
      c.strokeRect(x-half,y-half,2*half,2*half)
      if(lots.some(n=>n.id===i+plots.length))continue
      c.fillStyle='#244735';c.fillText(valleyPlots[i].name,x,y+6,2*half)
    }
  }
  const tier=giftTier(v)
  for(const l of lots){
    pin(l,closeView?Math.floor(half*.4):3,l.id===-1?'#f1773b':l.phase===4?'#fffbe9':'#efc748')
    if(closeView){
      const label=l.id===-1&&tier?streakGifts[tier-1]:l.name
      const h=Math.min(18,half)
      c.fillStyle='#214836';c.fillRect(X(l)-half,Y(l)+half-h,2*half,h)
      c.fillStyle='#fff8df';c.fillText(label,X(l),Y(l)+half-3,2*half-2)
    }
  }
  const order=civic.orders[trace]
  show('tracing',order?order.name+' · '+order.task+' · 红色标记本次行程':'')
  if(order){
    const route=walkPath(v,order.from,order.to)
    if(route.length){
      path(route,'#fff6dd',7)
      path(route,'#ac4932',3)
      pin(route[0],4,'#fffae6')
      pin(route[route.length-1],5,'#ca4a2b')
    }
  }
  const target=v.frontier.target
  if(!closeView){
    c.font='bold 18px sans-serif'
    for(const {x,y,i} of pins){
      c.fillStyle=i===target?'#8a431a':stage(v,i)===4?'#155866':'#23493b'
      c.fillRect(x-45,y-16,90,32)
      c.fillStyle='#fff8df';c.fillText(outposts[i],x,y+6)
    }
  }
  show('maptitle',closeView?'林间主村':'全境 · '+g.width+' × '+g.height)
  show('zoom',closeView?'返回全境':'看主村')
  map.setAttribute('aria-label',closeView?'主村地块示意图':'全境与四条货运路线示意图')
  show('mapnote',closeView?'橙色是村心，金色是工地，白色已落成。点选框内地块查看共建方案。':
    '点击中央营地放大主村，点击据点设置偏好。沿途粉色是卫星聚落，黄色是载货车，浅色是返程车。')
  const choice=target<0?'村民自主安排':'偏好'+outposts[target]+(next!==target?'，村民暂时另有安排':'')
  const permits=civic.pending[2]?'已有 '+civic.pending[2]+' 次施工机会':'再攒 '+(6-civic.upkeep)+' 枚松果可开工'
  const complete=outposts.every((_,i)=>stage(v,i)===4)
  show('cause',next<0?complete?'四处据点均已开通，货运仍会带动沿途发展。':'等待木桥通行，已攒下的施工机会会保留。':
    choice+' · '+outposts[next]+' · '+permits+'。')
  el('unpin').hidden=target<0
  const cargo=el('cargo')
  cargo.replaceChildren()
  for(const [i,button] of bases.entries()){
    const n=stage(v,i),d=districtView(v,i)
    button.disabled=n===4
    button.setAttribute('aria-pressed',String(target===i))
    button.textContent=lands[i]+' · '+outposts[i]+'　'+n+'/4'+(target===i?'　偏好':'')
    const status=d.waiting?'满仓待卸':d.returning?'空车返程':d.moving?'送往主村':'等候装车'
    const onDuty=Object.entries(civic.labor.posts).find(([,post])=>post===i)?.[0]??'未派班'
    const routeInfo=onDuty+' · '+status+'　'+d.reason
    add(button,'span',n===4?d.name+' · '+routeInfo:'下一步 · '+steps[n]+'　'+yields[i])
    if(n===4)row(cargo,[d.name,d.pile,d.cargo,d.delivered,d.trips,d.stopName||'—'])
  }
  const open=cargo.children.length>0
  cargo.closest('table')!.hidden=!open
  show('dispatch',open?'货到主村才入库。匠人用 2 份矿石和 1 捆木料冶炼 1 枚铁锭，再锻造成工具。':
    '据点落成后，货物会沿路运来。近六日持续到货且产业有需求时，村民可能在达标日建起卫星聚落。')
}
const bases=outposts.map((_,i)=>{
  const b=add(el('bases'),'button')
  b.onclick=()=>prioritize(i)
  return b
})
function redrawOrders(){
  const b=civic.labor
  show('hours',b.used+' / '+b.total+' 工时')
  show('wages','村中有 '+v.wood+' 捆木料、'+civic.ore+' 份矿石、'+civic.ingots+' 枚铁锭，工具还可用 '+v.pantry.tools+' 次。')
  show('pantry','面粉 '+v.pantry.flour+' 份 · 面包 '+v.pantry.rations+' 份 · 苹果 '+v.pantry.apples+' 份 · 蜂蜜 '+v.pantry.honey+' 份')
  show('backlog',b.waiting.length?'待办 · '+b.waiting.join('、'):v.life.day?'本班已完成全部派工。':'结算后可以查看每个人的工单。')
  const rows=el('orders')
  rows.replaceChildren()
  const clock=(x:number)=>{
    const m=Math.round(x*480)
    return String(8+Math.floor(m/60)).padStart(2,'0')+'∶'+String(m%60).padStart(2,'0')
  }
  const byName=new Map(v.team.map((person,i)=>[person.name,i]))
  const indices=civic.orders.map((_,i)=>i).sort((a,b)=>{
    const u=civic.orders[a],w=civic.orders[b]
    return (byName.get(u.name)??-1)-(byName.get(w.name)??-1)||u.start-w.start
  })
  for(const i of indices){
    const job=civic.orders[i]
    const journey=walkPath(v,job.from,job.to)
    const button=add(rows,'button')
    button.setAttribute('aria-pressed',String(trace===i))
    add(button,'b',job.name)
    add(button,'span',clock(job.start)+'–'+clock(job.end))
    add(button,'span',job.task+(job.cargo?' · '+job.cargo:''))
    add(button,'span',job.from===job.to?'原地':Math.ceil(lengthOf(journey)/8)+' 步')
    button.onclick=()=>{
      trace=trace===i?-1:i
      if(trace>=0)closeView=!isPost(job.from)&&!isPost(job.to)
      drawMap()
      for(const [at,entry] of Array.from(rows.children).entries())entry.setAttribute('aria-pressed',String(trace===indices[at]))
      map.scrollIntoView({block:'center'})
    }
  }
}
function render(){
  g=geography(v)
  drawMap()
  show('seed','村庄编号 '+seed)
  show('day','第 '+v.life.day+' 天')
  show('character',townName(v)+' · '+civic.identity.reason)
  show('season',seasonReport(v).join(' '))
  show('refit',refitReport(v).join(' '))
  const sky=v.climate??samples[1]
  show('weather',sky.season+' · '+sky.weather)
  show('rewards','松果 '+civic.points+' 枚 · 优秀 '+civic.excellent+' 天 · 协建累计 '+civic.bonus+'/3')
  const extra=v.expansion.lots.filter(l=>l.phase===4).length
  show('progress','已达标 '+rewards.days+' 天 · 主村 '+builtCount(v)+' 处落成 · 其中拓街 '+extra+' 处 · 出船 '+v.ship.voyages+' 次')
  const {streak,best}=v.frontier,tier=giftTier(v)
  const gift=tier?' · 村心已留存「'+streakGifts[tier-1]+'」':''
  const hint=tier<streakDays.length?' · 连续 '+streakDays[tier]+' 天可获新礼物':''
  show('streak','连续达标 '+streak+' 天 · 最长 '+best+' 天'+gift+hint)
  show('story',notes[0]??'试着完成一次主任务，看看村民会把第一根界桩插在哪里。')
  const home=v.site?designs[v.site.design].name+'已做完 '+v.site.stage+' / 5 步':
    v.renewal.site?upgrades[v.renewal.site.id].name+'已做完 '+v.renewal.site.stage+' / 3 步':
    v.lastBuilt?'最近落成'+designs[v.lastBuilt.design].name:'松果带着水粮来到溪边。'
  show('home','老村 · '+home+'　木料 '+v.wood+' 捆 · 收获 '+v.harvested+' 箱 · 渔获 '+v.caught+' 尾')
  const list=el('log')
  list.replaceChildren()
  for(const entry of notes.length?notes:['每天的结算结果会留在这里。'])add(list,'li',entry)
  redrawLots()
  redrawPeople()
  redrawOrders()
}
function advance(grade:Grade,days=1){
  for(let i=0;i<days;i++)settle(grade)
  render()
}
el('keep').onclick=()=>advance('保持')
el('complete').onclick=()=>advance('达标')
el('excellent').onclick=()=>advance('优秀')
el('rest').onclick=()=>advance('休息')
el('miss').onclick=()=>advance('失约')
el('week').onclick=()=>advance('达标',7)
el('auto').onclick=()=>{chooseValley(v,null);redrawLots()}
el('reset').onclick=()=>location.assign('?seed='+seed+'&people='+civic.identity.people)
el('shuffle').onclick=()=>location.assign('?seed='+Math.floor(Math.random()*1000000))
selected=valleyOffers(v)[0]?.plot??0
advance('达标',start)

