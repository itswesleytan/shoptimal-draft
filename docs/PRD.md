# Shoptimal PRD

Nov 26, 2026 · Wesley Tan

Shoptimal is a free iOS and Android app that turns a typed grocery list into an aisle-by-aisle route, one stop per screen, for adults recovering from brain injury. This PRD covers the MVP due Jan 30, 2027 and the study version handed to the sponsor by Mar 9, 2027, in two stores: Hannaford West Lebanon and the Hanover Co-op. Source: Team 10 written proposal, Nov 23, 2026.

## Problem and users

Adults recovering from a brain injury often cannot shop for groceries alone, and no existing tool guides them through a physical store. A trip requires holding a list in memory, finding items in a crowded layout, and resuming after a distraction, which are the abilities brain injury most often impairs.

Two failures from the sponsor's first trip after rehabilitation define the product:

- Aisle signs name categories, not products, so the shopper cannot tell which aisle holds an item.
- Products go by several names (chickpeas, garbanzo beans), so the list and the shelf do not match.

Delivery and pickup remove the trip itself, and with it the practice in independence that occupational therapists use shopping for. Retailer apps give an aisle number but no route and no progress tracking. Indoor wayfinding needs store hardware or a venue contract.

| User                               | Who they are                                                                                                     | What they need from Shoptimal                                                   |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Shopper (primary)                  | Adult in outpatient recovery from TBI or another acquired brain injury; walks the store and uses a phone unaided | Know where to go next, never lose their place, get help without ending the trip |
| Caregiver (secondary)              | Escorts the shopper or shops for them today                                                                      | Confidence the shopper can go alone; time back                                  |
| Occupational therapist (secondary) | Uses shopping as a rehabilitation task; decides which patients are ready                                         | A tool to assign; trip logs as evidence of progress, with the shopper's consent |
| Map maintainer (internal)          | Team member now; sponsor or volunteer after handoff                                                              | Add and correct a store map in no more than 1 hour per store per week           |

People early in recovery from a severe injury are out of the target group; they may still need someone with them.

## Goals, non-goals and success metrics

The product succeeds if shoppers with brain injury ask for less help on an app trip than on a paper-list trip. Everything else supports a recommendation to the sponsor to continue, revise or stop.

### Goals

1. Guide a shopper through a full trip in either pilot store, one stop at a time, from a list they typed themselves.
2. Never send a shopper to a wrong aisle with confidence; show "unknown" instead of guessing.
3. Survive interruptions: a call, a crash or a closed app returns the shopper to the same stop.
4. Build and maintain store maps without retailer data or store hardware.
5. Stay free to users, with running costs low enough for grants or a volunteer host.

### Non-goals for this release

- In-aisle or shelf-level guidance, including the AR addendum (ENGS 290, off the critical path).
- Live turn-by-turn positioning, stock levels, prices or budgeting.
- Stores beyond Hannaford West Lebanon and the Hanover Co-op.
- Languages other than English.
- Any medical claim, medical data or demographic data.
- Revenue, ads or subscriptions.
- Automated map updates without human review.

### Success metrics

Comparison study, 10 to 15 participants, each shopping once with a paper list and once with the app.

| Question                                    | Measure                                                                      | Threshold for "yes"                                                                        |
| ------------------------------------------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Does it reduce the need for help? (primary) | Help requests per trip, counted by an observer                               | Fewer with the app for at least 70% of participants; median of 1 or fewer per app trip     |
| Do users find their items?                  | Items found out of 10                                                        | Average of 9 or more with the app, and not lower than paper                                |
| Is it usable and wanted?                    | SUS; "would you use it next trip?"; confidence before and after              | Mean SUS above 70; at least 70% would use again; median confidence change zero or positive |
| Is it safe in a store?                      | Sessions stopped; critical errors (wrong aisle, app failure, disorientation) | No session stopped because of the app; 1 or fewer critical errors per 10 trips             |
| Can maps be kept current?                   | Logged survey, review and correction hours                                   | 1 hour or less per store per week                                                          |
| Will anyone sustain it?                     | Written statements from the sponsor, clinics, stores or campus groups        | At least one named party willing to own or host it after March 2027                        |

With 15 completers the study has 82% power to detect only a large effect (dz = 0.8), so it estimates effect size and does not confirm efficacy.

## Core user flow

A trip has two parts: setup at home, then one stop per screen in the store. Each in-store screen asks for one decision and shows at most two primary buttons.

