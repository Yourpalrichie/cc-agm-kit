// Spell drops: turning a spell into a potion, scroll or wand when it's dropped on the Party Stash or on a Monk's
// Enhanced Journal item list. Uses PF1's own "Create Item for <spell>" dialog, the one character sheets show, without
// the Spell button (a stash or an encounter can't cast). Nothing changes for any other item type.
import { MODULE_ID } from "./util.mjs";

const MEJ = "monks-enhanced-journal";

/**
 * Ask which consumable to make from a spell.
 * @param {Item|object} spell  A spell item, or its data.
 * @returns {Promise<object|null>}  The new consumable's item data, or null if the dialog was closed.
 */
export async function spellToConsumable(spell) {
  const data = spell instanceof foundry.abstract.Document
    ? game.items.fromCompendium(spell, { clearFolder: true, clearSort: true })
    : foundry.utils.deepClone(spell);
  delete data._id;
  // PF1 ticks "Identified" only when the drop target is a character; tick it here too, as on a character sheet.
  const made = await pf1.documents.item.ItemSpellPF.toConsumablePrompt(data, { allowSpell: false, actor: { type: "character" } });
  return made || null;
}

export function isSpell(item) {
  return (item?.type ?? item?.data?.type) === "spell";
}

/**
 * MEJ item lists (encounter loot, shops, loot pages) only take physical items, so a dropped spell is refused with
 * "cannot add item type". Wrap MEJ's shared addItem once so a spell first goes through the potion/scroll/wand dialog.
 */
export function patchMejAddItem() {
  if ( !game.modules.get(MEJ)?.active ) return;
  const types = game.MonksEnhancedJournal?.getDocumentTypes?.() ?? {};
  const protos = new Set();
  for ( const cls of Object.values(types) ) {
    // addItem lives on MEJ's base sheet; patch whichever class in each chain defines it.
    let proto = cls?.prototype;
    while ( proto && !Object.hasOwn(proto, "addItem") ) proto = Object.getPrototypeOf(proto);
    if ( proto ) protos.add(proto);
  }
  if ( !protos.size ) return console.warn(`${MODULE_ID} | Monk's Enhanced Journal addItem not found; spell drops unchanged`);

  for ( const proto of protos ) {
    if ( proto.addItem[`${MODULE_ID}.spellPatch`] ) continue;
    const original = proto.addItem;
    const wrapped = async function(data) {
      const list = Array.isArray(data) ? data : [data];
      const out = [];
      for ( const d of list ) {
        const doc = d?.data ? null : (d?.uuid ? await fromUuid(d.uuid) : null);
        if ( !isSpell(doc ?? d?.data) ) { out.push(d); continue; }
        const made = await spellToConsumable(doc ?? d.data);
        if ( made ) out.push({ data: made });
      }
      if ( !out.length ) return [];
      return original.call(this, out);
    };
    wrapped[`${MODULE_ID}.spellPatch`] = true;
    proto.addItem = wrapped;
  }
}
