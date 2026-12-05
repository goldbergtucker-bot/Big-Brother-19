[README.md](https://github.com/user-attachments/files/35900569/README.md)
# Big-Brother-19
Simulator for Big Brother 19 (US)

## Two modes

**Simulator Mode** runs the season from ratings, relationships and the Big Brother rules only. It builds no story ledger.

**Story Mode** adds:
- a story ledger (`engine/story-ledger.js`): facts, grudges/bonds/debts (threads) and deals,
- an offline narrator (`engine/narrator.js`) that follows each week's real HOH, nominations, veto, replacement and votes and writes private 2-3 person scenes into the daily live feeds (veto/backdoor talk only before the ceremony, replacement talk only if there really was one, nobody who has left the house appears),
- a "Story" tab written as chapters that only tell what you have revealed so far (no spoilers),
- optional, capped story influence on decisions ("Let the story influence outcomes"). The nudge is clamped to ±8 score points and only uses things the decider could know (secret deals affect only the two people in them),
- starting deals, alliance strength/secret flags and per-pair shared-history notes in setup.

Seeds: enter a seed for a reproducible season (same seed, same settings, same cast = identical season). With influence off, Story Mode plays the same game as Simulator Mode for the same seed; the ledger and narrator never draw from the game's random stream.

### Rules (aligned to the BB19 fandom article)
Double evictions in Weeks 7 and 10, and Week 11 when the Halting Hex cancelled an eviction (the season always ends at Final 3); Halting Hex stops any one of the next four live evictions (each half of a double eviction counts); Pendant of Protection covers three evictions plus a forced self-nomination within three weeks; Swap at the premiere; Have-Nots, Golden items and No Napping are story-weight mechanics (they never change eviction math).

### Strangers, alliances and group sizes (v7)
- No "shared history" scenes. Houseguests act like strangers who get to know each other; relationships you set up only change how things start, and they evolve as the season goes.
- `engine/alliances.js` forms a believable set of named alliances in both modes: a 5-7 person main alliance in Week 1, then smaller overlapping groups in later weeks. They meet on the feeds, shrink as members leave, and (Story Mode with influence on) add to the capped relationship bias.
- Live-feed group sizes follow the house: 2, 3, 4, 5, 6 and larger scenes are mixed, and scenes get smaller as the house shrinks.
- Story Mode adds alliance meetings (up to 7 members) and alliance check-ins that react to the real week: nominations, veto, vote lines.
- The Story tab now tells each week in several paragraphs with the reasons behind it (why the nominees, why the veto was or was not used, how the vote broke, what happened to the alliances). Reasons are computed from the state at the time and are only shown once that event has been revealed.

### Fights and comfort change the game (Story Mode, influence on)
At each eviction the ledger can decide (deterministically from the seed, no extra randomness) that a strong open grudge boils over into a fight, or that someone hurt by the week gets comforted. A fight adds mutual grudges, makes two allies take sides and strains any shared alliance; comfort adds a bond. These feed the capped relationship lever, so they can shift later nominations and votes. The feeds then show the fight, the cold shoulder the next day, and the comfort scene. These incidents always change the game in Story Mode. The influence toggle only controls the wider ledger (deals, favors, older grudges). Simulator Mode stays the clean baseline with no ledger.

Also in Story Mode with influence on: a repeated comfort between two people can start a new small alliance (The Late Night Crew, etc.), and a backdoor plan can leak (an ally of the target warns them), which adds a grudge toward the HOH and shows up as a warning and confrontation on the feeds.

### Optional AI narrator
Off by default. In the Story tab you can point the app at your own endpoint (POST `{prompt,max_tokens}` → `{text}`). It rewords story entries after the season and never changes outcomes; replies that drop a name or run long are rejected and the offline text stays. Not tested against a live service.

Run `node --check` on the files in `engine/` for a syntax check; there is no build step.
