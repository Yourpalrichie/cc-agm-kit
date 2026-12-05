// Scene defaults: settings applied to scenes the GM creates from scratch.
// Scenes that bring their own values (compendium or adventure imports, duplicates, JSON imports) keep them.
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
}

/** Each default: the scene field it sets and where its value comes from. Add new defaults here. */
const DEFAULTS = [
  { path: "grid.alpha", value: () => game.settings.get(MODULE_ID, "sceneGridAlpha") }
];

/** preCreateScene: fill in any default the creation data didn't set itself. */
export function onPreCreateScene(scene, data) {
  if ( !game.settings.get(MODULE_ID, "sceneDefaultsEnabled") ) return;
  const changes = {};
  for ( const { path, value } of DEFAULTS ) {
    if ( foundry.utils.getProperty(data, path) === undefined ) changes[path] = value();
  }
  if ( !foundry.utils.isEmpty(changes) ) scene.updateSource(changes);
}
