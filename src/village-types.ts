// Descriptive attributes used by both the simulation and the optional renderer.
export type HumanHairStyle = 'bowlhair' | 'curlyhair' | 'longhair' | 'mophair' | 'shorthair' | 'spikeyhair';
export type HumanAction =
  | 'idle' | 'walk' | 'run' | 'hammer' | 'dig' | 'water' | 'axe' | 'cast' | 'attack' | 'hurt'
  | 'carry' | 'mining' | 'doing' | 'reeling' | 'caught' | 'jump' | 'waiting' | 'roll' | 'death';
export type CropKind =
  | 'beetroot' | 'carrot' | 'cabbage' | 'kale'
  | 'cauliflower' | 'parsnip' | 'potato' | 'pumpkin' | 'radish' | 'sunflower' | 'wheat';

export type StructureSpriteKey =
  | 'anvil_station'
  | 'bridge_h'
  | 'camp_crates'
  | 'fishing_pier'
  | 'granary_orange'
  | 'house_blue'
  | 'house_green'
  | 'house_orange'
  | 'house_red'
  | 'manor_blue'
  | 'manor_red'
  | 'market_crates'
  | 'mine_cart'
  | 'ranch_pen'
  | 'soil_tilled'
  | 'stone_well'
  | 'watchtower_purple';
