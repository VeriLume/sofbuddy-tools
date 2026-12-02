# Map brief — Valvehouse

## Identity

- Working name: Valvehouse
- Size category: tiny
- Target players: 3v3 (minimum 2v2 / ideal 3v3 / max 4v4)
- Theme / setting: compact armory service station, concrete utility corridors and timber cargo cover
- Stock texture sets: armory
- Match length target: 5–10 minutes

## One-sentence pitch

> A compact CTF map where a fast center push competes with north and south service loops, while the exposed mid rocket forces teams to choose between pressure and control.

## Route plan

| route | from spawn | through | to enemy flag | why choose it | risk |
|---|---|---|---|---|---|
| Main | Base east/west exit | Short central service lane and the valve chamber | Opposite base main door | Fastest flag pressure; shotgun and direct mid fight | Predictable, exposed at both lane mouths |
| North loop | Base north exit | Upper service corridor, with a connection back into mid | Opposite base north door | Safer angle and access to one armor pickup | Longer; crossfire where it rejoins mid |
| South loop | Base south exit | Lower return corridor, with a connection back into mid | Opposite base south door | Alternate escape and health pickups | More turns and less direct support for mid |

- Spawn → own flag time: 1–2 s
- Spawn → mid time: 3–5 s
- Mid → enemy flag time: 3–5 s
- Full flag run time: 8–12 s
- Return route for carrier: main lane or either outer loop; the side loops re-enter mid before reaching home

## Bases and flags

- Team 1 base / flag room: west service bay; blue light cue
- Team 2 base / flag room: east service bay; red light cue
- Flag room entrances: main east/west doorway plus north and south loop doorways
- Flag room exits/escape: all three doorways; side doors offer a carrier escape that avoids the main lane
- Cover that breaks the entrance-to-flag line: one short central baffle in each base, plus two pallet stacks behind the flag
- How a defender retakes: enter through the main or either side door; cover lets them cross the flag bay
- How a carrier escapes: choose the north or south loop, or take the center lane if mid is controlled

## Spawns

- Team 1 spawns: 4 points along the rear west wall, spaced across the bay; face toward the exits
- Team 2 spawns: 4 mirrored points along the rear east wall; face toward the exits
- Can either spawn see the enemy flag approach? No; the sealed base walls and offset cover break the long view
- First item near spawn and its cover: shotgun in the main lane, with the bay wall and pallet stacks screening the pickup

## Mid

- Main mid feature: compact valve chamber connecting all three routes
- Height layer and counter: ground-level layout; staggered chest-high cover creates short exposure breaks
- Power item and exposure: one rocket launcher in the open north half of the chamber
- Sightline limits: no straight line from a base room through the valve chamber into the opposite base
- Rotation shortcut: the north and south loops each reconnect to the chamber

## Item plan

| item | count | location / reason |
|---|---:|---|
| shotgun | 2 | one in each main lane, close to a team base |
| machinepistol | 2 | one in each north service loop |
| assault rifle | 2 | one in each south service loop |
| rocket launcher | 1 | exposed north half of mid |
| armor | 2 | north and south loops, contested |
| health | 6 | distributed across route junctions |
| ammo | 5 | near the matching weapons and central rocket |
| utility | 0 | keep the compact routes readable |

Budget check vs category:
- spawns: 4 per team
- weapons: 7
- total items: 22 item entities (20 pickups plus 2 flags)
- lights: 6

## Lighting

- Indoor / outdoor: sealed indoor utility station
- Sun or point lights: six point lights; one per base, two in mid, and one on each outer loop
- Red/blue base cues: red and blue tinted light in the respective service bays
- Dark routes that are intentional: none
- Performance risks: low brush and light count

## Technical constraints

- Estimated footprint: 1856 × 1216 units
- Height range: floor 0 to ceiling 192
- Movers/doors/lifts: none
- Liquids: none
- Custom assets: none
- Bot routes: later

## Risks

- Biggest layout risk: center cover could make the direct lane too strong or too congested
- Biggest performance risk: none expected
- What would make this map not worth playing: either loop becomes strictly worse than the center lane
- First playtest question to answer: do north and south loops get used for actual flag runs and retakes?
