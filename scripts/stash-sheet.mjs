// Party Stash sheet: a plain, easy-to-read view of the stash. One item list (name, qty, sell value, where it came
// from), coins at the top, and the loot divider one click away. PF1's own loot sheet is still available from the header.
import { MODULE_ID } from "./util.mjs";
import { STASH_SHEET, purse, coinText, physicalItems, playerName, isUnidentified, handoutTargets, handoutLog,
  handOutItem, undoHandout, clearHandouts, sellAll, sellPreview, SELL_SHARES } from "./loot-divider.mjs";
import { spellToConsumable } from "./spell-consumable.mjs";

const { HandlebarsApplicationMixin, DialogV2 } = foundry.applications.api;
const { ActorSheetV2 } = foundry.applications.sheets;
const DENOMS = ["pp", "gp", "sp", "cp"];
const PF1_LOOT_SHEET = "pf1.ActorSheetPFNPCLoot";

export class StashSheet extends HandlebarsApplicationMixin(ActorSheetV2) {
  static DEFAULT_OPTIONS = {
    classes: ["agm-stash"],
    position: { width: 480, height: 620 },
    window: {
      resizable: true,
      icon: "fa-solid fa-treasure-chest",
      controls: [{ action: "pf1Sheet", icon: "fa-solid fa-table-list", label: "Open PF1's loot sheet", ownership: "OWNER" }]
    },
    form: { submitOnChange: true },
    actions: {
      openItem: StashSheet.#onOpenItem,
      undoHandout: StashSheet.#onUndoHandout,
      clearHandouts: StashSheet.#onClearHandouts,
      deleteItem: StashSheet.#onDeleteItem,
      sell: StashSheet.#onSell,
      pf1Sheet: StashSheet.#onPf1Sheet,
      toggleGivenList: StashSheet.#onToggleGivenList
    }
  };

  static PARTS = {
    body: { template: `modules/${MODULE_ID}/templates/stash-sheet.hbs`, scrollable: [".as-items"] }
  };

  get title() {
    return this.actor.name;
  }

