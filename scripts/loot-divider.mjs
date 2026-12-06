// Loot divider: a Party Stash actor, a "Room cleared" sweep of defeated NPCs on the scene, and an even coin split
// posted to chat. Never deletes anything: items are copied into the stash, coins are moved (NPC set to 0, stash
// increased), and swept tokens are flagged so they aren't swept twice.
import { MODULE_ID } from "./util.mjs";

const { ApplicationV2, HandlebarsApplicationMixin, DialogV2 } = foundry.applications.api;

const DENOMS = ["pp", "gp", "sp", "cp"];
const STASH_NAME = "Party Stash";
/** Our simple stash sheet (scripts/stash-sheet.mjs). PF1's loot sheet stays one click away from it. */
export const STASH_SHEET = `${MODULE_ID}.StashSheet`;

/* ---------------------------------------- */
/*  Stash and sweep logic                   */
/* ---------------------------------------- */

/** The world's Party Stash actor (flagged), if one exists. */
export function getStash() {
  return game.actors.find((a) => a.getFlag(MODULE_ID, "partyStash")) ?? null;
}

/**
 * Find or create the Party Stash: a PF1 NPC actor shown with our stash sheet (PF1 11.11 has no separate loot actor type).
 * @returns {Promise<Actor>}
 */
export async function ensureStash() {
  const existing = getStash();
  if ( existing ) return existing;
  if ( !game.user.isGM ) throw new Error("GM only");
  const stash = await Actor.implementation.create({
    name: STASH_NAME,
    type: "npc",
    img: "icons/svg/chest.svg",
    prototypeToken: { name: STASH_NAME, actorLink: true },
    flags: {
      core: { sheetClass: STASH_SHEET },
      pf1: { sellMultiplier: 0.5 },
      [MODULE_ID]: { partyStash: true }
    }
  });
  ui.notifications.info(`Loot divider: created the "${STASH_NAME}" actor.`);
  return stash;
}

/** Coins on an actor, both weighted and weightless purses, as {pp, gp, sp, cp}. */
export function purse(actor, key = "currency") {
  const c = actor.system[key] ?? {};
  return Object.fromEntries(DENOMS.map((d) => [d, Math.max(0, Math.floor(Number(c[d]) || 0))]));
}

export function addCoins(a, b) {
  return Object.fromEntries(DENOMS.map((d) => [d, (a[d] || 0) + (b[d] || 0)]));
}

export function coinsInCopper(c) {
  const rate = pf1.config.currency.rate;
  return DENOMS.reduce((n, d) => n + ((c[d] || 0) * (rate[d] ?? 1)), 0);
}

export function coinText(c) {
  const parts = DENOMS.filter((d) => c[d]).map((d) => `${c[d]} ${d}`);
  return parts.length ? parts.join(", ") : "0 gp";
}

/**
 * Unidentified to players: not identified and given an unidentified name. PF1 shows players the real name when the
 * unidentified name is blank, and API-created items default to identified: false, so the name is what counts.
 */
export function isUnidentified(item) {
  return item.system.identified === false && !!item.system.unidentified?.name;
}

export function playerName(item) {
  return isUnidentified(item) ? item.system.unidentified.name : item.name;
}

export function physicalItems(actor) {
  return actor.items.filter((i) => i.isPhysical && (i.system.quantity ?? 1) > 0);
}

/** Whether a token has already been swept. Linked NPCs are also flagged on the actor, so twin tokens aren't double-swept. */
export function isLooted(tokenDoc) {
  if ( tokenDoc.getFlag(MODULE_ID, "looted") ) return true;
  return !!(tokenDoc.actorLink && tokenDoc.actor?.getFlag(MODULE_ID, "looted"));
}

/** Defeated = HP at or below 0 (on a creature with HP), the dead/defeated status, or a defeated combatant. */
export function isDefeated(tokenDoc) {
  const actor = tokenDoc.actor;
  if ( !actor ) return false;
  const hp = actor.system.attributes?.hp;
  if ( hp?.max > 0 && (hp.value ?? 0) <= 0 ) return true;
  if ( actor.statuses.has(CONFIG.specialStatusEffects.DEFEATED) ) return true;
  return !!tokenDoc.combatant?.isDefeated;
}

