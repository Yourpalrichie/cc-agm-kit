import { MODULE_ID, HAUNT_TYPE, isExecutor, hauntomaticEnabled } from "./util.mjs";
import { HauntBehaviorType, hauntsInScene } from "./haunt-behavior.mjs";
import { onRenderChatMessageHTML } from "./haunt-card.mjs";
import { HauntPanel } from "./haunt-panel.mjs";
import { NewHauntApp, parseHauntStatBlock } from "./haunt-new.mjs";
import { QuickHPApp } from "./quick-hp.mjs";
import { EncounterSpawnerApp, spawnEncounter } from "./encounter-spawner.mjs";
import { LootDividerApp, getStash, ensureStash, roomLoot, sweepTokens, unmarkLooted, computeSplit,
  migrateGivenItems } from "./loot-divider.mjs";
import { openSnapshotImport, importSnapshot, listSnapshots } from "./snapshot-import.mjs";
import { SanityTrackerApp, syncBuffs, stats, getData, checkOnsets } from "./sanity/tracker.mjs";
import { PARTY_TYPE, PartyData, allParties, onPreCreateActor } from "./party/data.mjs";
import { PartySheet, refreshPartySheets } from "./party/sheet.mjs";
import { groupRoll, rollChoices } from "./party/roll.mjs";
import { deployParty, recallParty, onRenderTokenHUD } from "./party/deploy.mjs";
import { restParty, restPartyDialog } from "./party/rest.mjs";
import { registerSceneDefaultSettings, onPreCreateScene } from "./scene-defaults.mjs";
import { registerStashSheet, migrateStashSheet } from "./stash-sheet.mjs";
import { ENCOUNTER_RENDER_HOOKS, onRenderEncounterSheet, sendEncounterLootToStash } from "./mej-encounter-loot.mjs";
import { patchMejAddItem, spellToConsumable } from "./spell-consumable.mjs";

Hooks.once("init", () => {
  CONFIG.RegionBehavior.dataModels[HAUNT_TYPE] = HauntBehaviorType;
  CONFIG.RegionBehavior.typeLabels[HAUNT_TYPE] = "AGM.Haunt";
  CONFIG.RegionBehavior.typeIcons[HAUNT_TYPE] = "fa-solid fa-ghost";

  CONFIG.Actor.dataModels[PARTY_TYPE] = PartyData;
  CONFIG.Actor.typeIcons ??= {};
  CONFIG.Actor.typeIcons[PARTY_TYPE] = "fa-solid fa-people-group";
  foundry.applications.apps.DocumentSheetConfig.registerSheet(Actor, MODULE_ID, PartySheet, {
    types: [PARTY_TYPE], makeDefault: true, label: "Party sheet"
  });

  game.settings.register(MODULE_ID, "hauntomaticEnabled", {
    name: "AGM.Settings.enabled.name",
    hint: "AGM.Settings.enabled.hint",
    scope: "world",
    config: true,
    type: Boolean,
    default: true,
    onChange: () => {
      ui.controls?.render({ reset: true });
      HauntPanel.refresh();
    }
  });

  game.settings.register(MODULE_ID, "sanityWhisper", {
    name: "Sanity: whisper results to GM",
    scope: "client",
    config: false,
    type: Boolean,
    default: true,
    onChange: () => SanityTrackerApp.instance.rendered && SanityTrackerApp.instance.render()
  });

  game.settings.register(MODULE_ID, "lootPartySize", {
    name: "Loot divider: number of players",
    scope: "world",
    config: false,
    type: Number,
    default: 4,
    onChange: () => LootDividerApp.instance.rendered && LootDividerApp.instance.render()
  });

  registerSceneDefaultSettings();
  registerStashSheet();

  game.keybindings.register(MODULE_ID, "quickHP", {
    name: "Open Quick HP & Conditions",
    editable: [{ key: "KeyH", modifiers: ["Shift"] }],
    restricted: true,
    onDown: () => { QuickHPApp.open(); return true; }
  });

  game.modules.get(MODULE_ID).api = {
    HauntPanel, hauntsInScene,
    openNewHaunt: () => NewHauntApp.open(), parseHauntStatBlock,
    openSanityTracker: () => SanityTrackerApp.open(),
    openQuickHP: () => QuickHPApp.open(),
    openEncounterSpawner: () => EncounterSpawnerApp.open(),
    spawnEncounter,
    openLootDivider: () => LootDividerApp.open(),
    loot: { LootDividerApp, getStash, ensureStash, roomLoot, sweepTokens, unmarkLooted, computeSplit, sendEncounterLootToStash, spellToConsumable },
    sanity: { SanityTrackerApp, syncBuffs, stats, getData },
    openSnapshotImport, snapshots: { importSnapshot, listSnapshots },
    party: { PARTY_TYPE, allParties, groupRoll, rollChoices, deployParty, recallParty, restParty, restPartyDialog }
  };
});

/*
 * Our own control group in the far-left column. Switching to it leaves the
 * Token layer active (we don't activate another layer), so selected tokens stay
 * selected for Quick HP, loot, etc. A control group needs one non-button tool to
 * be its active tool, so it gets a plain Select tool like the Token group's.
 */
