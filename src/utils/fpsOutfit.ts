export const clothingAtlas = {
  id: 'studio_fabric',
  name: 'Coastal Weaves · Atlas 4×4',
};

export const styles = {
  classic: 'Dockhand', puffer: 'Ember Down', plaid: 'Harbor Check', alpine: 'Reef Parka', custom: 'Custom',
};
export const gloves = {
  classic: 'Original', leather: 'Black leather', tan: 'Suede', knit: 'Wool', bare: 'No gloves',
};
export const cuts = { puffer: 'Puffer', plaid: 'Shirt', alpine: 'Parka' };
export const fabrics = { nylon: 'Nylon', plaid: 'Plaid', canvas: 'Canvas', camo: 'Camouflage', wool: 'Knit' };
export const cuffs = { knit: 'Jersey', fur: 'Wool lining', strap: 'Buckled leather' };
export type Outfit = {
  style: keyof typeof styles;
  gloves: keyof typeof gloves;
  skin: string;
  custom: {
    cut: keyof typeof cuts;
    fabric: keyof typeof fabrics;
    cuff: keyof typeof cuffs;
    color: string;
    trim: string;
    gloveColor: string;
  };
};

export const defaultOutfit: Outfit = {
  style: 'plaid', gloves: 'tan', skin: '#ffe6d9',
  custom: { cut: 'puffer', fabric: 'nylon', cuff: 'fur', color: '#e57636', trim: '#e0d8bf', gloveColor: '#ffffff' },
};

export const outfitKey = 'northlight.fps.wardrobe.v1';
export const wandOutfitKey = outfitKey+'.wand';
export function readOutfit(key = outfitKey): Outfit {
  try {
    const value = JSON.parse(localStorage.getItem(key) || 'null');
    const custom = value?.custom;
    if (custom && Object.hasOwn(styles, value.style) && Object.hasOwn(gloves, value.gloves)
      && Object.hasOwn(cuts, custom.cut) && Object.hasOwn(fabrics, custom.fabric)
      && Object.hasOwn(cuffs, custom.cuff) && [value.skin, custom.color, custom.trim, custom.gloveColor]
        .every(color => typeof color === 'string' && /^#[\da-f]{6}$/i.test(color))) return value;
  } catch { /* Use the original outfit when storage is unavailable. */ }
  return key===wandOutfitKey
    ? {...defaultOutfit,style:'alpine',gloves:'knit',skin:'#fff4ef'}
    : defaultOutfit;
}

// Cells in the winter atlas, numbered from the upper left.
export const cloth = {
  nylon: 0, redPlaid: 1, canvas: 2, fur: 3, leather: 4, suede: 5, rib: 6, wool: 7,
  skin: 8, nail: 9, black: 10, strap: 11, olive: 12, metal: 13, camo: 14, plaid: 15,
};
export function sleeveStyle(outfit: Outfit) {
  const custom = outfit.custom;
  switch (outfit.style) {
    case 'puffer': return { cut: 'puffer', cell: cloth.nylon, color: '#cb6435', cuff: 'knit', trim: '#502c40' };
    case 'plaid': return { cut: 'plaid', cell: cloth.redPlaid, color: '#dd9961', cuff: 'strap', trim: '#ac7e63' };
    case 'alpine': return { cut: 'alpine', cell: cloth.camo, color: '#329790', cuff: 'fur', trim: '#f5eddc' };
    case 'custom': return { ...custom, cell: cloth[custom.fabric] };
    case 'classic': return null;
  }
}