/** Tokens a sweep may take loot from: NPCs not owned by players, not the stash itself, not yet swept. */
function lootable(tokenDoc) {
  const actor = tokenDoc.actor;
  if ( !actor || actor.type !== "npc" || actor.hasPlayerOwner ) return false;
  if ( actor.getFlag(MODULE_ID, "partyStash") ) return false;
  return !isLooted(tokenDoc);
}

/** What a token would give up: its physical items and all its coins. */
function lootOf(tokenDoc) {
  const actor = tokenDoc.actor;
  const coins = addCoins(purse(actor, "currency"), purse(actor, "altCurrency"));
  return { token: tokenDoc, items: physicalItems(actor), coins };
}

/**
 * Defeated, unswept NPC tokens on a scene and what each holds.
 * @param {Scene} [scene]
 */
export function roomLoot(scene = canvas.scene) {
  if ( !scene ) return [];
  return scene.tokens.filter((t) => lootable(t) && isDefeated(t)).map(lootOf);
}

/**
 * Sweep tokens into the Party Stash. Copies items, moves coins, flags each token looted. Never deletes.
 * @param {TokenDocument[]} tokens
 * @returns {Promise<{tokens: number, items: number, coins: object}>}
 */
export async function sweepTokens(tokens) {
  if ( !game.user.isGM ) throw new Error("GM only");
  const stash = await ensureStash();
  const seenActors = new Set();
  const itemData = [];
  let moved = { pp: 0, gp: 0, sp: 0, cp: 0 };
  let swept = 0;

  for ( const tokenDoc of tokens ) {
    if ( !lootable(tokenDoc) ) continue;
    const actor = tokenDoc.actor;
    // Two tokens of one linked actor share an inventory: take it once.
    const shared = tokenDoc.actorLink && seenActors.has(actor.id);
    if ( tokenDoc.actorLink ) seenActors.add(actor.id);
    const { items, coins } = shared ? { items: [], coins: {} } : lootOf(tokenDoc);
    const source = { token: tokenDoc.name, scene: tokenDoc.parent?.name ?? "", at: Date.now() };

    for ( const item of items ) {
      const data = item.toObject();
      delete data._id;
      delete data.sort;
      data.system.equipped = false;
      data.system.carried = true;
      foundry.utils.setProperty(data, `flags.${MODULE_ID}.lootSource`, source);
      itemData.push(data);
    }
    if ( coinsInCopper(coins) > 0 ) {
      moved = addCoins(moved, coins);
      const zero = Object.fromEntries(DENOMS.map((d) => [d, 0]));
      await actor.update({ "system.currency": zero, "system.altCurrency": zero });
    }
    const record = { ...source, items: items.length, coins };
    await tokenDoc.setFlag(MODULE_ID, "looted", record);
    if ( tokenDoc.actorLink && !shared ) await actor.setFlag(MODULE_ID, "looted", record);
    swept++;
  }

  if ( itemData.length ) await stash.createEmbeddedDocuments("Item", itemData);
  if ( coinsInCopper(moved) > 0 ) {
    await stash.update({ "system.currency": addCoins(purse(stash), moved) });
  }
  return { tokens: swept, items: itemData.length, coins: moved };
}

/** Clear the looted flag so a token can be swept again (e.g. after the GM gives it more gear). */
export async function unmarkLooted(tokenDoc) {
  await tokenDoc.unsetFlag(MODULE_ID, "looted");
  if ( tokenDoc.actorLink ) await tokenDoc.actor?.unsetFlag(MODULE_ID, "looted");
}

/* ---------------------------------------- */
/*  Handing out and clearing                */
/* ---------------------------------------- */

const HANDOUTS = "handouts";

/**
 * A spiritualist's phantom (Hama's phantoms are character actors): flagged by our phantom import, or built with
 * PF1's Phantom class or race template. Phantoms don't get loot.
 */
export function isPhantom(actor) {
  if ( actor.flags?.["claude-phantom"] ) return true;
  return actor.items.some((i) => (i.type === "class" && /^phantom$/i.test(i.name.trim()))
    || (i.type === "race" && /phantom/i.test(i.name)));
}

/**
 * PCs an item can be handed to: members of any Party actor, plus player-owned characters. If neither exists yet,
 * every character actor. Phantoms are left out.
 */
