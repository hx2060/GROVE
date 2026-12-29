import type {Upgrade} from './renewal'

export const seasons=['春','夏','秋','冬'] as const
export type Climate={season:typeof seasons[number],weather:'晴'|'雨'|'雪',hour:number}
export function localDay(date:Date){
  return Date.UTC(date.getFullYear(),date.getMonth(),date.getDate())/86400000
}
export function climate(date:Date):Climate{
  const day=localDay(date),hour=date.getHours()+date.getMinutes()/60
  const season=seasons[Math.floor((date.getMonth()+10)%12/3)]
  const seed=Math.sin(day*43+Math.floor(hour/3)*71)*45678
  const wet=seed-Math.floor(seed)<(season==='春'?.35:.23)
  return {season,hour,weather:wet?season==='冬'?'雪':'雨':'晴'}
}
export const samples:Climate[]=[
  {season:'春',weather:'雨',hour:9},
  {season:'夏',weather:'晴',hour:12},
  {season:'秋',weather:'晴',hour:18},
  {season:'冬',weather:'雪',hour:22},
  {season:'春',weather:'晴',hour:7}
]
export const night=(a:Climate)=>a.hour>=20||a.hour<6
export class Rewards{
  days=0
  last=-1
  // A subset of completed dates, never inferred from an old keepsake balance.
  renewals=0
  preference?:Upgrade
  claim(day:number){
    if(day<=this.last)return false
    this.days++
    this.last=day
    return true
  }
}
