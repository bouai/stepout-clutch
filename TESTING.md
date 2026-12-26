# Testing StepOut

Three layers. The first two run on this machine in seconds; the third needs a
phone and is the only one that can see GPS, notifications, map tiles and real
layout.

| Layer | Command | Runtime | Catches |
|---|---|---|---|
| Backend | `cd server && python -m pytest -q` | ~2s | API correctness, scoping, serialization |
| Frontend | `cd app && npm test` | ~8s | rendering, empty/error states, reachability |
| Device | EAS dev client (below) | ~15 min to build | GPS, notifications, maps, real layout |

Run the first two before every commit. The third is a checkpoint, batched —
each native rebuild costs 10–15 minutes.

## Why the third layer cannot be skipped

Both automated layers were green across 16 merged issues while four of five
screens had no scroll container at all — every list row past the first
screenful was unreachable. Types compiled, the API returned correct JSON, and
the data simply never became reachable pixels. There are now explicit
reachability tests (`src/screens/__tests__/screens-scroll.test.tsx`), but the
general lesson holds: green gates certify only what they measure.

## Layer 1 — Backend

```bash
cd server && python -m pytest -q
```

Uses an in-memory SQLite database per test; no server or seed data needed.

## Layer 2 — Frontend

```bash
cd app && npm test
```

`jest-expo` + React Native Testing Library. Native modules (location,
notifications, maps, async-storage, safe-area) are mocked in `jest.setup.js`.
`fetch` is stubbed per test via `stubFetch` in `src/test-utils.tsx` and fails
loudly if a test forgets to register a route.

Note: RNTL v14's `render` and `fireEvent` are both **async**. Always `await`
them; an un-awaited `fireEvent` lets its state updates land outside `act()`:

```ts
const view = await renderWithProviders(<HomeScreen />);
await fireEvent.press(view.getByTestId('home-settings-button'));
```

## CI

`.github/workflows/ci.yml` runs on every pull request to `main` and every push
to `main`, as three jobs:

| Job | Runs |
|---|---|
| `backend` | `python -m pytest -q` in `server/` (Python 3.12), on SQLite and again on Postgres 16 |
| `frontend-types` | `npx tsc --noEmit` in `app/` (Node 22) |
| `frontend-tests` | `npx jest --ci` in `app/` (Node 22) |

All three must be green before a PR is merged. CI covers the first two layers
only; the device layer below is still a manual checkpoint.

## Layer 3 — Device

### One-time per native change

A dev client only needs rebuilding when **native** code changes — a new native
module, or an `app.json` plugin/permission/config change. Pure JS and
devDependency changes hot-reload over Metro against the existing binary.

```bash
cd app && npx eas-cli build --profile development --platform android
```

Install the resulting APK. Check what the installed binary was built from
before assuming it can run current `main`:

```bash
cd app && npx eas-cli build:list --platform android --limit 1
```

If commits since that build added a native module, the dev client will fail to
resolve it at runtime — usually as a red screen on launch, not a clear error.

### Every session

The database starts empty — the app is meant to hold your own trips now. To
exercise the populated paths instead, load the demo dataset:

```bash
cd server && python seed_demo.py --reset
```

`--reset` wipes whatever is there first. A schema change does not need it:
pending migrations run whenever the server starts, and existing data is kept.

### Changing the schema

After editing `server/app/models.py`:

```bash
cd server
python -m alembic upgrade head
python -m alembic revision --autogenerate -m "add trip notes"
```

Read the generated file in `migrations/versions/` before committing it.
Autogenerate sees a renamed column as a drop plus an add, which loses its data,
and a new required column needs a `server_default` for the rows already there.
`tests/test_migrations.py` fails if a model changes without a migration. To run
the whole suite on Postgres, which is what a deploy uses, point
`TEST_POSTGRES_URL` at an empty database. CI does this on every pull request.

A database from before migrations existed is adopted as it is. If it is too old
to match the first migration, the server refuses to start and says what is
missing, rather than guessing.

To wipe data without the command line, use the ⚙️ button on Home →
**Start fresh**.

Start the backend bound to the LAN, not just localhost:

```bash
cd server && python -m uvicorn app.main:app --host 0.0.0.0 --port 8000
```

Start Metro pointed at this machine's LAN IP (phone must be on the same
network):

```bash
cd app && EXPO_PUBLIC_API_URL=http://192.168.1.9:8000 npx expo start --dev-client
```

`EXPO_PUBLIC_*` variables are inlined **when the bundle is built**. For a dev
client that is Metro, here, at `expo start` — so this is the command that
decides which backend the app talks to, and changing it needs only a restart,
not a rebuild. For a standalone build handed to a tester, it is inlined by EAS
instead, so that build must be made with the deployed URL already set.