export function handoutTargets() {
  const found = new Map();
  for ( const party of game.actors.filter((a) => a.type === `${MODULE_ID}.party`) ) {
    for ( const id of party.system.members ?? [] ) {
      const a = game.actors.get(id);
      if ( a ) found.set(a.id, a);
    }
  }
  for ( const a of game.actors ) if ( a.type === "character" && a.hasPlayerOwner ) found.set(a.id, a);
  if ( !found.size ) for ( const a of game.actors ) if ( a.type === "character" ) found.set(a.id, a);
  for ( const [id, a] of found ) if ( isPhantom(a) ) found.delete(id);
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name)).map((a) => ({ id: a.id, name: a.name }));
}

/** The stash's handed-out history, newest first. Each entry keeps the item's data so it can be put back. */
export function handoutLog(stash) {
  const log = stash?.getFlag(MODULE_ID, HANDOUTS);
  return Array.isArray(log) ? [...log].sort((a, b) => b.at - a.at) : [];
}

async function pushHandouts(stash, entries) {
  const log = stash.getFlag(MODULE_ID, HANDOUTS);
  await stash.setFlag(MODULE_ID, HANDOUTS, [...(Array.isArray(log) ? log : []), ...entries]);
}

function handoutEntry(item, qty, to) {
  const data = item.toObject();
  delete data._id;
  data.system.quantity = qty;
  if ( data.flags?.[MODULE_ID] ) delete data.flags[MODULE_ID].given;
  const src = item.getFlag(MODULE_ID, "lootSource") ?? {};
  return {
    id: foundry.utils.randomID(), name: item.name, img: item.img, qty,
    to: to?.name ?? "unknown", toId: to?.id ?? null, at: Date.now(),
    from: src.encounter ?? src.token ?? "", data
  };
}

/**
 * Hand an item (or part of a stack) to a PC: it leaves the stash and goes in the history under that PC's name.
 * Players keep their own sheets in PathCompanion or Fight Club, so nothing is added to the PC's Foundry sheet.
 * Asks how many when the item is a stack.
 * @returns {Promise<boolean>} whether anything was handed out
 */
export async function handOutItem(item, actorId) {
  if ( !game.user.isGM ) throw new Error("GM only");
  const stash = item?.parent;
  const to = game.actors.get(actorId);
  if ( !stash || !to ) return false;
  const have = item.system.quantity ?? 1;
  let qty = have;
  if ( have > 1 ) {
    const esc = foundry.utils.escapeHTML;
    qty = await DialogV2.prompt({
      window: { title: "Hand out" },
      content: `<p>How many <strong>${esc(item.name)}</strong> go to <strong>${esc(to.name)}</strong>?</p>`
        + `<input type="number" name="qty" value="${have}" min="1" max="${have}" step="1" autofocus>`,
      ok: { label: "Hand out", callback: (event, button) => Number(button.form.elements.qty.value) },
      rejectClose: false
    });
    qty = Math.clamp(Math.floor(Number(qty) || 0), 0, have);
    if ( !qty ) return false;
  }
  await pushHandouts(stash, [handoutEntry(item, qty, to)]);
  if ( qty >= have ) await item.delete();
  else await item.update({ "system.quantity": have - qty });
  return true;
}

/** Put a handed-out item back in the stash and drop it from the history. */
export async function undoHandout(stash, entryId) {
  const log = stash?.getFlag(MODULE_ID, HANDOUTS);
  const entry = Array.isArray(log) && log.find((e) => e.id === entryId);
  if ( !entry ) return;
  if ( entry.data ) await stash.createEmbeddedDocuments("Item", [entry.data]);
  await stash.setFlag(MODULE_ID, HANDOUTS, log.filter((e) => e.id !== entryId));
}

/** The Party Stash's Sell button always splits this many ways: the table has 5 PCs. */
export const SELL_SHARES = 5;

