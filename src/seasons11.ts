import {seasons,type Climate} from './calendar'
import {supplies} from './inventory'
import type {Village} from './village'

const span=21
type Season=Climate['season']
const notes:Record<Season,string>={
  春:'春雨润田，露地收成增加',
  夏:'盛夏增饮，晴日露地易旱',
  秋:'秋收增产，宜为过冬储粮',
  冬:'冬日加餐，雪天露地减产'
}

export function demoClimate(day:number):Climate{
  const n=Math.max(0,Math.trunc(day)-1),index=Math.floor(n/span)%seasons.length
  const season=seasons[index]
  // Weather is independent of the map, roster and performance. Rehearsals
  // of equal duration see the same climate across all comparison runs.
  const wet=(n*17+Math.floor(n/span)*11)%47<[18,8,11,15][index]
  return {season,weather:wet?season==='冬'?'雪':'雨':'晴',hour:12}
}

export function newSeasons(){
  return {
    day:0,season:'' as Season|'',weather:'' as Climate['weather']|'',
    people:0,food:0,water:0,servedFood:0,servedWater:0,bread:0,
    shortage:0,tight:0
  }
}

// Baseline shares come first. There is one extra water round for each pair
// on hot days or group of four on rainy summer days, and hot meals in winter.
function portions(n:number,climate?:Climate){
  const food=n+(climate?.season==='冬'?Math.floor(n/(climate.weather==='雪'?2:3)):0)
  const water=n+(climate?.season==='夏'?Math.floor(n/(climate.weather==='雨'?4:2)):0)
  return {food,water}
}
export function demand(v:Village,n=v.team.length){
  return portions(n,v.civic?.active?v.climate:undefined)
}

// The base already includes the winter reduction shared with the planner.
// Sheltered fields and tool upgrades apply their own benefits to this yield.
export function seasonalYield(v:Village,field:number,base:number){
  const c=v.climate
  if(!v.civic?.active||!c)return base
  if(c.season==='春'&&c.weather==='雨'||c.season==='秋')return base+1
  if(c.season==='冬'&&c.weather==='雪'||c.season==='夏'&&c.weather==='晴'&&(field+v.life.day)%2===0)
    return Math.max(1,base-1)
  return base
}

export function beginSeason(v:Village){
  const c=v.climate,s=v.civic.seasons
  if(!c||s.day===v.life.day)return
  if(s.season!==c.season)v.civic.events.push(notes[c.season]+'。')
  s.day=v.life.day;s.season=c.season;s.weather=c.weather
  s.bread=0;s.people=0;s.food=0;s.water=0;s.servedFood=0;s.servedWater=0
}

// This is a record of the crew before departures and new arrivals; the
// number of beds or diners next morning is allowed to differ.
export function seasonMeals(v:Village,n:number,food:number,water:number,bread:number){
  const s=v.civic.seasons
  if(!v.climate||s.day!==v.life.day||!s.season)return
  const need=demand(v,n)
  s.people=n;s.food=need.food;s.water=need.water
  s.servedFood=food;s.servedWater=water;s.bread=bread
  const missed=food<s.food||water<s.water
  const stock=supplies(v)
  const low=stock.food<2*s.food||stock.water<2*s.water
  if(missed)v.civic.events.push('本班仍缺口粮 '+(s.food-food)+' 份、饮水 '+(s.water-water)+' 份。先保障每人一份。')
  else if(s.shortage)v.civic.events.push('本班食水恢复足额供应。')
  else if(low&&!s.tight)v.civic.events.push((stock.food<2*s.food?'口粮':'饮水')+'结余不足两班，留意补给。')
  s.shortage=missed?s.shortage+1:0
  s.tight=low?s.tight+1:0
}

export function seasonReport(v:Village){
  const s=v.civic.seasons
  if(!s.day||!s.season)return ['下一次记录后，将按当日季节安排食水和收成。']
  const {food,water}=supplies(v),next=demand(v)
  const reserve=(n:number,need:number)=>Math.floor(10*n/Math.max(1,need))/10
  const lowFood=food<2*next.food,lowWater=water<2*next.water
  const alert=s.shortage?'连续 '+s.shortage+' 班食水未足额供应':lowFood||lowWater?
    (lowFood&&lowWater?'食水':lowFood?'口粮':'饮水')+'不足两班，优先补给':'食水足够应付两班'
  return [
    s.season+' · '+s.weather+'　'+notes[s.season],
    s.people+' 人共需口粮 '+s.food+'、饮水 '+s.water+'。实供 '+s.servedFood+'、'+s.servedWater+(s.bread?'，含 '+s.bread+' 份应急餐包':'')+'。',
    '按当前人数和天气，库存可供餐 '+reserve(food,next.food)+' 班、供水 '+reserve(water,next.water)+' 班。',
    alert+(v.civic.routes?.enabled&&v.pantry.rations?'。另存有 '+v.pantry.rations+' 份应急餐包，普通库存不足时可用。':'')
  ]
}

export function validSeasons(v:Village){
  const s=v.civic.seasons
  if(!s||![s.day,s.people,s.food,s.water,s.servedFood,s.servedWater,s.bread,s.shortage,s.tight]
    .every(n=>Number.isSafeInteger(n)&&n>=0))return false
  if(!s.day)return v.civic.identity?.days===0&&Object.entries(newSeasons()).every(([k,n])=>s[k as keyof typeof s]===n)
  if(s.day!==v.life.day||!s.season||!seasons.includes(s.season)||s.season!==v.climate?.season||
    !s.weather||!['晴','雨','雪'].includes(s.weather)||s.weather!==v.climate.weather||!Number.isFinite(v.climate.hour)||v.climate.hour<0||v.climate.hour>=24||
    s.weather==='雪'&&s.season!=='冬'||s.shortage>s.day||s.tight>s.day)return false
  const req=demand(v,s.people),b=v.civic.labor
  return s.people>0&&s.people*8===b.total&&s.food===req.food&&s.water===req.water&&
    s.servedFood<=s.food&&s.bread<=s.servedFood&&s.servedWater<=s.water&&
    b.food===Math.min(s.servedFood,s.people)&&b.water===Math.min(s.servedWater,s.people)&&
    (s.shortage>0)===(s.food>s.servedFood||s.water>s.servedWater)
}
