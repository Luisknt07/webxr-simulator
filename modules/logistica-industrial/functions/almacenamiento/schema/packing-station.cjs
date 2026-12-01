'use strict';

// Native floor storage remains responsible for placement, pallet geometry and
// forklift custody. The destination is an instance reference set in each room.
module.exports = Object.freeze({
  running:true, withPanel:false, palletize:true, palletizeLimit:1, palletCapacity:1,
  capacity:4, columns:2, rows:2, layers:1, layoutMode:'grid',
  palletType:'euro-1200x800', palletMaterial:'wood', acceptsPallets:false,
  autoRelease:false, delivery:'manual', packingRackId:'',
  packingBoxPrefix:'PACK-BOX', packingUnitPrefix:'PACK-BOTTLE-',
  packingUnitsPerBox:3, packingTargetSeconds:300
});
