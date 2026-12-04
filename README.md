[README.md](https://github.com/user-attachments/files/35884603/README.md)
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

### Optional AI narrator
Off by default. In the Story tab you can point the app at your own endpoint (POST `{prompt,max_tokens}` → `{text}`). It rewords story entries after the season and never changes outcomes; replies that drop a name or run long are rejected and the offline text stays. Not tested against a live service.

Run `node --check` on the files in `engine/` for a syntax check; there is no build step.
