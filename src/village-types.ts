// Descriptive attributes used by both the simulation and the optional renderer.
export type HumanHairStyle = 'bowlhair' | 'curlyhair' | 'longhair' | 'mophair' | 'shorthair' | 'spikeyhair';
export type HumanAction =
  | 'idle' | 'walk' | 'run' | 'hammer' | 'dig' | 'water' | 'axe' | 'cast' | 'attack' | 'hurt'
  | 'carry' | 'mining' | 'doing' | 'reeling' | 'caught' | 'jump' | 'waiting' | 'roll' | 'death';
export type CropKind =
  | 'beetroot' | 'carrot' | 'cabbage' | 'kale'
  | 'cauliflower' | 'parsnip' | 'potato' | 'pumpkin' | 'radish' | 'sunflower' | 'wheat';