  /** Show handed-out items too. Not saved. */
  #showGiven = false;

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const stash = this.actor;
    const isGM = game.user.isGM;
    const mult = stash.getFlag("pf1", "sellMultiplier") || 0.5;
    const all = physicalItems(stash).map((i) => {
      // Players see unidentified items by their unidentified name and price.
      const unid = isUnidentified(i);
      const hide = unid && !isGM;
      const sell = i.getValue({ sellValue: mult, recursive: true, forceUnidentified: hide });
      const src = i.getFlag(MODULE_ID, "lootSource") ?? {};
      return {
        id: i.id,
        name: hide ? playerName(i) : i.name,
        unidName: isGM && unid ? playerName(i) : null,
        img: i.img,
        qty: i.system.quantity ?? 1,
        sell: pf1.utils.limitPrecision(sell, 2),
        from: src.encounter ?? src.token ?? ""
      };
    }).sort((a, b) => a.name.localeCompare(b.name));
    const open = all;
    const given = isGM ? handoutLog(stash).map((e) => ({
      id: e.id, name: e.name, img: e.img, qty: e.qty, to: e.to, from: e.from,
      when: new Date(e.at).toLocaleDateString(undefined, { month: "short", day: "numeric" }),
      canUndo: !!e.data,
      sold: !!e.sold
    })) : [];
    const coins = purse(stash);
    return Object.assign(context, {
      stash,
      isGM,
      coins: DENOMS.map((d) => ({ key: d, value: coins[d] })),
      coinText: coinText(coins),
      items: open,
      given: this.#showGiven ? given : [],
      givenCount: given.length,
      showGiven: this.#showGiven,
      sellShare: isGM ? sellPreview(stash).share / 100 : 0,
      sellShares: SELL_SHARES,
      pcs: isGM ? handoutTargets() : [],
      sellTotal: pf1.utils.limitPrecision(open.reduce((n, i) => n + i.sell, 0), 2)
    });
  }

  async _onRender(context, options) {
    await super._onRender(context, options);
    // Drag an item out onto a character sheet to hand it over.
    for ( const row of this.element.querySelectorAll(".as-item[data-item-id]") ) {
      row.setAttribute("draggable", "true");
      row.addEventListener("dragstart", (ev) => {
        const item = this.actor.items.get(row.dataset.itemId);
        if ( item ) ev.dataTransfer.setData("text/plain", JSON.stringify(item.toDragData()));
      });
    }
    // Pick a PC to hand an item to: it leaves the stash and goes in the handed-out history.
    for ( const select of this.element.querySelectorAll("select.as-give") ) {
      select.addEventListener("change", async (ev) => {
        ev.stopPropagation(); // not part of the coin form
        const item = this.actor.items.get(select.closest("[data-item-id]")?.dataset.itemId);
        const actorId = select.value;
        select.value = "";
        if ( item && actorId ) {
          try { await handOutItem(item, actorId); }
          catch (err) { ui.notifications.error(`Hand out failed: ${err.message}`); }
        }
      });
      select.addEventListener("mousedown", (ev) => ev.stopPropagation()); // don't start a row drag
    }
  }

  /** Only coin inputs are in the form; keep them whole and non-negative. */
  _prepareSubmitData(event, form, formData, updateData) {
    const data = super._prepareSubmitData(event, form, formData, updateData);
    for ( const d of DENOMS ) {
      const key = `system.currency.${d}`;
      const v = foundry.utils.getProperty(data, key);
      if ( v !== undefined ) foundry.utils.setProperty(data, key, Math.max(0, Math.floor(Number(v) || 0)));
    }
    return data;
  }

  /**
   * Dropping an item in copies it into the stash (the default actor-sheet behavior), marked as added by hand.
   * A dropped spell asks for a potion, scroll or wand first, like a character sheet does.
   */
  async _onDropItem(event, item) {
    if ( !this.actor.isOwner || !item || item.parent === this.actor ) return null;
    let data;
    if ( item.type === "spell" ) {
      data = await spellToConsumable(item);
      if ( !data ) return null;
    } else if ( item.isPhysical ) {
      data = item.toObject();
    } else return null;
    delete data._id;
    data.system.equipped = false;
    foundry.utils.setProperty(data, `flags.${MODULE_ID}.lootSource`, { token: "added by hand", at: Date.now() });
    return this.actor.createEmbeddedDocuments("Item", [data]);
  }

  static #item(target) {
    return this.actor.items.get(target.closest("[data-item-id]")?.dataset.itemId);
  }

  static #onOpenItem(event, target) {
    StashSheet.#item.call(this, target)?.sheet.render(true);
  }

  static async #onUndoHandout(event, target) {
    const id = target.closest("[data-handout]")?.dataset.handout;
    if ( id ) await undoHandout(this.actor, id);
  }

  static async #onClearHandouts() {
    await clearHandouts(this.actor);
  }

  static async #onDeleteItem(event, target) {
    const item = StashSheet.#item.call(this, target);
    if ( !item ) return;
    const ok = await DialogV2.confirm({
      window: { title: "Remove from stash" },
      content: `<p>Remove <strong>${foundry.utils.escapeHTML(item.name)}</strong> from the Party Stash? This deletes it.</p>`
    });
    if ( ok ) await item.delete();
  }

  static #onToggleGivenList() {
    this.#showGiven = !this.#showGiven;
    this.render();
  }

  static async #onSell() {
    try { await sellAll(this.actor); }
    catch (err) { ui.notifications.error(`Sell failed: ${err.message}`); }
  }

  /** PF1's own loot sheet, opened once without changing the stash's chosen sheet. */
  static #onPf1Sheet() {
    const cls = CONFIG.Actor.sheetClasses.npc?.[PF1_LOOT_SHEET]?.cls;
    if ( !cls ) return ui.notifications.warn("PF1's loot sheet isn't available.");
    new cls(this.actor).render(true);
  }
}

export function registerStashSheet() {
  foundry.applications.apps.DocumentSheetConfig.registerSheet(Actor, MODULE_ID, StashSheet, {
    types: ["npc"], makeDefault: false, label: "Party Stash (simple)"
  });
}

/** Once per world: move an existing Party Stash from PF1's loot sheet to ours. The GM can switch back in Sheet config. */
export async function migrateStashSheet(stash) {
  if ( !game.user.isGM || !stash || stash.getFlag(MODULE_ID, "stashSheetSet") ) return;
  const update = { [`flags.${MODULE_ID}.stashSheetSet`]: true };
  if ( stash.getFlag("core", "sheetClass") === PF1_LOOT_SHEET ) update["flags.core.sheetClass"] = STASH_SHEET;
  await stash.update(update);
}
