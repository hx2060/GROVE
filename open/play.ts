import {Village} from '../src/village'
import {Rewards,samples} from '../src/calendar'
import {Journal,resumeEarned,type Result} from '../src/journal'
import {designs,plots} from '../src/growth'
import {items,supplies} from '../src/livelihood'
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
const start=Math.min(55,Number(params.get('days'))>>>0)
const v=new Village(0,seed)
const book=new Journal(),rewards=new Rewards()
let selected=0
const notes:string[]=[]
function chooseWeather(){
  v.climate=samples[(v.life.day+seed)%samples.length]
}
function settle(result:Result){
  const day=v.life.day+1
  book.roll(day)
  if(!book.current.title)book.plan('沙盘中的主任务',true)
  if(!book.settle(result,day,rewards,v)){
    show('story','村民正在收尾，请稍后再试。')
    return
  }
  // Advance ordinary reservations, cargo handoffs and raids on the same clock
  // as the village. Only the journal awards progress to a new date.
  for(let i=0;i<2400;i++){
    v.step()
    if(!v.incident&&v.work==='idle'&&!resumeEarned(v,rewards)&&i>=239)break
  }
  const lot=v.valley.lots.find(p=>p.plot===v.valley.latest)
  let text=''
  if(result==='完成'&&lot){
    selected=lot.plot
    const action=lot.tier?'布置第 '+lot.tier+' 季花灯':valleyStages[lot.stage-1]
    text=lot.worker+'在'+valleyPlots[lot.plot].name+'推进'+valleyNames[lot.kind]+' · '+action
  }else if(result==='失约')text=v.connected?watchStatus(v).report:'木桥尚未开放，村子平安。'
  else text='村民照常吃喝、歇息与劳作，工地进度保留。'
  notes.unshift('第 '+day+' 天 · '+result+'　'+text)
  notes.length=Math.min(notes.length,6)
  chooseWeather()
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
    options.length?'点选方案，指定下次达标的工序。也可以交给村民自主安排。':'村民会沿着已开垦的聚落拓展，优先接续搁置的工地。')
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
    ' / '+valleyStages[next.stage]+'。'+next.reason+'。':'远谷已建满。每次达标可为村中一处新添花灯。')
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
    const person=row(people,[name+' · '+status,h.hunger,h.thirst,h.health,h.discontent])
    if(h.warning||h.away){person.className='alert';warning++}
    if(h.away)absent++
  }
  show('roster',v.team.length+' 人在村'+(absent?' · '+absent+' 人暂离':''))
  el('care').className=warning?'alert':''
  show('care',warning?'不满达 65 会预警，长期缺水缺粮可能离村。连续两天备足余粮和水可接回。':'每人每天消耗一份口粮和饮水。饥渴和不满越低越好。')
  const watch=watchStatus(v)
  show('defense','防御 '+watch.defense+' / 10')
  show('guard',watch.detail)
  show('report',watch.report)
}
function render(){
  show('seed','村庄编号 '+seed)
  show('day','第 '+(v.life.day+1)+' 天')
  show('weather',v.climate!.season+' · '+v.climate!.weather)
  show('progress','已达标 '+rewards.days+' 天 · 老村 '+v.level+' / '+plots.length+' 处落成 · 出船 '+v.ship.voyages+' 次')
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
}
function advance(result:Result,days=1){
  for(let i=0;i<days;i++)settle(result)
  render()
}
el('complete').onclick=()=>advance('完成')
el('rest').onclick=()=>advance('休息')
el('miss').onclick=()=>advance('失约')
el('week').onclick=()=>advance('完成',7)
el('auto').onclick=()=>{chooseValley(v,null);redrawLots()}
el('reset').onclick=()=>location.assign('?seed='+seed)
el('shuffle').onclick=()=>location.assign('?seed='+Math.floor(Math.random()*1000000))
chooseWeather()
selected=valleyOffers(v)[0]?.plot??0
advance('完成',start)
