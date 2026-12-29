import type {Village} from './village'
import type {Journal} from './journal'
import type {Rewards} from './calendar'
import {newRoutes} from './routes13'
import {newLegacy} from './legacy13'
import {newFree} from './free12'
import {newIdentity} from './identity11'
import {newIndustry} from './industry11'
import {newSeasons} from './seasons11'
import {newLand} from './land11'
import {newLabor} from './labor'

export type Run={v:Village,book:Journal,rewards:Rewards}
export const grades=['保持','达标','优秀','休息','失约'] as const
export type Grade=typeof grades[number]
export type Order={name:string,from:number,to:number,task:string,cargo:string,start:number,end:number}
export type Entry={day:number,grade:Grade,title:string,points:number,note:string}
export type Trip={line:number,begin:number,end:number,a:number,b:number,cargo:number}
export function newCivic(){
  return {active:false,grade:'休息' as Grade,ore:0,ingots:0,shortage:0,orders:[] as Order[],events:[] as string[],
    free:newFree(),routes:newRoutes(),legacy:newLegacy(),identity:newIdentity(),land:newLand(),industry:newIndustry(),seasons:newSeasons(),
    labor:newLabor(),defender:'',fatigue:0,pending:[0,0,0],history:[] as Entry[],points:0,
    bonus:0,excellent:0,loss:'',reason:'',trips:[] as Trip[],lastSite:-1,upkeep:0,
    names:{} as Record<string,string>,fire:false}
}
