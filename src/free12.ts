import {newShipments} from './supply12'
import {newCrew} from './crew12'

export type Prospect={key:string,name:string,reason:string,weight:number,days:number}
export type Start={day:number,grant:number,id:number,name:string,reason:string,who:string,role:string}
export function newFree(){
  return {
    active:false,crew:newCrew(),shipments:newShipments(),since:0,spent:0,issued:0,carried:0,
    note:'先看营地里的食水、手艺和工作，再决定第一处落址。',
    founders:[] as string[],recent:[] as string[][],ideas:[] as Prospect[],starts:[] as Start[],
    wish:'',quiet:0,from:0
  }
}