1. **Pick a store.** The shopper chooses Hannaford West Lebanon or the Hanover Co-op.
2. **Type the list.** Each item is matched to a store category and then to an aisle. Items the app cannot place stay on the list as "location unknown."
3. **Review the trip plan.** The plan shows only the stops on this list, in walking order, with a time estimate. Items in the same aisle form one stop.
4. **Follow one stop at a time.** The screen shows the aisle, the section, the item, a short hint and any other name the item goes by. A bar across the top shows progress through the trip.
5. **Tap "Got it" or "Can't find it."** "Can't find it" offers three choices: show a help card to a store worker, report the spot as empty, or skip for now. Every choice moves the trip to the next stop.
6. **Undo if needed.** Undo reverses the last tap.
7. **Resume after any interruption.** State is saved on the phone after every tap, so reopening the app returns to the same stop with the same items checked off.
8. **Finish at checkout.** The trip log syncs to the database when the phone is online.

A shopper who prefers a map can switch to a view that outlines the aisles on the list and fills in the current one.

## Functional requirements

P0 features make up the MVP; P1 features go into the study version only if the MVP is on time; P2 is after handoff. Priorities are inferred from the proposal and need team sign-off; it says the map view and contributor photo uploads can wait if time is tight.

| ID  | Feature                   | What it must do                                                                                                                                        | Priority | Owner          |
| --- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | -------- | -------------- |
| F1  | Store selection           | Choose one of the two pilot stores before building a list                                                                                              | P0       | Swabir         |
| F2  | List entry                | Type items; save the list to the shopper's account and phone; a 50-item list is enterable in under 3 minutes                                           | P0       | Swabir         |
| F3  | Item matching             | Clean the text, check the per-store cache, call the language model only on a miss, save the answer; return a category from that store's list or "none" | P0       | Swabir         |
| F4  | Unknown items             | Show "location unknown" for any item without a verified aisle; keep it on the list                                                                     | P0       | Swabir, Wesley |
| F5  | Trip planning             | plan_trip groups items by aisle into stops and returns them in walking order with a confidence score per stop                                          | P0       | Wesley, Azizul |
| F6  | Routing                   | Shortest walk from entrance through all stops to checkout; no aisle visited twice                                                                      | P0       | Azizul         |
| F7  | Guided stop screen        | One stop per screen: aisle, section, item, hint, progress bar; two buttons, "Got it" and "Can't find it"                                               | P0       | Swabir         |
| F8  | "Can't find it"           | Help card for a store worker, report empty, or skip; each choice advances the trip and files a report for review                                       | P0       | Swabir         |
| F9  | Undo                      | Reverse the last tap                                                                                                                                   | P0       | Swabir         |
| F10 | Save and resume           | Persist trip state on the phone before the next screen appears; reopen at the same stop                                                                | P0       | Swabir         |
| F11 | Offline trip              | A started trip completes without a connection; with the model down, cached items resolve and the rest show unknown                                     | P0       | Swabir, Wesley |
| F12 | Accounts and access rules | Each shopper's lists and trips are visible only to their own account; maps are readable by all and writable only through review                        | P0       | Wesley         |
| F13 | Store maps                | Aisles, categories and walkable connections for both stores, each label checked by a second person                                                     | P0       | Azizul, Maya   |
| F14 | Review queue              | Reports and proposed map changes wait for a human check; a correction publishes as a new map version; a trip in progress keeps its version             | P0       | Wesley, Yvonne |
| F15 | Confidence score          | Match 50%, aisle check 30%, freshness 20%; a confirmed report drops match evidence to 30 and flags the item                                            | P0       | Yvonne, Maya   |
| F16 | Trip log                  | Record each stop's outcome and time for the study                                                                                                      | P0       | Wesley         |
| F17 | Alternate names and hints | Show other names for an item and a short location hint on the stop screen                                                                              | P1       | Swabir         |
| F18 | Item picture or icon      | A picture beside each item, requested by prototype testers                                                                                             | P1       | Swabir         |
| F19 | Map view                  | Outline of the aisles on the list with the current one filled in                                                                                       | P1       | Azizul, Swabir |
| F20 | Sign photo upload         | Contributor uploads an aisle-sign photo; Cloud Vision proposes categories; a person confirms before use                                                | P1       | Maya           |
| F21 | Shopper notes             | Notes from other shoppers such as "running low" under the item                                                                                         | P1       | Swabir         |
| F22 | OT access to trip logs    | An occupational therapist reads a shopper's logs with consent                                                                                          | P2       | Wesley         |
| F23 | Spoken mode               | Audio guidance for shoppers who would rather listen                                                                                                    | P2       | Swabir         |
| F24 | Route constraints         | Order stops by freshness, temperature and size, for example frozen items last                                                                          | P2       | Azizul         |

## Quality requirements

Each subsystem has a pass-or-fail test, so a failure traces to item matching, mapping, sign reading, routing or the phone app. A wrong aisle counts against the product more than an admitted "unknown."

