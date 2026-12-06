// Scene defaults: settings applied to scenes the GM creates from scratch.
// Scenes that bring their own values (compendium or adventure imports, duplicates, JSON imports) keep them,
// except token vision: every new scene gets the setting's value (off by default, so the whole map shows). Its key changed
// in 0.7.0 so worlds that saved the old "on" default pick up the new "off" one.
import { MODULE_ID } from "./util.mjs";

export function registerSceneDefaultSettings() {
  game.settings.register(MODULE_ID, "sceneDefaultsEnabled", {
    name: "AGM.Settings.sceneDefaults.name",
    hint: "AGM.Settings.sceneDefaults.hint",
    scope: "world",
    config: true,
    type: Boolean,
    default: true
  });

  game.settings.register(MODULE_ID, "sceneGridAlpha", {
    name: "AGM.Settings.sceneGridAlpha.name",
    hint: "AGM.Settings.sceneGridAlpha.hint",
    scope: "world",
    config: true,
    type: new foundry.data.fields.NumberField({ min: 0, max: 1, step: 0.05, initial: 1, nullable: false }),
    default: 1
  });

  game.settings.register(MODULE_ID, "newSceneTokenVision", {
    name: "AGM.Settings.newSceneTokenVision.name",
    hint: "AGM.Settings.newSceneTokenVision.hint",
    scope: "world",
    config: true,
    type: Boolean,
    default: false
  });
}

/**
 * Each default: the scene field it sets and where its value comes from (undefined = leave it alone).
 * `always` defaults also override what imported or duplicated scenes bring with them. Add new defaults here.
 */
const DEFAULTS = [
  { path: "grid.alpha", value: () => game.settings.get(MODULE_ID, "sceneGridAlpha") },
  { path: "tokenVision", always: true, value: () => game.settings.get(MODULE_ID, "newSceneTokenVision") }
];

/** preCreateScene: fill in any default the creation data didn't set itself. */
export function onPreCreateScene(scene, data) {
  if ( !game.settings.get(MODULE_ID, "sceneDefaultsEnabled") ) return;
  const changes = {};
  for ( const { path, value, always } of DEFAULTS ) {
    if ( !always && (foundry.utils.getProperty(data, path) !== undefined) ) continue;
    const v = value();
    if ( v !== undefined ) changes[path] = v;
  }
  if ( !foundry.utils.isEmpty(changes) ) scene.updateSource(changes);
}
