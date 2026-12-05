// Monk's Enhanced Journal bridge: a "Send to Party Stash" button on MEJ encounter entries' Loot tab.
// Copies the encounter's remaining loot items and coins into the Party Stash, then marks them handed out in MEJ
// (remaining 0, coins 0), the same way MEJ's own "Assign loot" does. Only runs when MEJ is active.
import { MODULE_ID } from "./util.mjs";
import { ensureStash, coinText } from "./loot-divider.mjs";

const MEJ = "monks-enhanced-journal";
const DENOMS = ["pp", "gp", "sp", "cp"];

/** A coin amount from MEJ: a number, or a dice formula such as "2d6*10". */
async function coinValue(v) {
  if ( typeof v === "string" && /d/i.test(v) ) {
    const roll = await new Roll(v).evaluate();
    return Math.max(0, Math.floor(roll.total));
  }
  return Math.max(0, Math.floor(Number(v) || 0));
}

/**
 * Send an encounter page's loot to the Party Stash.
 * @param {JournalEntryPage} page  An MEJ encounter page.
 * @returns {Promise<{items: number, coins: object}|null>}
 */
export async function sendEncounterLootToStash(page) {
  if ( !game.user.isGM ) throw new Error("GM only");
  const items = foundry.utils.duplicate(page.getFlag(MEJ, "items") || {});
  const currency = page.getFlag(MEJ, "currency") || {};
  const source = { encounter: page.name, uuid: page.uuid, at: Date.now() };

  const itemData = [];
  for ( const item of Object.values(items) ) {
    const mej = item.flags?.[MEJ] ?? {};
    const count = Number(mej.remaining) || 0;
    if ( count <= 0 ) continue;
    const data = foundry.utils.duplicate(item);
    delete data._id;
    delete data.uuid;
    delete data.sort;
    delete data.flags[MEJ];
    data.system.quantity = (Number(data.system?.quantity) || 1) * count;
    data.system.equipped = false;
    data.system.carried = true;
    foundry.utils.setProperty(data, `flags.${MODULE_ID}.lootSource`, source);
    itemData.push(data);
    foundry.utils.mergeObject(mej, { remaining: 0, received: "Party Stash", assigned: true });
    item.flags[MEJ] = mej;
  }

  const coins = {};
  for ( const d of DENOMS ) coins[d] = await coinValue(currency[d]);
  const anyCoins = DENOMS.some((d) => coins[d] > 0);

  if ( !itemData.length && !anyCoins ) {
    ui.notifications.warn("Party Stash: this encounter has no loot left to send.");
    return null;
  }

  const stash = await ensureStash();
  if ( itemData.length ) await stash.createEmbeddedDocuments("Item", itemData);
  if ( anyCoins ) {
    const have = stash.system.currency ?? {};
    const total = Object.fromEntries(DENOMS.map((d) => [d, (Math.floor(Number(have[d]) || 0)) + coins[d]]));
    await stash.update({ "system.currency": total });
  }

  await page.setFlag(MEJ, "items", items);
  await page.setFlag(MEJ, "currency", Object.fromEntries(Object.keys(currency).map((k) => [k, 0])));

  const what = [itemData.length ? `${itemData.length} item${itemData.length === 1 ? "" : "s"}` : null, anyCoins ? coinText(coins) : null].filter(Boolean).join(" and ");
  ui.notifications.info(`Party Stash: added ${what} from ${page.name}.`);
  return { items: itemData.length, coins };
}

/** Render hooks MEJ fires for an encounter page, in its own journal window or as a plain page sheet. */
export const ENCOUNTER_RENDER_HOOKS = ["renderEnhancedJournal", "renderEncounterSheet", "renderJournalPageSheet"];

/** Add the button next to MEJ's own "Assign loot". */
export function onRenderEncounterSheet(app, html) {
  if ( !game.user.isGM ) return;
  const page = app.subsheet?.document ?? app.document;
  if ( !(page instanceof JournalEntryPage) || page.getFlag(MEJ, "type") !== "encounter" ) return;
  const root = html instanceof HTMLElement ? html : (html?.[0] ?? app.element);
  const group = root?.querySelector(".encounter-items header .button-group");
  if ( !group || group.querySelector(".agm-to-stash") ) return;
  const button = document.createElement("a");
  button.className = "item-control agm-to-stash";
  button.dataset.tooltip = "Send loot and coins to the Party Stash";
  button.style.marginRight = "4px";
  button.innerHTML = '<i class="fa-solid fa-treasure-chest"></i>';
  button.addEventListener("click", async (event) => {
    event.preventDefault();
    event.stopPropagation();
    try {
      await sendEncounterLootToStash(page);
    } catch(err) {
      console.error(`${MODULE_ID} | send to Party Stash failed`, err);
      ui.notifications.error("Party Stash: couldn't send the loot. See the console.");
    }
  });
  const assign = group.querySelector(".assign-items");
  if ( assign ) assign.after(button);
  else group.prepend(button);
}
