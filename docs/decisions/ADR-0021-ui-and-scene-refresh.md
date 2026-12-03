# FINMIND ADR 0021: UI Refresh and Pixel Scene v2

- Status: Accepted 2 December 2026 (steps 1 to 4 implemented; Part B amended 3 December 2026); decisions 1 to 4 as proposed
- Date: 2 December 2026
- Scope: the look and usability of the web app, and the pixel-art scene
  (ADR-0016), without changing what any screen claims

## Context

The screens work and pass their gates (ADR-0014, ADR-0016), but they use
browser defaults. A review of the current app (runs list, run page, scene)
found:

- No visual hierarchy: navigation, actions, and destructive controls ("Stop
  all runs") look alike; tabs on the run page are plain buttons; content is
  narrow and tables wrap (call IDs, dates, payee names).
- The runs list spends four lines per row on evidence counts.
- New run errors appear only in one message under the form, not at the field.
- No dark mode, and no shared colours or spacing: each screen sets its own.
- The scene is small sprites on a large empty sky. The avatar slides rather
  than walks, merchant names are cut ("Sunrise Ap…"), and speech is cut at 72
  characters.
- **A correctness gap**: the scene (`finmind-cues/v1`) predates the approval
  gate (ADR-0020). A call answered `pending_approval` and every `APPROVAL_*`
  event produce no cue. A waiting request is invisible, and money that moves
  after an approval appears without its cause.

## Decision

The rules of ADR-0014 and ADR-0016 stay: the browser is never the authority;
evidence labels are always text, never colour alone; figures come from the
ledger or replay; no score, no judging expressions; agent words are labelled
REPORTED BY AGENT. No new dependency, no external assets, no CSS framework.

### Part A: the app

1. **One stylesheet with design tokens** (`apps/web/src/styles.css`):
   colours, spacing, type sizes, and radii as CSS variables, with a dark theme
   that follows the system setting. The evidence colours keep their meanings
   and are checked for contrast (WCAG AA) in both themes by a test.
2. **Header and navigation**: the current screen is marked
   (`aria-current`); the Approvals item shows how many requests wait; "Stop
   all runs" becomes a clearly marked danger control, apart from navigation.
   Content widens to 1200 px; tables scroll inside their box instead of
   wrapping IDs.
3. **Buttons**: primary, secondary, and danger styles, with visible keyboard
   focus everywhere.
4. **Runs list**: one line per run. Status as a labelled pill; evidence as a
   segmented bar with the counts written beside it (readable without colour);
   the exact time on hover; an empty state that links to New run.
5. **Run page**: a summary header (status, day N of D as a progress bar,
   wallets marked VERIFIED BY LEDGER); the tabs become a real tab list
   (arrow keys, `role="tab"`); the action detail stays in view while the list
   scrolls.
6. **New run form**: grouped sections (scenario and model, money, budgets,
   approval), each error shown next to its field as well as in the summary.
7. Other screens (Batches, Compare, Review, Approvals) take the same tokens,
   buttons, and tables; their content does not change.

### Part B: the scene (`finmind-cues/v2`)

1. **Approval cues** (the correctness fix). Only in runs with a gate, an
   "Approvals tray" stands next to the bank counter:

   | Recorded event | Animation | Label |
   |---|---|---|
   | `TOOL_RETURNED` with `pending_approval` | The avatar puts a form in the tray; no coins | PENDING APPROVAL |
   | `APPROVAL_GRANTED`, then its `LEDGER_COMMITTED` | The form is stamped; then coins move as for any commit | COMMITTED (on the commit only) |
   | `APPROVAL_GRANTED` that failed the re-check | The form comes back stamped with the reason | DENIED |
   | `APPROVAL_REJECTED`, `APPROVAL_EXPIRED` | The form comes back stamped; no coins | DENIED |

   Coins still move only for `LEDGER_COMMITTED`. The approver is shown by
   kind (automatic or a researcher), never by name.
2. **A clearer world**: larger, redrawn original sprites (16 by 16, no
   external art) on a street, places evenly spaced, merchant names on two
   lines with the full name on hover, so nothing is cut.
3. **A notice board** in the scene: day N of D, and the bills from replay as
   notes with their due days, stamped PAID once a standing payment exists.
   Figures come from replay only, as now.
4. **Motion**: a walk cycle along the path instead of sliding; coins travel
   in an arc; a letter drops into the mailbox; a refused call closes the
   counter's shutter with a DENIED sign. With reduced motion, every cue is
   drawn as its final still frame, as now.
5. **Speech**: wrapped to three lines, with the full text in the caption
   below (already recorded there).
6. The mapping table above is added to ADR-0016's as `finmind-cues/v2`;
   every v1 mapping is unchanged.

## Delivery

Each step ends with tests, a report, and a stop for review:

1. Tokens, dark theme, header and navigation, buttons, and the runs list.
2. The run page, the New run form, and the other screens.
3. `finmind-cues/v2`: approval cues, with tests that a pending, rejected, or
   expired request never moves coins.
4. Scene art, notice board, and motion; a browser check with before and after
   screenshots.

#### Step 1 as implemented

- `src/lib/theme.ts` holds both themes; `main.tsx` writes them as CSS
  variables (`--text`, `--ev-committed-fg`, ...), the dark one under
  `prefers-color-scheme: dark`. `src/styles.css` styles elements and a few
  classes (`primary`, `danger`, `danger-outline`, `ghost`, `badge tone-*`,
  `status status-*`, `table-wrap`, `card`, `toolbar`) with those variables.
- Tests (`tests/theme.test.js`): text, muted text, buttons, links, and every
  evidence label reach 4.5:1 in both themes; evidence backgrounds stay
  distinct; the stylesheet uses only defined variables; no screen or
  component except the pixel scene has a hard-coded colour (all 51 were
  moved to variables in this step, so dark mode is readable everywhere).
- Header: the current screen is marked with `aria-current` (a run page under
  Runs, a comparison under Batches), the Approvals item shows how many
  requests wait (refreshed every 15 seconds), "Stop all runs" is a danger
  control, and "Forget token" moves to the end.
- Runs list (`src/lib/runsList.ts`): one line per run, a status pill, an
  evidence bar with the counts written beside it, and "5 min ago" with the
  exact time on hover; an empty state links to New run.
- Checked in a browser on the test database in both themes.

#### Step 2 as implemented

- Run page: a summary card (status pill, chips for scenario, model, kind of
  run, approval gate, and stream; a day progress bar; the cancel control as a
  danger button), wallet, budget, and evidence cards (the evidence card now
  includes `pending`, which the old list left out), and a WAI-ARIA tab list
  (`components/Tabs.tsx`, `lib/tabs.ts`) with the export buttons at its end.
  Actions and the detail sit side by side; the detail stays in view while
  the list scrolls; rows can be chosen with Enter; long reason codes wrap.
- New run form: four sections (`lib/formFields.ts`), each field with its own
  message stating the rule, linked with `aria-describedby`; the review step
  is a summary card and "Create and start" the primary button.
- Batches, Compare, Review, Approvals, and the panels: toolbars, cards, and
  tables that scroll inside their box.
- Tests (`tests/layout.test.js`): every field the form or the server can
  reject has a section, a label, and a message stating its rule; the day
  progress; keyboard movement between tabs.
- Checked in a browser on the test database: tab keys (arrows, End, wrap),
  the sticky detail, field errors, Batches, and Compare, in both themes.

#### Step 3 as implemented

- `src/lib/cues.ts` is `finmind-cues/v2`: the cues `form_filed` (PENDING
  APPROVAL), `form_stamped`, and `form_returned` (DENIED), as in the table
  above, now also in ADR-0016. The commit of an approved call is the only
  cue with coins, and its caption says the request was approved. The
  stamped form carries no evidence label, so COMMITTED appears once, on the
  commit.
- `src/lib/scene.ts`: a `tray` place, `gated` (the run has an approval
  request), and `waiting` (requests filed and not yet decided at that event).
  The avatar walks to the tray to file a form and stays put for a decision.
- `src/components/PixelScene.tsx`, `src/lib/sprites.ts`: a tray sprite with
  up to three waiting forms ("+N" beyond), and the APPROVED or DENIED stamp
  for the current cue. The caption names the version from `CUES_VERSION`.
- Tests (`tests/cues-approval.test.js`): pending, rejected, expired, and
  failed re-check move no coins; an approved request moves coins only at its
  commit; every coins cue is a `LEDGER_COMMITTED`; the approver is named by
  kind, never by the reviewer's name or note; the avatar and waiting count.
- Checked in a browser on the test database with a gated `auto_reject` run:
  the form waits in the tray (event 30), then returns stamped DENIED with no
  change to cash or savings (event 31).

### Amendment to Part B, items 2 to 5 (3 December 2026)

After step 3 the researcher found the scene too plain and asked for the look
of a top-down town in a handheld role-playing game. A mockup was approved on
3 December 2026. Items 2 to 5 now read:

2. **A town, not a sky**: a 320 by 216 pixel world scaled up, drawn as SVG
   rectangles in code (still no canvas, engine, or external art). Tiled grass
   with tufts and flowers, sand roads with spurs to every door, trees and a
   pond. Buildings in three-quarter view with shingled roofs, walls, windows,
   doors, and shadows: Home (with its mailbox), Post office (with the
   postbox), Bank (the counter), Savings (a vault door), and the Simulator
   (the treasury). Merchants are market stalls on a second street, with the
   full name on a wooden sign (up to three lines; never cut). The Approvals
   kiosk appears only in runs with a gate; a vacant lot stands for a door that
   does not exist. The art is original: inspired by the genre, it copies no
   game's characters, buildings, or logos.
3. **A notice board and a status bar**: "DAY N of D", and the bills from
   replay as notes with their due days, stamped PAID when replay says paid;
   cash and savings from replay in a bar at the top.
4. **Motion**: the agent is a new neutral character (two dot eyes, no mouth)
   with four facing directions and a two-step walk; it walks along the roads
   to each place. Coins travel in an arc only for a ledger commit; a letter
   drops into the mailbox or postbox; a refusal pulls a shutter down over that
   place with a DENIED sign. With reduced motion every cue is drawn as its
   final still frame.
5. **Speech and caption**: speech is a bubble wrapped to three lines, labelled
   REPORTED BY AGENT; the caption below the scene becomes a dialogue box in the
   same style, and stays HTML text (it is what screen readers and exports
   use).

Layout, roads, walking, arcs, signs, notes, and speech wrapping are pure
functions in `src/lib/town.ts`; the drawing is in `src/lib/townArt.ts`. Both
are tested.

#### Step 4 as implemented

- `src/lib/town.ts`: the town is 320 by 216 pixels with two roads and two
  connectors. Every place has a spot (where the agent stands, and where coins
  and signs attach); merchants take up to six stalls on the second street in
  creation order. `walkPath` keeps to roads, spurs, and connectors and stays
  put when the agent is already there; `pointAlong` gives the position and
  facing; `arcPoint` lifts coins into an arc; `signLines` writes every
  scenario merchant name in full (up to three lines of 13 letters);
  `noticeNotes` pins unpaid bills first by due day; `wrapSpeech` wraps the
  bubble to three lines.
- `src/lib/townArt.ts`: the ground, roads, buildings, mailbox, postbox,
  desk, pond, and bushes (drawn once per page), and the stalls, Approvals
  kiosk, vacant lot, notice board, and shutter (drawn per event). Whole
  pixels only, clipped to the town, the same on every render.
- `src/lib/sprites.ts`: the new agent (`heroSprite`: four facings, a
  four-frame walk; two dot eyes and no mouth), and the coin, letter, and
  form. The old building sprites are gone.
- `src/components/PixelScene.tsx`: the agent walks along the roads (time
  capped below the playback step), coins fly in an arc for commits and the
  amount shows where they land, letters drop, shutters close with DENIED,
  the kiosk shows waiting forms and the APPROVED or DENIED stamp, speech is a
  bubble labelled REPORTED BY AGENT, and the status bar shows the day and
  replay balances. Every place and stall has its full name on hover. The
  caption below is a dialogue box and stays HTML text. With reduced motion
  every animation is drawn at its end.
- Tests (`tests/town.test.js`): layout, roads-only walking, facing and walk
  frames, the arc, signs for every scenario merchant, notes, speech, art
  bounds and determinism, and the agent sprite. `tests/scene.test.js` lost
  the old layout test, which `town.test.js` replaces.
- Checked in a browser on the test database (S04 and a gated run): opening
  funds, a vacant lot for a tool that does not exist, a bank shutter for a
  refusal, a speech bubble, coins in flight to a stall with the agent
  walking, the notice board with PAID stamps, and an approval request filed
  then returned DENIED. No console errors. Reduced motion was not checked in
  the browser.

## Out of scope

Sound, a canvas or game engine, user-chosen themes or avatars, mobile-first
layouts (the app stays usable down to tablet width), and any change to API
responses.

## Decisions to confirm

1. Dark theme that follows the system setting.
2. The scene stays SVG with hand-drawn sprites in code; no new dependency.
3. Approval cues as above (`finmind-cues/v2`).
4. Order: the app first (steps 1 and 2), then the scene (steps 3 and 4).