Hooks.on("getSceneControlButtons", controls => {
  if ( !game.user.isGM ) return;
  controls.carrionCrown = {
    name: "carrionCrown",
    order: 100,
    title: "AGM.Controls.group",
    icon: "fa-solid fa-crown",
    activeTool: "select",
    tools: {
      select: {
        name: "select",
        order: 1,
        title: "CONTROLS.BasicSelect",
        icon: "fa-solid fa-expand"
      },
      agmHauntomatic: {
        name: "agmHauntomatic",
        order: 2,
        title: "AGM.Controls.toggle",
        icon: "fa-solid fa-ghost",
        toggle: true,
        active: hauntomaticEnabled(),
        onChange: (event, active) => {
          if ( active !== hauntomaticEnabled() ) game.settings.set(MODULE_ID, "hauntomaticEnabled", active);
        }
      },
      agmNewHaunt: {
        name: "agmNewHaunt",
        order: 3,
        title: "AGM.Controls.newHaunt",
        icon: "fa-solid fa-scroll",
        button: true,
        onChange: () => NewHauntApp.open()
      },
      agmHauntPanel: {
        name: "agmHauntPanel",
        order: 4,
        title: "AGM.Controls.panel",
        icon: "fa-solid fa-list-ul",
        button: true,
        onChange: () => HauntPanel.instance.render({ force: true })
      },
      agmSanity: {
        name: "agmSanity",
        order: 5,
        title: "AGM.Controls.sanity",
        icon: "fa-solid fa-brain",
        button: true,
        onChange: () => SanityTrackerApp.open()
      },
      agmQuickHP: {
        name: "agmQuickHP",
        order: 6,
        title: "AGM.Controls.quickHP",
        icon: "fa-solid fa-heart-pulse",
        button: true,
        onChange: () => QuickHPApp.open()
      },
      agmEncounter: {
        name: "agmEncounter",
        order: 7,
        title: "AGM.Controls.encounter",
        icon: "fa-solid fa-dragon",
        button: true,
        onChange: () => EncounterSpawnerApp.open()
      },
      agmLoot: {
        name: "agmLoot",
        order: 8,
        title: "AGM.Controls.loot",
        icon: "fa-solid fa-sack-dollar",
        button: true,
        onChange: () => LootDividerApp.open()
      },
      agmParty: {
        name: "agmParty",
        order: 10,
        title: "AGM.Controls.party",
        icon: "fa-solid fa-people-group",
        button: true,
        onChange: () => {
          const parties = allParties();
          if ( parties.length ) parties[0].sheet.render(true);
          else ui.notifications.info("No party yet. Create an actor of type Party in the Actors sidebar.");
        }
      },
      agmSnapshots: {
        name: "agmSnapshots",
        order: 9,
        title: "AGM.Controls.snapshots",
        icon: "fa-solid fa-camera",
        button: true,
        onChange: () => openSnapshotImport()
      }
    }
  };
});

Hooks.on("renderChatMessageHTML", onRenderChatMessageHTML);

/* Scene defaults for new scenes */
Hooks.on("preCreateScene", onPreCreateScene);

/* Monk's Enhanced Journal encounters: Send to Party Stash (does nothing unless an MEJ encounter page renders). */
for ( const hook of ENCOUNTER_RENDER_HOOKS ) Hooks.on(hook, onRenderEncounterSheet);

/* Monk's Enhanced Journal item lists: a dropped spell becomes a potion, scroll or wand. */
Hooks.once("ready", () => {
  try { patchMejAddItem(); } catch(err) { console.error(`${MODULE_ID} | spell drop patch for Monk's Enhanced Journal failed`, err); }
});

/* Party Stash: switch an existing stash to the simple sheet once. */
Hooks.once("ready", () => migrateStashSheet(getStash()).catch((err) => console.error(`${MODULE_ID} | stash sheet switch failed`, err)));
Hooks.once("ready", () => migrateGivenItems(getStash()).catch((err) => console.error(`${MODULE_ID} | handed-out history move failed`, err)));

/* Party actor */
Hooks.on("preCreateActor", onPreCreateActor);
Hooks.on("renderTokenHUD", onRenderTokenHUD);
Hooks.on("updateActor", (actor) => refreshPartySheets(actor.id));
for ( const hook of ["createToken", "updateToken", "deleteToken", "canvasReady"] ) {
  Hooks.on(hook, () => refreshPartySheets());
}

/* Keep the panel current. */
for ( const hook of ["createRegionBehavior", "updateRegionBehavior", "deleteRegionBehavior", "deleteRegion", "canvasReady"] ) {
  Hooks.on(hook, () => HauntPanel.refresh());
}

/* Reset neutralized haunts once their reset time has passed. Only the executor client writes. */
Hooks.on("updateWorldTime", async worldTime => {
  if ( !isExecutor() ) return;
  await checkOnsets(worldTime).catch(err => console.error("cc-agm-kit | madness onset check failed", err));
  for ( const scene of game.scenes ) {
    for ( const behavior of hauntsInScene(scene) ) {
      if ( behavior.system.isDueToReset(worldTime) ) {
        await behavior.system.rearm();
        ChatMessage.implementation.create({
          content: `<p><i class="fa-solid fa-ghost"></i> <strong>${behavior.system.displayName}</strong> has reset and is armed again (${scene.name}).</p>`,
          whisper: game.users.filter(u => u.isGM).map(u => u.id),
          speaker: { alias: "Hauntomatic" }
        });
      }
    }
  }
});