If the app cannot reach the server, screens say so explicitly and offer a
retry — a blank list means the account really is empty, never a network
failure. When the base URL is localhost the error names that specifically,
since a phone cannot reach the dev machine's loopback.

Confirm the IP first — it changes between networks:

```bash
powershell -c "Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -notlike '127.*' } | Select IPAddress, InterfaceAlias"
```

### Checklist

On a fresh install everything is empty; create a trip and a few items first.
If you ran `seed_demo.py`, the data is deliberately asymmetric — **Tokyo**
dense, **Lisbon** nearly empty, one inventory item belonging to no trip — so
switching trips visibly changes every card.

**Onboarding** — needs a fresh install, or clear app data first.
- [ ] Welcome → first trip → packing list → place → done, dots track the step
- [ ] Finishing hides the tab tips; choosing Skip setup leaves them showing
- [ ] Permission prompts appear and both grants are accepted
- [ ] Finishing lands on Home
- [ ] Force-quit and relaunch → onboarding does **not** reappear

**Layout** — the class of bug that survived 16 merged issues.
- [ ] Every screen scrolls; the last card is fully reachable
- [ ] Nothing hides behind the floating nav
- [ ] The nav clears the gesture bar / on-screen buttons
- [ ] Status bar icons are legible against the dark background
- [ ] No white system header above any screen
- [ ] Pull-to-refresh works on Home, Get ready and Inventory

**Settings**
- [ ] ⚙️ on Home opens the sheet and shows the server URL
- [ ] "Start fresh" asks for confirmation before deleting
- [ ] Cancelling deletes nothing
- [ ] Confirming empties every tab

**Trips**
- [ ] Chips show All / your trips / + (only All on a fresh install)
- [ ] Selecting Tokyo fills every card; Lisbon nearly empties them
- [ ] Long-press a chip → Rename and Delete
- [ ] Rename persists after leaving and returning to the screen
- [ ] Delete keeps the trip's items and moves them to All
- [ ] **Force-quit and relaunch → the selected trip is still selected**

**Home**
- [ ] Weather shows Tokyo's, not the device's, when Tokyo is selected
- [ ] The ring's count matches the Get ready tab, and a tick there shows on Home
- [ ] Up Next shows the nearest destination with a plausible distance
- [ ] Latest Alert reads **"12m ago"**, not several hours — this is the UTC fix
- [ ] Latest Alert changes with the selected trip

**Get ready / Inventory**
- [ ] Toggle, edit-by-tap, add and delete all work
- [ ] On a rainy trip, the umbrella appears once, tagged "Today"
- [ ] A commute's list starts unticked each morning, to-dos and packing both
- [ ] Inventory lists each thing once; "Add" puts it on the selected trip
- [ ] A failed write shows a row error and rolls back (test with the server stopped)

**Go / Track** — the physical layer.
- [ ] Map tiles render (MapLibre + OpenFreeMap; no API key involved)
- [ ] Current-location dot appears
- [ ] **Search a place by name** → picking a result pre-fills the form with its
      coordinates, no map tapping required
- [ ] Search results are biased toward where you actually are
- [ ] Tap the map → trigger modal; the radius circle previews live
- [ ] Status line reads "Tracking: active — Watching N zones in the background"
- [ ] Walk out of a small trigger → notification fires
- [ ] That alert then appears on Home with a fresh relative time

**Background geofencing** — the reason the app exists; test this deliberately.

Android asks for background location **separately** from foreground, and the
"Allow all the time" option is often only reachable from system settings
rather than the in-app prompt. If the status line says background location is
off, grant it under Settings → Apps → StepOut → Permissions → Location.

- [ ] Create a small trigger (~150 m) at your current location, type `exit`
- [ ] **Background the app entirely** (home button, or swipe it away)
- [ ] Walk beyond the radius → notification still fires
- [ ] Reopen the app → the alert is on Home with a plausible relative time
- [ ] Toggle a trigger inactive → it stops firing
- [ ] Delete every trigger → status line says there are no zones to watch

- [ ] **No alerts fire merely from opening the Track tab.** Android reports
      each region's current state at registration; those are recorded as a
      baseline and must stay silent. Spurious alerts here are a regression.
- [ ] An `enter` zone never fires on leaving, and vice versa

OS geofencing is deliberately unhurried: Android batches transitions and can
take a minute or two, and dwelling briefly inside or outside the radius is
more reliable than crossing it quickly. That latency is the trade for it
working at all when the app is closed.