| ID  | Requirement               | Acceptance test                                                            | Threshold                                                                                     | Subsystem    |
| --- | ------------------------- | -------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- | ------------ |
| R1a | Placement accuracy        | 50 held-out items per store checked against observed aisles                | 40 correct (80%) to pass; 45 (90%) design target                                              | Item matcher |
| R1b | Honest uncertainty        | Same 50 items                                                              | 3 or fewer (6%) shown in a wrong aisle; the rest of the misses show "unknown"                 | Item matcher |
| R1c | Category-to-aisle mapping | Survey every aisle sign in each store                                      | 100% of signs surveyed and confirmed by the team                                              | Store maps   |
| R1d | Sign reading              | 10 to 20 sign photos per store                                             | 90% of sign words captured; every reading confirmed by a person                               | Sign reading |
| R2  | Catalog coverage          | Items that resolve to an aisle; 50 misspelled entries                      | 300 or more items per store; each misspelling returns the right item, "unknown" or a question | Item matcher |
| R3  | Map upkeep                | Time from error report to republished map; logged review hours             | Within 1 week; 1 hour or less per store per week                                              | Store maps   |
| R4  | Save and resume           | 20 trips closed midway                                                     | Reopens at the same stop with the same items 100% of the time                                 | Phone app    |
| R5  | Connectivity              | Drop the network mid-trip; take the model offline                          | Started trip completes; cached items resolve, others show "unknown"                           | Phone app    |
| R6  | Responsiveness            | Route request for a 50-item list                                           | Returns in 5 seconds or less                                                                  | Router       |
| R7  | Setup time                | Enter a 50-item list and choose a store                                    | Under 3 minutes                                                                               | Phone app    |
| R8  | One step at a time        | Inspect every in-store screen                                              | One stop, one decision, 2 primary buttons at most                                             | Phone app    |
| R9  | Sensible route            | 20 lists per store                                                         | One stop per aisle; no aisle visited twice                                                    | Router       |
| R10 | Accessibility             | WCAG 2.2 AA audit; VoiceOver, TalkBack, largest system text, one-thumb use | Contrast and target size pass; usable in all four modes                                       | Phone app    |
| R11 | No store hardware or data | Build both store maps from surveys and sign photos only                    | Both maps complete and verified without retailer input                                        | Store maps   |

Privacy requirements apply to every feature: no medical, demographic or location data is stored, and the language model receives product names only.

## System design and AI dependencies

Every component reads from or writes to the database and none calls another directly, so each can be built and tested against sample data before the others are finished. The phone app never calls the vision or language services; server functions hold those credentials.

| Component             | What it does                                                                                       | Technology                                                                   | State at end of fall term                                                  | Owner        |
| --------------------- | -------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- | -------------------------------------------------------------------------- | ------------ |
| Phone app             | List entry, guided stops, trip state machine, local persistence                                    | React Native with Expo                                                       | Clickable React prototype on mock data; not connected to the backend       | Swabir       |
| Database              | Store data, item cache, trips, review tables; find_aisle and plan_trip; access rules; map versions | PostgreSQL on Supabase                                                       | Tables and both functions run on sample data; access rules not yet on      | Wesley       |
| Item matcher          | Product name to store category, cache first, model on a miss                                       | Server function plus a language model (OpenAI, model not yet chosen)         | Approach and test plan defined; baseline keyword lookup to compare against | Swabir       |
| Router                | Distances between stops, then the shortest visiting order                                          | Dijkstra plus Held-Karp; nearest-neighbor with pairwise swaps above 15 stops | Algorithm chosen; aisle coordinates empty; walk order is hand-set          | Azizul       |
| Mapping tool          | Manual aisle entry, neighbor assignment, 2D SVG map with route arrows                              | Custom tool                                                                  | Prototyped                                                                 | Azizul       |
| Sign reading          | Aisle-sign photo to proposed categories, confirmed by a person                                     | Google Cloud Vision                                                          | 97.8% capture on 6 test photos; pipeline from database to API set up       | Maya         |
| Review and confidence | Report queue, score updates, false-report logging                                                  | Database tables plus a reviewer workflow                                     | Scoring rule defined                                                       | Yvonne, Maya |

### When a model is wrong or unavailable

- The language model must answer with one of the store's categories or "none"; it stays in the app only if it beats the non-AI keyword baseline on correct placements without adding wrong ones.
- A shopper's confirmed "Can't find it" lowers the item's confidence from 100 to 65 and flags it. A second report moves it to the top of the queue. A reviewer checks in store within 7 days.
- While a flag is open the app still shows the aisle, with the lower score and a note that the location may have changed.
- If the language model is down, cached items resolve and uncached items show "unknown."
- Every Cloud Vision reading is confirmed by a person before it reaches a map.

Expected model cost is $5 to $100 a year for the language model and under $15 a year for Cloud Vision. Manual review time is the largest running cost, at about $5,100 of $5,500 a year at 1,000 users.