/** Gold pieces from copper, as "41.16" (or "41" when even). */
function gold(cp) {
  return (cp / 100).toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

/**
 * What Sell would do: every item at its sell value plus the stash's coins, split SELL_SHARES ways.
 * Each share is whole copper; the few copper that won't divide stay in the stash.
 */
export function sellPreview(stash) {
  const mult = stash.getFlag("pf1", "sellMultiplier") || 0.5;
  const items = physicalItems(stash);
  const itemCp = items.reduce((n, i) => n + Math.round(i.getValue({ sellValue: mult, recursive: true }) * 100), 0);
  const coinCp = coinsInCopper(purse(stash));
  const total = itemCp + coinCp;
  const share = Math.floor(total / SELL_SHARES);
  const leftover = total - (share * SELL_SHARES);
  const split = (cp) => ({ pp: 0, gp: 0, sp: 0, cp: 0, ...pf1.utils.currency.split(cp, { pad: false }) });
  return { items, itemCp, coinCp, total, share, leftover, shareCoins: split(share), leftoverCoins: split(leftover) };
}

/**
 * Sell: sell every item in the stash and split the money plus the stash's loose coins 5 ways (asks first).
 * Sold items leave the stash and go in the handed-out history as "sold"; the stash keeps only what won't divide.
 * Posts "X gold per player" to chat.
 */
export async function sellAll(stash) {
  if ( !game.user.isGM ) throw new Error("GM only");
  if ( !stash ) return;
  const p = sellPreview(stash);
  if ( !p.share ) return ui.notifications.warn("Nothing to sell: the stash has no items or coins.");
  const ok = await DialogV2.confirm({
    window: { title: "Sell and split" },
    content: `<p>Sell <strong>${p.items.length} item(s)</strong> for ${gold(p.itemCp)} gp, add the stash's `
      + `${gold(p.coinCp)} gp in coins, and split ${gold(p.total)} gp ${SELL_SHARES} ways?</p>`
      + `<p><strong>${gold(p.share)} gold per player.</strong></p>`
      + `<p>The items leave the stash (listed as sold in the handed-out history)`
      + `${p.leftover ? ` and ${coinText(p.leftoverCoins)} that won't divide stays in it` : ""}.</p>`
  });
  if ( !ok ) return;
  if ( p.items.length ) {
    const entries = p.items.map((i) => ({ ...handoutEntry(i, i.system.quantity ?? 1, { name: "sold", id: null }), sold: true }));
    for ( const e of entries ) delete e.data;
    await pushHandouts(stash, entries);
    await stash.deleteEmbeddedDocuments("Item", p.items.map((i) => i.id));
  }
  await stash.update({ "system.currency": p.leftoverCoins });
  const exact = coinText(p.shareCoins);
  const content = `<div class="agm-loot-card">
    <h3><i class="fa-solid fa-coins"></i> Loot sold</h3>
    <p class="agm-sell-share"><strong>${gold(p.share)} gold per player</strong>${p.share % 100 ? ` (${exact})` : ""}</p>
    <p class="ld-sub">${p.items.length} item(s) sold for ${gold(p.itemCp)} gp, plus ${gold(p.coinCp)} gp in coins:
      ${gold(p.total)} gp split ${SELL_SHARES} ways. Copy your share into PathCompanion or Fight Club.</p>
  </div>`;
  await ChatMessage.implementation.create({ content, speaker: { alias: "Party Stash" } });
  ui.notifications.info(`Party Stash sold: ${gold(p.share)} gold per player.`);
}

/** Empty the handed-out history (asks first). */
export async function clearHandouts(stash) {
  const n = handoutLog(stash).length;
  if ( !n ) return;
  const ok = await DialogV2.confirm({
    window: { title: "Clear handed-out history" },
    content: `<p>Clear all ${n} handed-out record(s)? The items stay with the players; only the history goes.</p>`
  });
  if ( ok ) await stash.setFlag(MODULE_ID, HANDOUTS, []);
}

/** Empty the stash: delete every item and set coins to 0 (asks first). The handed-out history is kept. */
export async function clearStash(stash) {
  if ( !stash ) return;
  const items = physicalItems(stash);
  const coins = purse(stash);
  if ( !items.length && !coinsInCopper(coins) ) return ui.notifications.info("The Party Stash is already empty.");
  const ok = await DialogV2.confirm({
    window: { title: "Clear the Party Stash" },
    content: `<p>Empty the Party Stash for a fresh start?</p><p>This deletes <strong>${items.length} item(s)</strong>`
      + ` and <strong>${coinText(coins)}</strong>. The handed-out history is kept.</p>`
  });
  if ( !ok ) return;
  if ( items.length ) await stash.deleteEmbeddedDocuments("Item", items.map((i) => i.id));
  await stash.update({ "system.currency": Object.fromEntries(DENOMS.map((d) => [d, 0])) });
  ui.notifications.info("Party Stash cleared.");
}

/**
 * Once per world (0.7.0): items ticked "handed out" under the old checkbox move into the history, owner unknown,
 * and leave the stash. Their data is kept, so Put back still works.
 */
export async function migrateGivenItems(stash) {
  if ( !game.user.isGM || !stash || stash.getFlag(MODULE_ID, "givenMigrated") ) return;
  const given = stash.items.filter((i) => i.getFlag(MODULE_ID, "given"));
  if ( given.length ) {
    await pushHandouts(stash, given.map((i) => handoutEntry(i, i.system.quantity ?? 1, null)));
    await stash.deleteEmbeddedDocuments("Item", given.map((i) => i.id));
  }
  await stash.setFlag(MODULE_ID, "givenMigrated", true);
}

/**
 * The coin split: each share and what can't be divided (stays in the stash).
 * Splits down through gp, sp and cp, so only a few copper are ever left over.
 */
export function computeSplit(stash, partySize) {
  const coins = stash ? purse(stash) : { pp: 0, gp: 0, sp: 0, cp: 0 };
  const total = coinsInCopper(coins);
  const n = Math.max(1, Math.floor(partySize) || 1);
  const share = Math.floor(total / n);
  const leftover = total - (share * n);
  const split = (cp) => ({ pp: 0, gp: 0, sp: 0, cp: 0, ...pf1.utils.currency.split(cp, { pad: false }) });
  return { coins, total, n, share: split(share), leftover: split(leftover), shareCp: share, leftoverCp: leftover };
}

/* ---------------------------------------- */
/*  Window                                  */
/* ---------------------------------------- */

export class LootDividerApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "agm-loot-divider",
    classes: ["agm-loot-divider"],
    window: { title: "Loot Divider", icon: "fa-solid fa-sack-dollar", resizable: true },
    position: { width: 560, height: 640 },
    actions: {
      roomCleared: LootDividerApp.#onRoomCleared,
      sweepSelected: LootDividerApp.#onSweepSelected,
      createStash: LootDividerApp.#onCreateStash,
      openStash: LootDividerApp.#onOpenStash,
      addCoins: LootDividerApp.#onAddCoins,
      clearStash: LootDividerApp.#onClearStash,
      openItem: LootDividerApp.#onOpenItem,
      postShares: LootDividerApp.#onPostShares,
      payOut: LootDividerApp.#onPayOut,
      panToken: LootDividerApp.#onPanToken
    }
  };

  static PARTS = {
    body: { template: `modules/${MODULE_ID}/templates/loot-divider.hbs`, scrollable: [".ld-scroll"] }
  };

  static #instance;
  static get instance() {
    return this.#instance ??= new this();
  }

  static open() {
    if ( !game.user.isGM ) return ui.notifications.warn("The loot divider is GM-only.");
    const app = this.instance;
    if ( app.rendered ) app.bringToFront();
    else app.render({ force: true });
    return app;
  }

  #busy = false;

  get partySize() {
    return game.settings.get(MODULE_ID, "lootPartySize");
  }

  async _prepareContext() {
    const stash = getStash();
    const room = roomLoot().map((l) => ({
      id: l.token.id, name: l.token.name, img: l.token.texture.src,
      items: l.items.length, coins: coinText(l.coins)
    }));
    const mult = stash?.getFlag("pf1", "sellMultiplier") || 0.5;
    const items = stash ? physicalItems(stash).map((i) => {
      const sell = i.getValue({ sellValue: mult, recursive: true });
      return {
        id: i.id, name: i.name, img: i.img, qty: i.system.quantity ?? 1,
        unidName: playerName(i) === i.name ? null : playerName(i),
        sell: pf1.utils.limitPrecision(sell, 2),
        from: i.getFlag(MODULE_ID, "lootSource")?.token ?? ""
      };
    }).sort((a, b) => a.name.localeCompare(b.name)) : [];
    const split = computeSplit(stash, this.partySize);
    const selected = canvas.tokens?.controlled.filter((t) => lootable(t.document)).length ?? 0;
    return {
      scene: canvas.scene?.name ?? null,
      room, selected, stash: stash ? { id: stash.id, name: stash.name } : null,
      coins: coinText(split.coins),
      items, itemsSell: pf1.utils.limitPrecision(items.reduce((n, i) => n + i.sell, 0), 2),
      openCount: items.length,
      pcs: handoutTargets(),
      handedOut: handoutLog(stash).length,
      partySize: this.partySize,
      share: coinText(split.share), leftover: split.leftoverCp ? coinText(split.leftover) : "",
      canPay: split.shareCp > 0, busy: this.#busy
    };
  }

  _onRender() {
    const el = this.element;
    el.querySelector("input[name=partySize]")?.addEventListener("change", async (ev) => {
      const n = Math.clamp(Math.floor(Number(ev.currentTarget.value) || 1), 1, 12);
      await game.settings.set(MODULE_ID, "lootPartySize", n);
      this.render();
    });
    // Drop items (sidebar, compendium or another sheet) to add them to the stash.
    const drop = el.querySelector(".ld-drop");
    drop?.addEventListener("dragover", (ev) => ev.preventDefault());
    drop?.addEventListener("drop", (ev) => this.#onDrop(ev));
    // Pick a PC to hand an item to: it leaves the stash and goes in the handed-out history.
    for ( const select of el.querySelectorAll("select.ld-give") ) {
      select.addEventListener("change", async () => {
        const item = getStash()?.items.get(select.closest("[data-item]")?.dataset.item);
        const actorId = select.value;
        select.value = "";
        if ( item && actorId ) await this.#run(() => handOutItem(item, actorId));
      });
    }
  }

  _onFirstRender() {
    const rerender = foundry.utils.debounce(() => this.rendered && !this.#busy && this.render(), 100);
    this._hooks = ["updateActor", "createActor", "createItem", "updateItem", "deleteItem", "createToken", "updateToken",
      "deleteToken", "createActiveEffect", "deleteActiveEffect", "updateCombatant", "controlToken", "canvasReady"]
      .map((name) => [name, Hooks.on(name, rerender)]);
  }

  _onClose() {
    for ( const [name, id] of this._hooks ?? [] ) Hooks.off(name, id);
    this._hooks = null;
  }

  async #run(fn) {
    if ( this.#busy ) return;
    this.#busy = true;
    try { return await fn(); }
    catch (err) {
      console.error(`${MODULE_ID} | Loot divider`, err);
      ui.notifications.error(`Loot divider failed: ${err.message}`);
    }
    finally {
      this.#busy = false;
      this.render();
    }
  }

  async #sweep(tokens, label) {
    if ( !tokens.length ) return ui.notifications.warn(`Loot divider: nothing to sweep (${label}).`);
    const r = await this.#run(() => sweepTokens(tokens));
    if ( r ) ui.notifications.info(`Loot divider: swept ${r.tokens} token(s): ${r.items} item(s) and ${coinText(r.coins)} into the stash.`);
  }

  static async #onRoomCleared() {
    if ( !canvas.scene ) return ui.notifications.warn("Loot divider: view a scene first.");
    await this.#sweep(roomLoot().map((l) => l.token), "no defeated NPCs on this scene");
  }

  /** Sweep the selected NPC tokens whether or not they're defeated: chests, surrendered foes. */
  static async #onSweepSelected() {
    const tokens = (canvas.tokens?.controlled ?? []).map((t) => t.document).filter(lootable);
    await this.#sweep(tokens, "select unswept NPC tokens first");
  }

  static async #onCreateStash() {
    await this.#run(() => ensureStash());
  }

  static #onOpenStash() {
    getStash()?.sheet.render(true);
  }

  static async #onAddCoins() {
    const el = this.element;
    const add = Object.fromEntries(DENOMS.map((d) => {
      const input = el.querySelector(`input[name=add-${d}]`);
      return [d, Math.max(0, Math.floor(Number(input?.value) || 0))];
    }));
    if ( !coinsInCopper(add) ) return ui.notifications.warn("Loot divider: enter some coins to add.");
    await this.#run(async () => {
      const stash = await ensureStash();
      await stash.update({ "system.currency": addCoins(purse(stash), add) });
      ui.notifications.info(`Loot divider: added ${coinText(add)} to the stash.`);
    });
  }

  async #onDrop(ev) {
    ev.preventDefault();
    const data = foundry.applications.ux.TextEditor.implementation.getDragEventData(ev);
    if ( data?.type !== "Item" ) return ui.notifications.warn("Loot divider: drop an Item here.");
    await this.#run(async () => {
      const item = await Item.implementation.fromDropData(data);
      if ( !item?.isPhysical ) return ui.notifications.warn("Loot divider: only physical items (gear, loot, consumables) go in the stash.");
      const stash = await ensureStash();
      if ( item.parent === stash ) return;
      const itemData = item.toObject();
      delete itemData._id;
      itemData.system.equipped = false;
      foundry.utils.setProperty(itemData, `flags.${MODULE_ID}.lootSource`, { token: "added by GM", at: Date.now() });
      await stash.createEmbeddedDocuments("Item", [itemData]);
      ui.notifications.info(`Loot divider: added ${item.name} to the stash.`);
    });
  }

  static async #onClearStash() {
    await this.#run(() => clearStash(getStash()));
  }

  static #onOpenItem(event, target) {
    getStash()?.items.get(target.closest("[data-item]")?.dataset.item)?.sheet.render(true);
  }

  static #onPanToken(event, target) {
    const token = canvas.tokens.get(target.closest("[data-token]")?.dataset.token);
    if ( token ) canvas.animatePan({ x: token.center.x, y: token.center.y });
  }

  /** Public chat card: each player's coin share and the items left to divide, with half-price sell values. */
  static async #onPostShares() {
    const stash = getStash();
    if ( !stash ) return ui.notifications.warn("Loot divider: there's no Party Stash yet.");
    const split = computeSplit(stash, this.partySize);
    const mult = stash.getFlag("pf1", "sellMultiplier") || 0.5;
    const esc = foundry.utils.escapeHTML;
    // One line per item name and unit value, so three swept longswords read "Longsword ×3".
    const lines = new Map();
    for ( const i of physicalItems(stash) ) {
      const unid = isUnidentified(i);
      // Unidentified items show players their unidentified name and price, so chat doesn't give away what they are.
      const opts = { sellValue: mult, recursive: true, forceUnidentified: unid };
      const unit = i.getValue({ ...opts, single: true });
      const key = `${playerName(i)}|${unit}`;
      const line = lines.get(key) ?? { name: playerName(i), unid, qty: 0, sell: 0 };
      line.qty += i.system.quantity ?? 1;
      line.sell += i.getValue(opts);
      lines.set(key, line);
    }
    const items = [...lines.values()].map((l) => {
      const value = l.unid && !l.sell ? "value unknown until identified" : `sells for ${pf1.utils.limitPrecision(l.sell, 2)} gp`;
      return `<li>${esc(l.name)}${l.qty > 1 ? ` ×${l.qty}` : ""}: ${value}</li>`;
    });
    const shares = Array.from({ length: split.n }, (_, i) => `<li>Player ${i + 1}: <strong>${coinText(split.share)}</strong></li>`);
    const content = `<div class="agm-loot-card">
      <h3><i class="fa-solid fa-sack-dollar"></i> Loot split</h3>
      ${split.shareCp ? `<p>Party Stash coins: ${coinText(split.coins)}, split ${split.n} ways.</p>
      <p>Each share: <strong>${coinText(split.share)}</strong></p>
      <ul>${shares.join("")}</ul>` : "<p>No coins to split.</p>"}
      ${split.leftoverCp ? `<p class="ld-sub">Left in the stash (won't divide): ${coinText(split.leftover)}</p>` : ""}
      ${items.length ? `<h4>Items to divide (half-price sell value)</h4><ul>${items.join("")}</ul>` : ""}
      <p class="ld-sub">Copy your share into PathCompanion or Fight Club.</p>
    </div>`;
    await ChatMessage.implementation.create({ content, speaker: { alias: "Loot Divider" } });
  }

  /** Take the paid shares out of the stash, leaving only the coins that won't divide. */
  static async #onPayOut() {
    const stash = getStash();
    if ( !stash ) return;
    const split = computeSplit(stash, this.partySize);
    if ( !split.shareCp ) return ui.notifications.warn("Loot divider: no coins to pay out.");
    const ok = await DialogV2.confirm({
      window: { title: "Pay out coins" },
      content: `<p>Pay ${split.n} share(s) of <strong>${coinText(split.share)}</strong> out of the Party Stash?</p>`
        + `<p>The stash keeps ${split.leftoverCp ? coinText(split.leftover) : "nothing"}. Do this once the players have copied their shares.</p>`
    });
    if ( !ok ) return;
    await this.#run(async () => {
      await stash.update({ "system.currency": split.leftover });
      ui.notifications.info(`Loot divider: paid out ${split.n} × ${coinText(split.share)}.`);
    });
  }
}
