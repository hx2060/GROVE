export const valleyKinds=['granary','cistern','clinic','guard','garden','market','lodge','mill'] as const
export type ValleyKind=typeof valleyKinds[number]
export const valleyNames:Record<ValleyKind,string>={
  granary:'丰穗粮仓',cistern:'山泉水池',clinic:'山草药舍',guard:'瞭望哨塔',
  garden:'四季菜圃',market:'溪岸集市',lodge:'松间客舍',mill:'河谷磨坊'
}
export const valleyEffects:Record<ValleyKind,string>={
  granary:'扩大粮食储备，给丰收留出余地',cistern:'扩充水仓，结算时补充清水',
  clinic:'养伤疗病，缓和不满',guard:'让村民受训值守，抵御劫掠',
  garden:'结算时向村里供应果蔬',market:'用富余物资换回短缺的口粮或饮水',
  lodge:'村民休养时恢复更多健康',mill:'加工谷物，增加每批口粮'
}
