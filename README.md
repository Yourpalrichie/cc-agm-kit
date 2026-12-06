# Carrion Crown Assistant GM Kit

Assistant GM tools for a Pathfinder 1e Carrion Crown game in Foundry VTT:
Hauntomatic (haunt regions, notice checks and haunt cards), a Horror Adventures sanity tracker,
quick HP and conditions, an encounter spawner, a loot divider and a Party actor.

Requires Foundry VTT v13 (verified on 13.351) and the PF1 system 11.11 or later.

## Party actor

Create an actor of type **Party** in the Actors sidebar and drag PCs, NPC allies or a whole folder onto its sheet.

- The sheet lists each member's HP, current sanity, AC, saves, Perception and speed, plus overland travel speed from
  the slowest member.
- **Rest** (GM/AGM): runs PF1's own rest for the members you pick (HP, spells, daily uses, optional long-term care and
  world-time advance) and posts one summary card. Sanity recovery stays in the sanity tracker.
- **Group roll** (GM/AGM): pick a skill, save or ability check and an optional DC. Everyone rolls and one chat card
  shows each result with its natural d20, highest and lowest, and pass/fail (green only on a pass, red only on a fail). It follows the chat roll mode, so blind GM rolls work.
- **Move as one token**: drag the party onto a map. **Deploy** (sheet or token HUD) places each member's token around
  it and hides the party token; **Recall** removes those tokens and brings the party token back where the group is.
  Tokens already on the map are left alone. Players own the party by default so they can move its token.

## Party Stash and loot

The loot divider keeps one **Party Stash** actor. **Room cleared** sweeps defeated NPCs' items and coins into it, and
the divider splits the coins evenly and posts the shares to chat.

- The stash has its own simple sheet: coins on top, one item list (quantity, sell value, where each item came from),
  and a **Give to…** list on each item: pick a PC and the item (or some of a stack) leaves the stash and goes in the
  handed-out history under that PC's name, with **Put back** and **Clear history**. PF1's loot sheet is in the menu.
- **Sell** (stash sheet) sells every item at its sell value, adds the stash's loose coins and splits the total 5 ways
  (the table's 5 PCs). It posts "X gold per player" to chat; sold items are listed as sold in the history, and only
  the few copper that won't divide stay in the stash. Spiritualist phantoms are left out of **Give to…**.
- The loot divider has the same **Give to…** list, and a **Clear the stash** button (eraser) that deletes every item
  and coin in the stash for a fresh start.
- With [Monk's Enhanced Journal](https://github.com/ironmonk108/monks-enhanced-journal) installed (13.06 is the last
  v13 version), encounter entries get a **Send to Party Stash** button beside the coins on the Loot tab. It copies the
  encounter's items and coins (dice formulas rolled) into the stash.

## Scene defaults

New scenes start with the grid fully visible and token vision off (players see the whole map). Imported or duplicated
scenes keep their own grid opacity but still get the token vision setting. Both are module settings.

## Install (GM)

1. In Foundry's setup screen, open **Add-on Modules** and click **Install Module**.
2. Paste this into **Manifest URL** at the bottom and click **Install**:

   ```
   https://github.com/Yourpalrichie/cc-agm-kit/releases/latest/download/module.json
   ```

3. Launch the world, open **Game Settings → Manage Modules**, and enable
   **Carrion Crown Assistant GM Kit**.

## Updates

When a new version is out, Foundry shows it in **Add-on Modules**. Click **Check for Updates**
(or the update button on this module) to install it. Your haunts, sanity and other data stay in
the world, so they are kept across updates.

## Rules content

The sanity tracker uses short summaries of the Horror Adventures sanity and madness rules and
links to the full text on Archives of Nethys. It doesn't include Paizo's rules text or any
adventure text. You'll need your own copy of the adventure path for stat blocks; paste them into
**New haunt**.

## License

The code is released under the [MIT License](LICENSE). Pathfinder rules and Carrion Crown
belong to Paizo Inc. and aren't covered by this license.
