# Reconstructing and Predicting Formula 1 Race Pace

*A browser-based race replay engine and a lap-time prediction pipeline*

## Abstract

Formula 1 publishes detailed timing and telemetry data for every session through
public APIs, but that data arrives as raw, disconnected tables — not something a
fan or a student can point a browser at and watch. This project has two parts that
share one goal: turning that raw data into something usable. The first part is a
race replay engine, built in React and TypeScript, that fetches a completed race's
real position and telemetry data and plays it back like a live broadcast, with a
track map, a running leaderboard, and per-driver telemetry. The second part, still
in progress, is a machine learning pipeline that predicts each driver's next lap
time during that replay, trained on three seasons of real lap data. A first model,
built by a collaborator, has been tested on races it never saw. In normal races it
beats a simple three-lap average by 4 to 12%, and its weaknesses are measured and
documented in Section 6, along with the plan to fix them. A second version, which
also learns from the current season's earlier races, improves on it by a few
hundredths of a second per lap on normal racing laps. A third piece predicts the
podium before the start (Section 7). Tested on 56 races, none of the models tried,
including Random Forest and XGBoost, picks podium finishers better than the
starting grid. The best gives more honest probabilities, and that model's
predictions are shown in the replay. The same approach (fetch once, check, serve
static files) now also drives the rest of the site: real standings, calendars,
results and line-ups for F1 and for MotoGP, and standings, results and race weather for Formula E and GT3,
which publish no lap timing at all (Section 3.8). Every race winner the site shows, 167 across the four series,
matches an independent source (Section 3.9). MotoGP publishes no track positions, so for all
39 MotoGP races of 2025 and 2026 a replay was rebuilt from official sector times alone: a quasi-steady-state lap simulation
estimates each rider's speed around every corner from the shape of the track, and that speed curve is stretched
so every rider crosses each timing line at the real moment (Section 8). Both halves
turned out to involve more hidden problems than expected — data that looks right
but isn't, limits that shape the whole design, and one mistake in particular, data
leakage, that would have made the prediction model look perfect while actually
being useless. This paper documents what was built, how, and what went wrong along
the way.

## 1. Introduction

Two public data sources make a surprising amount of real Formula 1 data available
for free: [OpenF1](https://openf1.org), a REST API with no authentication required,
and [FastF1](https://docs.fastf1.dev), a Python library that wraps F1's own timing
systems. Between them, you can get a car's exact position on track several times a
second, its speed and gear and throttle, every lap time, every tyre choice, and the
weather at the time — for any session since 2023 (OpenF1) or several years further
back (FastF1).

What neither of these gives you is a finished product. They give you data. This
project builds two things on top of that data: something to *watch* (the replay
engine) and something to *predict with* (the lap-time model). The two halves use
different data sources for a deliberate reason, covered in Section 3.

## 2. Data sources

| | OpenF1 | FastF1 |
|---|---|---|
| Used for | Race replay (runs in the browser) | Lap-time model training data |
| Access | Plain REST API, works directly from JavaScript | Python library only |
| Rate limit | 3 requests/second, 30/minute (free tier) | No hard limit, but a slow first download per session |
| Strongest for | Live position data (x/y coordinates, ~4Hz) | Lap-level detail (tyre age, flags, results) |

The replay engine needs to run entirely in a user's browser, so it needs an API
that a browser can call directly — that's OpenF1, which allows cross-origin
requests from anywhere. The ML pipeline runs offline, as a batch job that builds a
training file once, so it doesn't need that constraint, and FastF1 gives richer
per-lap detail (tyre age, track status, official results) that OpenF1 doesn't
expose in the same clean form.

MotoGP data comes from the results service behind motogp.com. It is not a documented public API: it answers
scripts but refuses requests made from a web page, so, like FastF1, it is used only offline, by scripts that
write the files the site reads. No series other than F1 publishes a public stream of car positions (not MotoGP,
GT3, IndyCar or NASCAR), so a track-map replay like F1's is possible only for F1. For the others, a replay would
have to be rebuilt from lap and sector timing; Section 8 does this for every MotoGP race of
2025 and 2026.

Formula E and GT World Challenge Europe (GT3) data comes from the series' official results pages, read as web pages
because neither has a data API, and neither publishes lap or sector times (Section 3.8). Weather for those two series
comes from Open-Meteo's historical service (ECMWF ERA5 reanalysis), and Wikipedia's season articles serve as the
independent source for checking results (Section 3.9).

## 3. The replay engine

### 3.1 What it does

Under the dashboard's Live Telemetry tab, a user can load a real, completed race
and watch it replay: cars move on a circuit map at their actual recorded
positions, a leaderboard updates live, and up to three pinned drivers show live
speed, gear, DRS state, and throttle/brake bars — all driven by real recorded
data, not simulation.

### 3.2 The core engineering problem: too much data for a browser tab

A full race generates roughly 46,000 position samples per driver. Measured against the
API, one driver's full-race position history is 46,538 samples and 5.9 MB of raw JSON text;
across 20 drivers that is about 118 MB for positions alone, and about 266 MB if every driver's
car telemetry (speed, throttle, gear) is fetched as well. Parsed into ordinary JavaScript
objects it would occupy more than the text does (not measured), which is a lot for a browser tab
to hold for a feature that is meant to feel instant.

The fix was to avoid keeping that data as objects. Each API response is parsed once, its
numbers are copied into fixed-size **typed arrays** (one flat array per field: time, x, y,
instead of one object per sample), and the parsed JSON is immediately discarded. At 12 bytes
per sample (three 4-byte numbers), one driver's positions take about 0.56 MB, roughly a tenth
of the JSON text (by arithmetic from the measured sizes; heap use in a running browser was not
profiled). Typed arrays are also contiguous blocks of numbers, so reading and interpolating a car's
position during playback needs no per-sample objects. The frame rate was not profiled, and the
render loop still creates a small temporary object for each car on each frame, so the claim is
a smaller, simpler data store, not an allocation-free or measured-60-fps loop. Car telemetry is
fetched only for drivers pinned to the HUD, so the app never holds the full 266 MB.

### 3.3 Loading strategy

OpenF1's free tier caps requests at 3 per second and 30 per minute. A full grid's
worth of data is about 27 requests, so loading is split into two tiers: seven small
metadata calls (drivers, results, laps, weather) load first, giving a usable
leaderboard in under a second, and then each driver's position data streams in
one at a time, front-runners first, so the track map starts showing movement long
before the last car's data has arrived.

### 3.4 Data that had to be derived, not fetched

Two things the replay needed don't exist as API fields at all:

- **The shape of the circuit.** There is no "track outline" endpoint. The circuit
  is drawn by taking one clean, representative lap from the race itself and using
  its recorded path as the track's centreline.
- **DRS zones.** Also not published directly. Inferred by checking, at every point
  around the track, whether multiple different drivers had their DRS open there —
  a consistent pattern across drivers marks a real zone rather than one car's
  isolated telemetry blip.

### 3.5 Bugs found while testing against real data

- **Wrong race-start time.** The session's listed start time is not necessarily
  when the race actually went green — Monaco 2024 was red-flagged at the start,
  delaying the real green flag by 44 minutes. Using the listed start time as the
  replay's zero-point made the lap counter and grid order wrong for the first part
  of the replay. Fixed by anchoring the clock to the first recorded green-flag lap
  instead of the session's listed start.
- **Dropped starting grid positions.** Starting-grid position data is timestamped
  *before* the session's official start time (sometimes by nearly an hour). A naive
  filter that discarded anything before the race start silently dropped every
  driver's starting position, which made the early leaderboard wrong until the
  first overtake. Fixed by treating position data as state that persists from
  before the clock starts, not as an event that only matters if it happens after.
- **A download cut off halfway killed the whole load.** One driver's full-race position history
  is several megabytes. When OpenF1 was slow, the download for the first driver started and then
  broke, and the replay stopped with a bare "Failed to fetch". The client retried failed
  connections but not a download that broke partway, so one cut-off ended the load. Downloads are
  now retried too, with a clear message if they keep failing. The cause was OpenF1 itself being slow:
  from the command line, one driver's position data took more than 7 minutes and timed out, while
  small requests worked.

### 3.6 Choosing a race, and showing stored predictions

A season and race selector covers every race from 2024 to 2026. The race list is generated offline from FastF1's schedule, so
it needs no network call. The OpenF1 identifier for a race is not stored; it is looked up by date when the race is loaded.
The rest of the telemetry page (classification, winner, fastest lap and sectors, speed-trap peak, and the winner's lap-by-lap
pace) comes from one small file per race, also built offline from FastF1. The page therefore shows real results even when
OpenF1 cannot be reached.

Model predictions follow the same pattern. They are computed once per race and stored as a file (29 KB for Silverstone 2026);
the browser only reads them. Each pinned driver's card shows the predicted time for the lap in progress. Once that lap is
finished, it shows the predicted and actual times and the difference. The actual time never appears before the lap is over,
and safety-car, VSC and pit laps carry a label instead of an error colour, because the model was not trained on them
(Section 6.4). Two races have stored predictions so far: Silverstone 2026 (round 9, from the first model) and
round 16 of 2026 (from the second model, Section 6.6). Each file records which model version and which training races
produced it.

When OpenF1 became reachable again, the lookup by date was tested live and found the round 16 session, but the replay could not
finish loading because OpenF1 was very slow (Section 3.5). The answer was to stop depending on it for these races. An **offline
replay pack** is built once per race from F1's own timing feed through FastF1: drivers, laps, tyre stints, weather, running order,
and each driver's position and car-telemetry traces, served as static files and turned into exactly the data structure the OpenF1
loader produces. A race with a pack makes no OpenF1 requests at all. Round 16 now loads in half a second and Silverstone in two,
compared with about a minute from OpenF1 on a good day. The predictions on the driver cards were then watched during playback and
match the stored files exactly. The trade-off is size: 12 to 15 MB per race on disk, of which about 5 MB is loaded up front.

The results section of the page can also switch between the race classification and the **qualifying** classification, with
each driver's Q1, Q2 and Q3 times, read from the same per-race files. Each driver's gap is measured against the quickest time in
the session where they were knocked out, as F1's timing screens do. Comparing a Q1 lap with the Q3 pole time would mostly
measure how much faster the track became in between. Finally, for races with a stored race-result prediction, the replay shows the
model's **predicted winners** (Section 7.7), only once that race's replay has been loaded.

### 3.7 Beyond the replay: real results for F1 and MotoGP

The dashboard around the replay started as sample data: eight drivers, seven teams and five races, with 2023's numbers labelled 2024
and, in one place, the wrong winner of the 2024 Monaco Grand Prix. It now shows real data throughout, and for two sports. Each sport
has its own address (`/f1`, `/motogp`; GT3 and Formula E are placeholders), and the standings, calendar and grid pages are shared: each
page takes the sport as a setting, and each sport's data module turns its own files into one common shape per page (standings, race
results). Adding a sport means writing its data module, not new pages.

Everything follows the approach already used for the replay and the predictions: fetch once, check, and serve static files.

- **F1** (2024-2026): the drivers' and constructors' standings, every round of the calendar with winner, pole, fastest lap and sprint
  winner, the full race and sprint classification of each race, and the season's grid with official headshots. They come from FastF1's
  official results and the race summaries already built for the telemetry page. The standings reproduce the official final tables
  (2024: Verstappen 437, McLaren 666; 2025: Norris 423, McLaren 833).
- **MotoGP** (2025-2026): the riders', teams' and constructors' standings, the calendar and full results of every Grand Prix, and the
  rider line-up with team colours and photos, from the results service behind motogp.com. That service is undocumented and refuses
  requests made from a web page, so it, too, is fetched offline. Summing every rider's race and sprint points across all results
  reproduces the official standings for every rider in both seasons, which is how one error was caught (Section 5.17).

The generated files (now about 440 MB, almost all of it offline replay packs) are kept out of version control and rebuilt by the scripts, so a fresh copy
of the repository has the code but not the data.

### 3.8 Formula E and GT3: results without timing

The site also covers Formula E (seasons 11 and 12, 2024-25 and 2025-26: 33 E-Prix) and GT3 racing through GT World
Challenge Europe (2025 and 2026: 20 rounds, 30 races). Neither series publishes the data the F1 and MotoGP pages are
built on. Formula E's official results pages and GT World Challenge's results pages show a classification per session
and nothing finer: no lap times, no sector times, no positions. Formula E's timing archive, run by its timekeeper Al
Kamel Systems, does not open without a login. A replay of either series is therefore not possible from public data,
and the pages for these two series are deliberately smaller: championship standings, a race results page and a
calendar, with no telemetry, replay or grid pages. (Among GT3 series, only IMSA's GTD classes in the United States
publish lap and sector times as open files, which would allow a replay like MotoGP's.)

Neither series has a data API, so the official results pages are read as web pages
(`ml/src/formulae/fetch_formulae.py`, `ml/src/gt3/fetch_gtwc.py`), and written in the same shapes as the F1 and MotoGP
files. The pages and screens are shared: each sport supplies its data module and the words it uses.

- **Formula E:** drivers', teams' and manufacturers' standings and the race classification of every round, with
  each driver's starting grid. The standings tables carry no wins or podiums, so these are counted from the race
  results.
- **GT World Challenge Europe:** the overall drivers' and teams' standings (the series has no manufacturers' title),
  the class standings (Gold, Silver and Bronze Cup, drivers and teams; Pro cars race for the overall title), and the
  classification of every race. The site's identifiers for the class tables change from season to season, so they
  are read from each season's list of tables rather than fixed. An Endurance Cup round is one race; a Sprint Cup round is Race 1 and
  Race 2. Each car has two or three drivers and a class (Pro, Gold, Silver, Bronze). The results pages give laps,
  gaps and best laps but no race time and no points; each car's points are taken from the drivers' standings,
  which list them per session, with the session columns mapped to rounds through the header's column spans.

The race results page follows the MotoGP race timing page without the replay: the winner, each finisher's gap to
the winner, two key figures (Formula E: the biggest climb from the grid and the retirements; GT3: the fastest lap
and the cars not classified) and the full classification, with a Race 1 / Race 2 switch and a class filter for GT3.

**Weather.** Neither series publishes weather either, so it comes from Open-Meteo's historical service: hourly
values from ECMWF's ERA5 reanalysis (Hersbach et al., 2020) on a grid of about 25 km. That is weather at the venue
reconstructed by a weather model, not a reading at the track: air temperature, humidity, wind, rain and cloud, but
no track temperature, which the pages state. For GT3 the window is each race itself: the event pages' timetables
give every race's start time (local and GMT) and the races last one hour (Sprint Cup), 24 hours (Spa), or, for the
other Endurance Cup races, an estimate from the winner's laps and best lap. Formula E does not publish past race
start times, so its window is race day at the venue, 10:00-22:00 local, and the pages say "rain on race day"
rather than "wet race", since a morning shower would otherwise mark the race wet. All 30 GT3 races and 33 E-Prix
have weather.

Traps found while building these pages:
- the GT3 calendar page uses two different date layouts in the two seasons;
- the GT3 pages spell some names differently ("Van Der Linde" in the standings, "van der Linde" in the results),
  which left the championship leader without a car until names were compared without case or accents;
- Formula E's standings have no car numbers, so its official three-letter codes are taken from the race pages, and
  it names one venue after its airport ("Sanya Fenghuang International Apt");
- three GT3 event pages have no map link, so their coordinates come from a short table;
- a weather window with a trace of drizzle was first labelled by its worst hour ("dry race · drizzle"); dry windows
  are now described by their most common sky.

### 3.9 Checking the results against an independent source

The checks in Sections 3.7 and 5.17 compare each source with itself: points added up from the race results against
the published standings. They cannot catch a source that is wrong, or a parser that reads the wrong column
consistently. So every race winner the site shows was also compared with an independent source, Wikipedia's season
articles (`ml/src/crosscheck_wikipedia.py`, reading the articles' source text through Wikipedia's public API).

| Series | Races compared | Winners matching |
|---|---|---|
| F1 2024, 2025, 2026 | 65 | 65 |
| MotoGP 2025, 2026 | 39 | 39 |
| Formula E seasons 11, 12 | 33 | 33 |
| GT World Challenge Europe 2025, 2026 (winning car of every race) | 30 | 30 |
| **Total** | **167** | **167** |

The internal checks also pass. Formula E: every driver's race points add up to their standings total, in both
seasons. GT3: every driver's and team's standings total equals the sum of its per-session points, in the overall tables
(264 rows) and the class tables. The
champions' totals appear in Wikipedia's standings tables (GT3 2025: 151.5 points for the drivers' champions and
183.5 for Team WRT; 2026: 131.5 and 152.5), and the Formula E drivers', teams' and manufacturers' champions of both
seasons match.

Reading Wikipedia's tables needed care of its own. A double-header's venue, or a GT3 round's two races, are single
cells spanning several rows, so a plain reader assigns the wrong column on the second row: the first comparisons
found "mismatches" that were all reading errors on this side. A small table reader that carries spanning cells down
fixed them. Two names also differ only in form ("Carlos Sainz" and "Carlos Sainz Jr."), and one GT3 article writes
car numbers as "No. 7" instead of "#7".

## 4. The lap-time prediction pipeline

### 4.1 Goal

Predict each driver's lap time, lap by lap, while an already-completed race is
being replayed — effectively simulating what a live prediction would have looked
like, using real historical data as the test bed.

### 4.2 Current dataset

Built from FastF1, covering every completed round of the 2024, 2025 and 2026 seasons at the time
of writing: **64 races, 71,674 lap-rows, 57 columns** (2024: 24 races, 26,604 laps; 2025: 24 races,
26,689 laps; 2026 so far: 16 races, 18,381 laps). One row is one driver's one
lap. Columns are ordered in six groups, so it is always clear where a value came from
(every column is explained in [`ml/DATA_DICTIONARY.md`](ml/DATA_DICTIONARY.md)):

1. **Identity** — season, round, race, country, driver, team
2. **Target** — the lap time we want to predict
3. **Reported, known before the lap** — grid and qualifying position and time, weather at
   the start of the lap, and the lap's tyre state (compound, tyre age, stint)
4. **Reported, measured during the lap** — sector times, four speed readings, running
   position, flag state and pit markers. Kept in one contiguous block because these can only
   be used from the *previous* lap (Section 5.1), plus a small block of FastF1's data-quality
   flags used only to filter rows
5. **Calculated** — exact arithmetic on reported data: previous lap time, the gap to the
   car directly ahead at the start of the lap (a traffic measure), the fraction of the race completed, total laps,
   constructor points before the race, qualifying gap to pole, and recent-form pace for
   each driver and team (average pace over their previous three races, relative to the
   field, so a slow track and a fast one are comparable)
6. **Estimated** — approximations, because the real value is not published: fuel load
   (derived from lap number and a burn-down from ~110 kg in 2024-25 or ~70 kg in 2026, treated as a shape, not an exact
   weight), and six numbers describing each circuit: its length (integrated from car speed, a few
   percent low) and its character (top speed, slowest corner, average speed, share of the
   lap at full throttle, and number of braking zones), all taken from qualifying telemetry so they
   are known before the race, and that gap to the car ahead converted to metres

The derived columns (groups 5 and 6, nineteen in all) carry a `DRI_` prefix in the data files, so a value we
computed can never be mistaken for one that F1 reported.

The raw pull and any data-cleaning or modeling decisions are kept as two separate
steps on purpose — nothing is filtered or dropped at fetch time — so that a
filtering rule can be changed later without re-fetching anything.

### 4.3 How the dataset is gathered

The training data is not downloaded from a dataset site. It is pulled directly from F1's
official timing feed through FastF1 by one script (`ml/src/fetch_season.py`), so every
column has a known origin and can be rebuilt on demand. For each completed race of the
season, the script:

1. **Selects the races to fetch** by comparing each round's race date with today's date, so
   races that have not happened yet are never requested.
2. **Downloads the race session**: every driver's every lap (timing, tyre, flag state), the
   official results, and the race's weather log (about one reading per minute, matched to each
   lap using the latest reading at or before that lap's start, so no future information is used). FastF1 caches each download on disk, so the first run takes several
   minutes and later runs are fast.
3. **Downloads the qualifying session** for the same weekend, giving each driver's
   qualifying position and best time, and, from the quickest qualifying laps' telemetry, the
   numbers describing the circuit's character.
4. **Estimates the circuit length** from qualifying car telemetry, since no public field provides it.
5. **Stacks all races into one table**, then **calculates** the derived columns: previous lap
   time, constructor points before each race, qualifying gap to pole, and each driver's and
   team's recent form.
6. **Estimates** the fuel load, then writes one CSV with columns ordered by origin, so every
   value is clearly reported, calculated or estimated.

Each season is built into its own file and validated on its own, and a combining script
stacks them into one training file, so re-running the current season as it grows never
touches earlier ones. The combined file was checked cell by cell against its sources and is an
exact copy (an early version was not: the default CSV reader nudged the last digit of floats, and
a text value in one column was read as missing). The build runs 14 automatic checks (16 on the combined file) (no duplicate laps, sector times
adding up to the lap time, estimated length times laps near the regulation race distance,
fuel starting at the assumed load, and others). Constructor points include sprint-race
points, which an earlier version left out; the corrected totals match the official
championship standings for every 2026 team, for 2025 after rounds 2 and 23 (both sprint
weekends), and for 2024 after five sprint weekends.

Practice sessions are downloaded separately, laps only, into their own table. Practice is
one row per driver per lap per session and the counts vary widely (one to 41 laps per driver
per session in 2026, with sprint weekends having a single session), so it does not fit the
race table's one-row-per-lap shape. Kept raw, it can later be summarised per driver per
weekend without downloading again. It now covers 2024 to 2026 (73,688 laps over 158 sessions). Checking it found
that in three weekends the fastest practice lap was 12-15% faster than the qualifying pole, because qualifying was
wet; this in turn showed that the circuit-character numbers, which are taken from qualifying, are distorted for those
three races (Section 5.13).

Quality checks run after each build: points before round 1 are zero for every team, the
three sector times sum to the lap time in all complete rows, estimated circuit length times
lap count lands on the regulation race distance for nearly every race, and the unusual null
counts are traced to a cause (drivers who set no qualifying time, drivers with no history yet).
A column-by-column description for collaborators who do not follow F1 is kept in
[`ml/DATA_DICTIONARY.md`](ml/DATA_DICTIONARY.md).

### 4.4 What was deliberately left out, for now

One data category is documented as available but not yet included: aggregated car
telemetry (average throttle, full-throttle share, DRS usage per lap). It is a realistic
addition once a baseline model exists, and is the heaviest job because it means slicing
per-sample telemetry for every driver and lap. (Weather, listed here earlier, has since been
added; see Section 4.2. Car telemetry is already downloaded, but only to describe the circuit: its length from the
race, and its character from qualifying.) Including it from the start would have made debugging the pipeline harder without
yet having a working baseline to compare against.

One category was planned and then dropped entirely: ERS/battery energy deployment
per lap. This does not exist in any public F1 data source for any season — F1 does
not release it — so it was removed from the feature plan rather than built around
a field that was never going to return data.

### 4.5 How data leakage is being handled (current plan)

The model's job is to predict each lap of a race that has already finished while that race is
replayed. The risk is that a model which has seen the race's real lap times would "predict"
them flawlessly (Section 5.1). The plan below is the current design. A first model has since been
trained and tested (Section 6). It follows rules 2 to 4 but not yet rule 1, and Section 9 lists what is
built.

**1. Walk-forward training, one model per race.** For any race being replayed, the model is
trained only on races that happened strictly before it: earlier rounds of the same season, and
earlier seasons if they are added. A separate model is built for each race in this way. The
training script will check automatically that the latest training race comes before the target
race, and fail the build otherwise, so the rule cannot be broken by accident.

**2. Only information available before the lap starts.** Inside the replayed race the model may
use that race's own earlier laps (the previous lap time, recent average pace, the gap to the car
ahead as the lap began), because a live predictor would know them. It may not use the lap being
predicted or anything after it. Measurements taken during or after a lap (its sector times, speed
readings, end-of-lap position) are usable only as the previous lap's values. Every column in the
dataset is marked with which case it falls into (`ml/DATA_DICTIONARY.md`).

**3. Information from before the race is legitimate, even in a replay.** Qualifying and
practice took place before the race, so using it for a race that is replayed later is
not leakage: it is what a predictor would have known on race day. These are inputs for the laps
being predicted. They are not training rows, because training needs real lap times, and those
exist only for earlier races, which carry their own qualifying information.

**4. Season-level features use earlier races only.** Constructor points and each driver's and
team's recent form are calculated from the races before the one in question (Section 5.1,
form one).

**Coping with a car that is much faster than last year.** A model that learned absolute lap
times from earlier seasons would be several seconds wrong for a car that is much quicker, or
for new regulations. The intended answer is to take the level of pace from the current race (the
recent laps and that weekend's qualifying) and to use history only to learn how lap time changes:
tyre wear, fuel burning off, traffic. The target would therefore be the change from the previous
lap and not the raw lap time. This is a hypothesis to test, not an established result.

**Serving the predictions.** All training happens offline, once. The predictions for each race
are saved as a file, and the replay loads the file for whichever race is being replayed, so
nothing is trained at replay time and the browser never runs a model. When a new race finishes,
one more model is trained and its file is added; nothing built earlier is retrained.

**How it will be judged.** Results will be walk-forward errors in seconds, reported per race and
separately for ordinary laps and disrupted ones (pit stops, safety cars). The benchmark is the
trivial predictor that repeats the previous lap: on laps whose previous lap was also clean it is
off by about 0.47 s on average (a descriptive figure from the whole dataset, not a model result).
As a leakage check, a deliberately leaky model trained including the target race should show a
suspiciously small error, and the honest walk-forward error should be clearly larger.

**Open decisions.**
- Whether the model may be told the current lap's flag state (a safety car can appear mid-lap)
  or must forecast without it.
- `DRI_TotalLaps` is now the first announced lap count (the schedule), so it no longer reveals that a
  race will be cut short (Section 5.12). It was the highest lap reached, which did.
- Earlier seasons give more races, repeated circuits and wet laps. 2024 and 2025 have both
  been added. The costs: about 170 MB of cache per race (the project was moved to a larger drive);
  weaker transfer from older seasons because of the 2026 regulation changes (untested); and
  season-specific constants. The fuel assumption is now year-aware (about 110 kg for 2024-25,
  70 kg for 2026). Team names still differ between seasons (Kick Sauber became Audi, Cadillac is
  new in 2026) and a mapping is planned but not built.
- Early-season races have little same-season history, so their models lean on older seasons and
  on the race's own laps.

## 5. Major issues encountered

This section is the honest account of what went wrong, because most of the actual
engineering effort in a project like this is in the problems that don't announce
themselves with an error message.

### 5.1 Data leakage — the central risk of the whole model

This is the most important issue in the project, and it shows up in three different
forms.

**Form one: leaking the future into a feature.** The plan was to use each
constructor's championship points as a stand-in for "how fast is this car this
season," since a different car is fastest every year. But if you use a team's
*final* season point total as a feature for every race in that season, an early
race's feature value includes points the team hadn't scored yet at the time that
race happened — information that couldn't possibly have been known. The fix: use
only the points a team had accumulated *before* each specific race, recomputed per
round, not the season-final number.

**Form two: training on the race you're about to predict.** If the model is
trained on a completed race and is then asked to predict that same race during
replay, it isn't predicting anything — it has already been shown the exact answer
during training. The predictions would come out looking flawless, but that would
be the model reciting results it memorized, not forecasting anything. This is the
issue flagged early on, and it shapes how the model must be evaluated going
forward: **training only ever uses races that happened before the race being
predicted**, enforced with a chronological split (train on rounds 1 through N−1,
only ever predict round N), never a race the model has already seen the result of.

**Form three: columns from the lap being predicted.** The dataset records each lap's
three sector times, speed-trap readings and end-of-lap position alongside the lap time
itself. The sector times add up to the lap time in every complete row, so a model given
the same lap's sectors does not predict the lap time, it re-adds it. The same applies,
less directly, to speed traps and end-of-lap position. Every input must therefore be
knowable before the lap starts: last lap's sectors are allowed, this lap's are not. This
was noticed after those columns were added, and the rule is recorded for the modelling
stage (each column is marked in the data dictionary).

The current plan for guarding against all three is set out in Section 4.5.

All three forms of this problem are the same underlying mistake wearing different
disguises: letting information from "the future," relative to the thing being
predicted, leak into training. It's also the easiest mistake to make by accident —
"just train on all available data" is the natural first instinct, and it's wrong
here.

### 5.2 No public energy/ERS data

Formula 1 does not publish ERS or battery deployment data in any public feed, for
any season — confirmed directly against FastF1's own maintainers, not assumed. An
early feature list included this; it was dropped, and aggregated throttle
application and DRS-open percentage were identified as the closest legitimate
substitutes, since they're the visible fingerprint of a driver pushing the car
hard, even without the underlying energy numbers.

### 5.3 A ready-made dataset turned out to be unreliable

Before building a custom fetch pipeline, an existing community-built dataset was
evaluated as a shortcut. It turned out to cover only a handful of drivers and had
empty fields for parts of the current season — a model trained on it would have
quietly learned a skewed picture of the field, with no error or warning to signal
that anything was wrong. Building the dataset directly from FastF1 instead avoids
this, and has a second benefit: it means the same code that builds the training
data can later be reused to compute features live, avoiding a subtler version of
the same problem — a model trained on one definition of a feature behaving
differently once fed a slightly different computation of "the same" feature at
prediction time.

### 5.4 Silent format traps in the source data

Two cases where a field's actual format didn't match what its name suggested:

- F1's `TrackStatus` field, which flags whether a safety car, yellow flag, or red
  flag affected a lap, is not a single code — it's several flag codes concatenated
  into one string when more than one occurred during a lap, in whatever order they
  happened (`"1254"`, or `"41"` with the digits in a different order on another
  lap). Treating it as a single number would silently misclassify laps that were
  genuinely affected by a safety car as ordinary green-flag laps.
- A driver who retired on lap 1 of a race shows up in the data with just one row,
  which looks identical to a data-fetching bug until it's cross-checked against the
  official results — in this case, it wasn't a bug, the driver really had retired
  that early, and nothing needed fixing.

### 5.5 A real crash, caused by incomplete error handling

Partway through fetching a full season, the pipeline crashed outright on the first
race that hadn't happened yet, losing an otherwise fully successful 15-race run in
the process, because the one line that actually reads a race's lap data sat just
outside the block of code responsible for catching errors. The fix had two parts:
catching that failure properly, and — more importantly — checking each race's date
before attempting to fetch it at all, so a future race is skipped outright instead
of relying on an error to catch it after the fact.

### 5.6 A known limitation: little wet running in the data

The model has little signal for how lap times behave in the rain. Across 2024-2026 there are
3,911 laps on intermediate tyres (5.5% of 71,674) and 37 on full wet tyres, concentrated in a
handful of races: the Canadian, British and Brazilian Grands Prix in 2024, the Australian, British
and Belgian in 2025, and the Bahrain and Canadian in 2026. That is some wet running, but little.
The weather data's rain flag is an unreliable guide: in 2026 it flags 151 laps, all in the Dutch
Grand Prix and all on dry tyres (about 0.7 s slower than dry laps, which looks like light
drizzle), while the Bahrain race, with 122 laps on intermediates, was never flagged. The flag
should be read together with the tyre compound, and that has not yet been checked against what
happened in each race. Earlier versions of this section said a season contains "a handful of wet
races", then "almost none"; each was corrected as more seasons were added. The honest summary is
that wet pace has a small amount of data behind it and any wet-weather result should be read with
that in mind.

### 5.7 Estimating what is not published

Several quantities that clearly matter for lap time are not available anywhere public.
**Fuel load** is the clearest case: a car is tens of kilograms heavier at the start of a race
than at the end, but fuel mass is a team-proprietary sensor channel. It is estimated as a
steady burn-down from a ~110 kg start (2024-25) or ~70 kg start (2026), using the race's lap count so that burn per lap
differs by circuit (about 1.6 kg per lap over Spa's 44 laps, 0.9 kg over Monaco's 78). The
2026 figure of 70 kg is the regulation's design target and not a confirmed cap, so the column is
named `DRI_EstimatedFuelKg` and should be read as a shape, not a weight. **Circuit length** is
estimated by integrating car speed over the quickest qualifying laps, which reads a few percent low against
official lengths. A third attempt, circuit corner counts, failed outright for 2026 because
the FastF1 circuit-information call returned nothing for Bahrain and lacked the lap's position data
for Monaco (position data does exist for nearly every race), and was dropped; the circuit's
character is instead summarised from qualifying telemetry (top speed, slowest corner, share of
the lap at full throttle, braking zones). With only 15 circuits, each seen once, a circuit's
name alone cannot teach a model which tracks resemble each other, so these numbers do that job. In each case
the approach is the same: label the estimate as an estimate, check it against something
independent (here, race distance), and do not present it as a measurement.

### 5.8 A refresh that looked successful and wasn't

Re-running the pipeline to add columns reported success, but the data file had not changed:
a spreadsheet application had the CSV open, so the final write was refused, and a chained
shell command hid the failed exit code. The file's timestamp also showed it had been
re-saved by the spreadsheet after the script wrote it, which can silently reformat numbers.
Two rules came out of it: the raw data folder holds script output only and is never opened
in a spreadsheet, and a refresh is only trusted after checking the real exit code and that
the new columns exist in the file.

### 5.9 A public API that locks during live sessions

While testing a possible source for gap-to-car-ahead data, every request to OpenF1, for every
season including 2024, returned an authentication error: the service restricts all access,
past sessions included, to keyed users while a live F1 session is running. The restriction is
temporary, but it has a direct consequence for the replay feature: the dashboard has no API
key (and one must not be placed in code that runs in the browser), so loading a replay during
a race weekend fails. This is a dependency risk that did not show up in earlier testing, which
happened to take place outside a live session. It has not been fixed; the options are a clearer
error message, or a small server-side proxy that holds a key. The same episode shaped the
dataset work: gap data was instead derived from FastF1 lap timestamps, which do not depend on
OpenF1.

A later test showed why the error is so unhelpful in a browser. The refusal is sent without the
header that lets a web page read a response from another site, so the browser reports only "failed to fetch" and
the page never sees the authentication error. The replay now says that a live session is the likely
cause. Everything else on the telemetry page, and the stored predictions, comes from static files and
keeps working (Section 3.6). Only the replay itself still depends on OpenF1.

### 5.10 Traffic data derived from lap timestamps, and the pairing artefact it exposed

The gap to the car ahead is calculated from the moments two cars cross the timing line. A first
version produced "gaps" of up to 19 minutes for a car running last: pairing cars by lap number
compares a lapped car with one that crossed that same lap number many minutes earlier. The fix
is to blank gaps longer than about one lap, since there is no car directly ahead on that lap.
After the fix, laps that begin within one second of another car are on average about 0.6 s
slower than that driver's median, and laps with more than 8 s of clear air about 0.25 s faster.
That is correlation, not proof: early laps are both bunched and carrying more fuel, so the
effect has not been separated from fuel and tyre wear.

### 5.11 A feature that was quietly wrong, and a rate limit

While preparing to add earlier seasons, a check of the constructor-points feature against the
official championship table showed it was undercounting: it summed only each race's result
points and left out sprint-race points. Seasons now have five or six sprint weekends, so the
error would have grown with every season added. The fix adds the Sprint results; the corrected
totals match the official standings for every 2026 team (1,695 points in total) and for 2025 after
a sprint weekend. The lesson is the same as before: a feature can look reasonable and be wrong,
and the only way to know is to compare it with an independent source.

Pulling the 2025 season also ran into the data library's own limit of 500 calls per hour. The
last round and a half failed to download, the script skipped them as designed and still reported
success, and a re-run after a short pause completed the season. The automatic checks passed on the
incomplete file because they cannot know how many rounds a season should have, so completeness
against the calendar remains a manual check.

The fetch scripts now exit with a distinct code (2) and list every problem whenever anything
could not be fetched, while still saving what they did get. The 2024 pull showed it working: the
limit was hit on the last round, the season was saved, and the script reported exactly one problem
(that round's circuit numbers). A later re-run, reusing the downloaded data, filled it.

### 5.12 Leaks found by review, and an all-clear that wasn't

A collaborator asked that the estimated columns use only information from before the lap. Checking each
claim found two real leaks and one false alarm. The circuit length was computed from the race's own fastest
laps, so it used laps that can come after the one being predicted; it now comes from qualifying. The total
number of laps was taken as the highest lap reached, which already knows if a race was cut short. In five of 64
races the announced total was revised during the race (for example Canada 2026, 70 to 68), so a model could
tell the race would end early. It is now the first announced lap count. After the fix, estimated length times laps
for those five races rose from 292-300 km to 301-306 km, the regulation race distance, which also explains why
Canada had looked short. The form columns were already correct: changing one driver's lap times from round 8
onwards left the form values of rounds 7 and 8 unchanged and moved only later rounds.

Two of the checks along the way were wrong, which is worth recording. The data library's own total-lap value matched
the laps reached in all 64 races, which looked like "no problem", but it takes the last value of the stream and so
follows the revision. And a first test of the form columns multiplied every lap time by the same factor, which cancels
out because form is relative to the field, so it could not have found a leak. A later step also failed silently on a
locked file while its error output was being filtered away, and it was noticed only because a result (no change in
track length) was impossible. The pattern holds across the project: a check is only as good as its ability to fail.

### 5.13 Wet qualifying distorts the circuit numbers

The circuit-character numbers (average speed, share of the lap at full throttle, braking zones) are taken from the quickest
qualifying laps, on the reasoning that qualifying happens before the race. That is true, but it assumes dry qualifying. In 3 of 64
races (Belgium 2024, Brazil 2024, Las Vegas 2025) qualifying was run on intermediates and wets, so the numbers describe wet laps:
average speed is 9 to 17% lower than the same circuit in other seasons, and the full-throttle share can be 25 points lower. A model
would see one circuit as two. The circuit length is unaffected. The problem surfaced indirectly, through a sanity check that
practice should be slower than pole and was not; the practice laps were fine, and the qualifying laps were the slow ones. The
affected numbers are now recomputed from the quickest dry-tyre laps of the same weekend's practice sessions (also before
the race, so no leakage); afterwards the average speed of those three races is within about 1% of the same circuit in other
seasons, where it had been 9 to 17% lower. A new automatic check warns when a circuit's average speed differs by more than
8% between seasons (the natural spread is about 2%, at most 4.6%); run on the data before the fix, it flags exactly the
three affected circuits.

### 5.14 Sample data that was not true, and result fields that mean less than they say

The dashboard was first built around sample data for "Monaco 2024", which showed Verstappen winning. Leclerc won that race.
Nothing flagged it, because sample data is never checked against anything. It was replaced with real results for every race,
generated from FastF1 and checked against the official results of several races.

Building those results exposed three fields that do not mean what they appear to mean. For a lapped car, FastF1's race time
is not the gap to the winner: Monaco 2024 showed Alonso 3.9 seconds behind, when he was two laps down. A disqualified car can
keep a numeric classified position, as Russell did at Spa 2024 (20th, disqualified), so the status has to be checked as well.
A car that retires after 90% of the distance is classified and keeps its position, but is printed as a retirement (DNF), for
example Verstappen at Silverstone 2026. Each case is now handled explicitly.

### 5.15 A race that was not where its name said

Round 16 of 2026 is named the Bahrain Grand Prix, and it was treated as a Bahrain race until its circuit numbers were compared
with Sakhir's. Both FastF1 and OpenF1 give the venue as Kuala Lumpur, and the circuit is measurably different: an estimated
5,466 m against 5,358 to 5,360 m at Sakhir in 2024-25, average speed 207.5 against 215 to 216 km/h, and 56 laps instead of 57.
The cross-season circuit check (Section 5.13) did not flag it, and that was correct: it compares races by venue, and this is a
different venue. The consequence is for the model. No earlier season contains this circuit, so it was predicting a track it had
never seen, which is part of why round 16 is so much harder than Silverstone. The lesson is the same as in Section 5.14: a label
can be accurate (it was the Bahrain Grand Prix) and still mislead.

### 5.16 Two traps in building the race-level data

**Qualifying positions that contradict the times.** In 7 of 64 races, FastF1's qualifying positions are inconsistent while its
lap times are fine. Monaco 2024 has two drivers in 14th and two in 15th, and ranks Alonso, knocked out in Q1, above Magnussen, who
reached Q2. In those races the order is rebuilt the way F1 classifies qualifying: the deepest session reached first, then the
given order, then lap time. One limitation remains: a qualifying disqualification does not show in the times, so it cannot be
rebuilt (Gasly at Baku 2024 appears 15th). One race, Miami 2025, had no qualifying session in the local cache. It uses the
qualifying position already stored in the lap dataset, which is real but has no Q1/Q2/Q3 times, and no values are invented. The
lap dataset's own qualifying position comes from the same source, so it should be checked for these races before it is used as a
model input.

**A column that turned to decimals.** The practice long-run pace came out completely empty. The track status is a string of
digits ("1" for green), but when three seasons of practice laps were combined, one season's blank cell made the whole column
numeric, so "1" became "1.0" and no lap counted as green. Reading the column as text fixed it. The same trap applies to any
multi-season combination of that column.

### 5.17 Results that only a cross-check could catch

Moving from one race to whole seasons of two sports multiplied the number of places where data can be quietly wrong. Three cases are
worth recording, because each one produced plausible output.

**A restarted race.** The 2026 Catalan MotoGP race was red-flagged and restarted. The results service lists two race sessions: the
stopped first part, which awards no points, and the restart, which is the official result. The first version of the fetch took the
first one and named the wrong winner (Acosta, where Di Giannantonio won). Nothing looked wrong on the page. It was caught only because
every rider's race and sprint points, summed across the season, were compared with the official standings: 2025 matched exactly, 2026
did not. The latest session of each kind is now used, and both seasons match.

**A backup source with other names.** For an F1 race whose detailed timing is not yet published, FastF1 falls back to a secondary
results source that names teams differently ("Red Bull" for "Red Bull Racing", "RB F1 Team" for "Racing Bulls") and has no team
colours. The first standings built with it showed 15 teams instead of 11. Such races are now detected by their missing colours, and
their team names are mapped to the official ones through the drivers' car numbers.

**Names that do not line up.** The parts of the MotoGP service disagree on team names ("Honda HRC" and "Honda HRC Castrol"), so teams
are matched through their riders instead. Matching riders by surname alone linked Yamaha's test team to a different team, because two
riders are called Fernandez; surname and race number together do not collide.

A process lesson came with this work as well. When one script was first handed over, its output was described as tested before it had
been run. It was then run and checked, and the error was stated plainly. The rule since is the one this paper keeps returning to: a
result is reported only after it has been produced and checked.

## 6. A first model: results, drawbacks and the plan to improve it

### 6.1 The model

The first model was built by a collaborator (the notebook `final.ipynb`). It uses gradient-boosted decision trees
(scikit-learn's `HistGradientBoostingRegressor`), but it does not predict a lap time from scratch. It starts from a
**baseline**, the average of the driver's last three normal laps in the same race, and predicts only a **correction** to it,
limited to plus or minus 5 seconds. That is the idea proposed in Section 4.5: the level of pace comes from the race being
predicted, and history is used to learn how pace changes from lap to lap (tyre wear, fuel burning off, traffic).

It was trained once, on the normal laps (green flag, no pit stop) of the 2024 and 2025 seasons. It has 15 inputs: the
baseline and the previous lap's difference from it, laps remaining, tyre age, a fresh-tyre flag, stint number, tyre compound,
estimated fuel, the gap to the car ahead as the lap starts, driver and team form, track and air temperature, rainfall, and the
previous lap's position. Each input was checked against the before-the-lap rule (Section 4.5, rule 2) and all of them pass:
anything measured during a lap is used only from the previous lap, and laps remaining comes from the announced lap count. In
total the notebook reads 23 of the dataset's 57 columns and ignores the other 34.

### 6.2 How it was tested

The model was scored on three 2026 races it had never seen: Japan (round 3), Britain at Silverstone (round 9) and Bahrain
(round 16). Round 16 carries the Bahrain Grand Prix name but was held in Kuala Lumpur, on a circuit no earlier season contains
(Section 5.15); this paper calls it Bahrain after the event name. The notebook was not edited. A small runner executed its code unchanged and only swapped the race being replayed.
Every lap was predicted using only the laps before it, as it would be live.

Laps were scored in two groups. The first is green-flag racing laps, which are what the model was trained for. The second is
neutralised and pit laps, where a safety car, a virtual safety car (VSC) or a pit stop dominates the lap time. The yardstick is
the model's own starting point, the three-lap average. A model that cannot beat the number it starts from adds nothing.

### 6.3 Results

Mean absolute error (MAE) is the average size of a miss in seconds. RMSE punishes large misses more heavily. R² is the share of
the variation in lap times that the predictions explain (1 is perfect).

| Green-flag laps | Model MAE | Baseline MAE | Improvement |
|---|---|---|---|
| Japan 2026 | 0.377 s | 0.394 s | 4% |
| Silverstone 2026 | 0.415 s | 0.471 s | 12% |
| Bahrain 2026 | 1.075 s | 1.735 s | 38% |
| All three, 2,343 laps | 0.582 s (RMSE 1.451 s, R² 0.903) | 0.789 s (RMSE 2.079 s, R² 0.800) | 26% |

At Silverstone the prediction was within half a second on 76% of green-flag laps and within one second on 91%. Lap times there
are about 95 seconds, so the average miss is about 0.4% of a lap. These predictions are stored and shown lap by lap in the
replay (Section 3.6).

On its own, R² 0.903 looks impressive, but it says little. The baseline already reaches 0.81 to 0.83 in normal races, because
much of the variation in lap times is simply that some drivers are faster than others. The comparison with the baseline is the
informative number.

### 6.4 Drawbacks

These are the model's weaknesses, each measured. They are written down so that the next model can be judged against them.

1. **The gain in a normal race is small.** In the two dry, uneventful races the model beats a three-lap average by only 4% and
   12%, and it is closer than the average on just 52 to 56% of laps. The pooled 26% comes mostly from Bahrain, whose early laps
   were chaotic (a damp track and neutralisations).
2. **It cannot tell whether the next lap will be faster or slower.** Put as a yes/no question ("will this lap be slower than the
   last one?"), it is right 59% of the time, with an F1 score of 0.638. A rule that always answers "slower" scores 0.674, so the
   model has no skill at the direction of change. That direction is exactly what tyre wear and fuel burn should explain. The
   model's value is in estimating the level of pace, not in how pace evolves.
3. **It predicts laps it was never trained on.** On safety-car, VSC and pit laps its errors are 8 to 34 seconds. Counting those
   laps, R² falls to about zero (0.013), no better than the baseline. The model has no way to say "this lap is not normal".
4. **It is not yet walk-forward.** It is trained once on 2024 and 2025, so the earlier 2026 races are never used, even though 2026
   introduced new cars and a lower fuel load. This is rule 1 of Section 4.5, which is not met yet.
5. **It does not get better as a race goes on.** At Silverstone the error rises from 0.345 s (laps 2 to 18) to 0.427 s (laps 19
   to 37) to 0.547 s (lap 38 on). In the last third the gain over the baseline is almost gone (0.547 against 0.557 s). It learns
   nothing during the race beyond updating its three-lap average.
6. **It ignores the columns built for its hardest problem.** Qualifying pace, the circuit-character numbers and practice laps
   are among the 34 unused columns. They were added to tell the model how fast a car is this weekend (Section 4.5) before the
   race has produced any laps.
7. **A few misses are large.** RMSE is about twice the MAE. At Silverstone 2.4% of green-flag laps miss by more than 2 seconds,
   the worst by 8.5 s, and 5 of the 6 largest misses are one driver's (Albon). The cause has not been investigated.
8. **There is no prediction until a driver has run a normal lap.** At Silverstone 45 of 1,091 driver-laps have no prediction,
   and at Bahrain 52 of 1,123 (4.6%), lap 1 included.
9. **Wet laps are weak.** On intermediate and wet tyres at Bahrain it was slightly worse than the baseline (1.84 against
   1.72 s, only 38 laps), consistent with how little wet running the data holds (Section 5.6).
10. **The evidence is thin, and the model is not yet reproducible from the repository.** Only 3 of the 16 completed 2026 races have
    been scored, so these figures are indicative. The notebook also sat in a folder that version control ignores, so the
    repository could not rebuild it.

### 6.5 How the model will be improved

The plan is to improve the model where the drawbacks above say it is weak, and to be able to show each improvement. These are
the commitments:

1. **One test for every model.** Every model is scored by the same runner on the same laps and reports the same figures: error
   per race, the share of laps within 0.5 s and 1 s, the yes/no direction score, and green-flag and neutralised laps separately.
   Two benchmarks are always reported alongside: repeating the previous lap, and the three-lap average. A new model counts as
   better only if it beats the baseline on green-flag laps in most of the races scored, not just in a pooled number that one
   unusual race can dominate.
2. **Score every completed race.** All 16 completed 2026 races will be scored, not 3, and the per-race table will be published,
   including the races where the model loses.
3. **Train walk-forward.** Build one model per race, trained only on races before it, so that earlier 2026 rounds inform later
   ones. The training script checks automatically that no training race comes after the target race (Section 4.5, rule 1).
4. **Treat neutralised laps explicitly.** Safety-car, VSC and pit laps are either withheld or given their own model; the main
   model never silently predicts them. Until then the replay labels these laps instead of colouring their error as a miss.
5. **Test the unused columns one group at a time.** Qualifying gap, circuit character and practice pace are added one group at
   a time and kept only if they lower the walk-forward error. Feature-importance measures are reported for what stays.
6. **Test a baseline that restarts after a pit stop.** The three-lap average can mix laps on worn tyres with the first laps on
   new ones. Whether that hurts the start of each stint is measured first, and the baseline is changed only if it does.
7. **Show uncertainty.** Predict a likely range, not only a single number, so the replay can show how sure the model is. The
   largest misses (such as Albon's at Silverstone) are investigated individually.
8. **Wet running.** Gather more wet laps from additional seasons, or mark wet predictions as low-confidence.
9. **Make it reproducible.** Move the notebook into the tracked repository, turn it into a script, record the library
   versions, and produce the stored predictions with the same export step the replay already uses.
10. **The collaborator's next version is scored first.** It goes through the same test before anything else is tried, and the
    comparison is reported whichever model wins.

### 6.6 The second version

The collaborator's second version keeps the inputs and the design. It changes the training data, adding the 2026 races that came
before the one being predicted: the first step towards walk-forward training (commitment 3). Its training filter had a bug. It
applied the round limit to every season, so it also dropped the later rounds of 2024 and 2025. For Silverstone it trained on
24 races instead of 56. Both the version as written and a corrected one were scored against the first model on the same laps.

| Green-flag laps, mean error | Silverstone | Bahrain |
|---|---|---|
| Three-lap baseline | 0.471 s | 1.738 s |
| First model | 0.415 s | 1.062 s |
| Second, as written | 0.415 s | 1.013 s |
| Second, filter corrected | 0.402 s | 1.063 s |

Resampling the drivers shows the corrected version's gain at Silverstone is real but small (0.014 s, about 3%). At Bahrain it
improves the steady part of the race (lap 19 on, 0.029 s) but not the chaotic early laps. The version as written does better at
Bahrain and no better at Silverstone, where its cut-down training set cancels the benefit. Adding the current season's races
therefore helps on normal racing laps, as the walk-forward argument predicted, but by hundredths of a second.

**Round 16, trained up to race 15.** The collaborator's notebook, run exactly as written, trains on everything up to race 15
and predicts race 16, the last completed race. Because of the filter bug, "up to race 15" in practice means rounds 1 to 15 of
each of the three seasons, 45 races, rather than every race before it, which would be 63. Its results on the 631 green-flag laps
that every model predicted:

| Round 16, green-flag laps | Mean error | Gain over baseline | Within 0.5 s | Within 1 s |
|---|---|---|---|---|
| Three-lap baseline | 1.738 s | none | 50% | 68% |
| First model (2024-25) | 1.062 s | 39% | 59% | 78% |
| Second model (up to race 15, as written) | 1.013 s | 42% | 62% | 80% |

The improvement over the first model is 0.049 s per lap, and resampling the drivers puts it between 0.006 and 0.097 s, so it is
real. From lap 19 on it is 0.029 s (0.004 to 0.063 s). On the 38 laps run on intermediate and wet tyres the error fell from 1.84 to
1.50 s, below the baseline's 1.72 s for the first time, but that sample is too small to rely on. These predictions are now stored
for the replay (Section 3.6).

The drawbacks in Section 6.4 are largely unchanged. Safety-car, VSC and pit laps still miss by 17 to 28 seconds at this race, the
largest miss (23.7 s) is the same, and the same 52 driver-laps have no prediction. On the direction question the F1 score is 0.653,
still below the 0.716 of a rule that always answers "slower". Point 4 is now partly addressed: the second version does learn from
earlier 2026 races, but with the filter bug its training set shrinks for early-season races (for Japan, round 3, it would be six
races), so the corrected filter should be used.

### 6.7 The third version, and a pit-stop model

The collaborator's third notebook keeps the lap-time design and adds three things. First, it fixes the training filter (Section 6.6)
so that each prediction uses every race before the target. Second, three traffic inputs: whether the gap to the car ahead is shrinking,
whether the car is in dirty air, and how fast the car ahead is. Third, a new **pit-stop model**: for every lap, the chance that each
driver pits at the end of it. It uses tyre age and compound, the loss of pace, how many cars pitted the lap before, and whether the
previous lap was under a safety car. Its probabilities are calibrated, so that a 10% chance means roughly 10%. The notebook also
includes leak tests that deliberately corrupt every result from a given lap onwards and confirm that no prediction changes, and an
interactive dashboard that steps through a race lap by lap.

On round 16 of 2026, as saved in the notebook, the pit-stop model ranks a lap where the driver pits above one where he does not 78% of
the time (AUC 0.783). Its average precision is 0.25 against a chance level of 0.064, about four times better than guessing. Half of
the real stoppers are among its top picks for that lap. The third lap-time version's errors (1.08 s mean, 0.35 s median) were measured
on the notebook's own set of 644 laps, not the 631-lap set used for the earlier comparison, so they cannot yet be ranked against
Sections 6.3 and 6.6. Scoring all versions on the same laps is the next step, as commitment 1 in Section 6.5 requires.

## 7. A race-result model: predicting the podium

### 7.1 The question and the data

The second model asks a different question from the first: **before lights out, which three drivers will finish on the
podium?** That needs a different shape of data. Instead of one row per lap, the race-level dataset has one row per driver per
race: 1,310 rows covering all 64 races, built from local data only (`race_results_all_raw.csv`, `ml/src/build_race_dataset.py`).

Every input is something known before the start:
- **The weekend so far:** grid position after penalties, qualifying position and gap to the quickest Q1 lap, practice pace
  (best lap, and the median of the best long run), and the sprint result on sprint weekends.
- **History, from earlier races only:** points to date, recent finishes, podiums, wins and retirements, team podiums and
  reliability, the driver's best previous result at the venue, and recent pace form.

History columns are built by walking the races in date order, and a race joins the history only after all of its rows are
written, so a later race cannot leak into an earlier one. The checks pass: each of the 64 races has exactly one winner and
three podium finishers, the history columns are empty for the first race, season points restart at zero, and the points
column reproduces the official 2025 final standings (Norris 423, Verstappen 421, Piastri 410). Building it uncovered two data
traps (Section 5.16).

### 7.2 What the data says before any model

The exploration used only races before the first test race (Silverstone 2026), so nothing about the test races shaped the
choices. Three findings decided the design:

- **Many inputs are near-duplicates.** Grid and qualifying position correlate at 0.98, driver and constructor points at 0.95,
  driver and team form at 0.91, and driver and team podiums at 0.83. A linear model given both members of such a pair splits
  the weight between them unpredictably, so one input was kept from each cluster.
- **The grid carries most of the signal.** Grid and qualifying position have the strongest link to a podium (rank correlation
  -0.53), followed by podiums in the last five races (+0.52) and recent form (-0.48). Practice long-run pace has almost none
  (-0.10), most likely because teams' fuel loads are unknown.
- **The grid is already a strong predictor.** Pole finished on the podium 80% of the time, P2 75% and P3 52%. Taking the top
  three on the grid as the predicted podium names 69% of podium finishers.

### 7.3 Models and how they were tested

**Logistic regression** was the first model. It multiplies each input by a weight, adds the results, and turns the total into a
probability, so its weights can be read directly. It used six inputs, one per cluster: grid position, Q1 gap, best practice gap,
podiums in the last five races, driver form, and team retirement rate. Missing values were filled with the training median and
the inputs standardised, so the weights can be compared with each other.

Two tree-based models were then added. Unlike logistic regression, they are not confused by near-duplicate inputs, and they
can learn that pole is worth much more than the step from P2 to P3. A **Random Forest** (500 trees, each trained on a random
sample of rows and inputs, voting together) and **XGBoost** (300 small trees built one after another, each correcting the last)
were each run on the six inputs and on all twenty. None was tuned.

**The test.** Every race from 2024 to 2026 was predicted by models trained only on the races before it, skipping the first 8
because there is too little history to train on. That gives 56 test races and 168 podium places. Plain accuracy was not used:
85% of drivers miss the podium, so a model that always says "no" is 85% accurate and useless. The scores are podium places
named (from each method's top three), exact podiums, winners named, and log-loss, which judges the probabilities themselves
(lower is better). The baseline is the top three on the grid, with each grid slot's historical podium rate as its probability.

### 7.4 Results

| Model | Podium places named (of 168) | Exact podiums | Winners named (of 56) | Log-loss |
|---|---|---|---|---|
| Grid baseline | 114 (67.9%) | 14 | 32 (57%) | 0.225 |
| Random Forest, 20 inputs | 114 (67.9%) | 14 | 33 (59%) | **0.206** |
| Random Forest, 6 inputs | 113 (67.3%) | 12 | 29 (52%) | **0.206** |
| XGBoost, 20 inputs | 112 (66.7%) | 13 | 27 (48%) | 0.250 |
| Logistic regression, 6 inputs | 111 (66.1%) | 14 | 32 (57%) | 0.223 |
| XGBoost, 6 inputs | 107 (63.7%) | 9 | 29 (52%) | 0.248 |

**No model beats the grid at naming the podium.** Resampling the races 5,000 times, the 95% range for every model's difference
from the grid includes zero; the Random Forest with 20 inputs, for example, is level with the grid with a range of seven podium
places either way. In 36 to 44 of the 56 races, each model names exactly as many podium finishers as the grid does.

**One real difference is in the probabilities.** Both Random Forests pick the same drivers as the grid but attach better
probabilities to them (log-loss 0.206 against 0.225), so their "70%" is closer to a true 70%. The XGBoost models are the
weakest: untuned on this little data they are over-confident, and their probabilities are the worst of all.

On the two races studied in detail, every model behaves like the grid: two of three podium finishers at Silverstone, where
the pole-sitter (Antonelli, 85% in the logistic model) finished 15th, and all three at round 16.

### 7.5 What the models lean on

Every model's most important input is grid position. In the logistic regression it has by far the largest standardised weight
(about -2.2: one typical step back on the grid cuts the odds of a podium to roughly an eighth). The other weights are small
adjustments around it: Q1 gap -0.5, form -0.3, recent podiums +0.3, practice gap -0.3, team retirement rate -0.1. They barely
change between models trained on 56 and on 63 races, so they are stable rather than noise.

Given all twenty inputs, the Random Forest splits the credit for the starting order between grid position (0.23 of its
decisions) and qualifying position (0.18). That is the duplicate effect seen in Section 7.2: the two carry the same information
and share the credit. It does not hurt a tree model's predictions, but it means that the importance of correlated inputs has
to be read together, never one input at a time.

### 7.6 Reading the result

The model type is not the bottleneck; the inputs are. Almost everything that is knowable before the start is already in the
grid order, and the other pre-race inputs only adjust it, by too little to change who is picked. That is a finding, not a
failure: the comparison with the grid is what showed it, as the comparison with the three-lap average did for the lap-time
model (Section 6). To beat the grid, a model needs information the grid does not contain, such as race pace on a heavy fuel
load, the likely tyre strategy, or reliability over a longer history. Alternatively, the problem can be reframed so that
drivers are scored against each other within a race, instead of as twenty separate yes-or-no questions.

### 7.7 In the replay

The 20-input Random Forest was chosen for display, as the model with the best probabilities. Like the lap-time predictions, it
is run once per race and its output stored (`public/podium/<year>_R<round>.json`, by `ml/src/export_podium_predictions.py`),
trained only on the races before that race. The stored numbers match the notebook exactly: Silverstone 2026 Antonelli 65%,
Leclerc 56%, Hamilton 54% (actual podium: Leclerc, Russell, Hamilton); round 16 Verstappen 84%, Antonelli 65%, Hamilton 61%
(actual: the same three). The replay shows them as "Predicted winners" in a corner of the track map, only once a replay of that
race is loaded. The percentages are each driver's chance of a podium, not of winning, which the box states.

The notebook that holds the exploration, the models and the charts is `ml/notebooks/race_podium_model.ipynb`. It is generated
and run by `ml/src/make_podium_notebook.py`, so it can be rebuilt exactly.

## 8. Reconstructing MotoGP replays from timing alone

### 8.1 The problem

The F1 replay (Section 3) draws each car where F1's own position feed says it was, several times a second. MotoGP
publishes nothing like that. What it does publish, as PDF documents for every session, is timing: the moment each rider
crossed each of four timing lines on every lap (the finish line and three intermediate points, i1 to i3). That is four
known points per lap; the rest of the lap is unknown. A replay has to fill the gaps.

The obvious way, dividing each sector's length by its time and moving the rider at that constant speed, would show riders
taking a hairpin at the same pace as the straight before it. Instead, the gap is filled with a speed curve from a simple
physics model of the circuit, and that curve is then stretched so that every real crossing time is hit exactly. The first
race done this way is the 2026 Indonesian Grand Prix (round 17, Mandalika, 27 laps, 21 starters), and Sections 8.2-8.8
use it as the worked example. Sections 8.9-8.11 extend the method to all 39 races of 2025 and 2026. The script is
`ml/src/motogp/simulate_replay.py`.

### 8.2 The timing data

The "Analysis" sheet lists, for every rider and lap, the lap time, the four sector times T1 to T4 and the lap's top
speed. Its pages are laid out in two columns side by side, which plain text extraction mixes together, so each half of a
page is read separately. Markers in the table are handled: `*` (a time cancelled for track limits; the time itself is
still what happened), `P` (a lap ending in the pit lane) and `unfinished` (the lap a rider did not complete). Two
documents disagree on the lap length: the starting grid sheet says 4,423 m, the Analysis sheet 4,301 m. The race distance
settles it (116.127 km over 27 laps = 4,301 m).

Check: the winner's 108 sector times add up to 40:46.582, the official race time, to the millisecond.

### 8.3 The track and the timing lines

The circuit's centre line comes from OpenStreetMap, where Mandalika is mapped as one-way (so the order of its points is
the direction of travel) and measures 4,302 m against the official 4,301 m. Its points are 10 to 545 m apart, so the line
is resampled every metre and smoothed (a Gaussian average over about 10 m) so that corners become arcs.

The sector lengths are not published anywhere. They were recovered from the Analysis sheet itself: its small track map is
drawn as vector shapes, not as a picture, so the outline and the leader lines from each label to the track can be read
as coordinates. The outline was laid over the OpenStreetMap line with a similarity transform (rotation, scale and
shift, fitted by least squares over every starting point and both directions; average misfit 5 m), and the point where
each leader line touches the track was projected onto it. This gives sectors of 1,171, 1,170, 797 and 1,162 m.

One trap: the finish-line label reads "fls" when the PDF's text is extracted, but it is two labels drawn side by side,
"fl" (finish line, white on red) and "s" (speed trap, dark on grey). Read as one word, it put the finish line on the speed
trap's leader line, 350 m too far down the straight. The labels were separated character by character, which also gave
the speed trap's position (348 m after the finish line).

### 8.4 Speeds around the lap: a quasi-steady-state lap simulation

The speed curve comes from a quasi-steady-state (QSS) lap simulation, the simplest of the lap-time methods used in
motorsport engineering (Siegler, Deakin and Crolla, 2000). "Steady state" means that every point of the lap is treated
as if the bike had been in that exact condition for a while (a constant lean in a corner, or a constant pull on a
straight), so the bike's state at a point depends only on the track there and the speed it arrives with. "Quasi"
means the speed is still allowed to change from one point to the next, within the limits below. What it leaves out is the
time it takes to change state: leaning in and out, weight moving forward under braking, tyres heating up, and each
rider's own style.

**Step 1: a speed limit for every metre, from the track's shape.** The curvature κ at each metre is the rate at which the
track's heading θ turns, and the corner radius is its inverse:

```
κ(s) = dθ/ds          R(s) = 1 / |κ(s)|
```

A bike going round a curve of radius R at speed v needs a sideways acceleration of v²/R, and its tyres can provide at
most a_lat (the grip). So the fastest it can take that metre is:

```
v_corner(s) = √( a_lat / |κ(s)| ) = √( a_lat × R(s) )
```

With 1.5 g of grip, a 30 m hairpin allows about 76 km/h and a 200 m sweeper about 196 km/h; on a straight R is very large
and the limit is effectively infinite.

**Step 2: how much speed can change in one metre.** For a constant acceleration a over a distance Δs:

```
v(s + Δs)² = v(s)² + 2 a Δs
```

Speed is gained per second, but the simulation steps per metre, and a faster bike spends less time on each metre, so it
gains less speed per metre. That is why the formula works on speed squared. The acceleration available at speed v is
the smaller of two limits, minus air drag; braking is limited by the rear wheel lifting, and drag helps it:

```
a_accel(v) = min( a_wheelie , P/(m v) ) − c_d v²          (P/(m v): power = force × speed, so less push when fast)
a_brake(v) = a_stoppie + c_d v²
c_d        = ½ ρ C_d A / m                                 (air density ρ, drag area C_d A, mass m)
```

| Quantity | Value | Source |
|---|---|---|
| Grip a_lat | 1.52 g | calibrated to this race (Section 8.5) |
| Wheelie limit a_wheelie | 1.0 g | typical MotoGP launch (0-100 km/h in about 2.6-3 s) |
| Braking limit a_stoppie | 1.35 g | typical MotoGP braking |
| Power per kilogram P/m | 1,000 W/kg (upper bound reached) | calibrated, capped at a realistic value |
| Drag c_d | 0.00078 per metre | ½ × 1.2 kg/m³ × 0.3 m² ÷ 230 kg (bike and rider) |

**Step 3: two passes, keeping the lowest speed.** The corner limits alone would let the bike arrive at a hairpin at
300 km/h and drop to 76 km/h instantly. Two passes fix that:

- *Forward pass* ("how fast could I be here, given where I came from?"): starting from the slowest corner, walk
  forward one metre at a time, setting `v[i+1] = min( v[i+1], √(v[i]² + 2 a_accel(v[i]) Δs) )`. This builds the
  acceleration out of each corner.
- *Backward pass* ("how fast can I be here and still make the next corner?"): walk backwards, setting
  `v[i−1] = min( v[i−1], √(v[i]² + 2 a_brake(v[i]) Δs) )`. This builds the braking zone before each corner.

Each pass only ever lowers a speed, so the result respects the corner limit, the acceleration limit and the braking limit
at every metre at once. The braking point is never specified: it appears where the backward pass first becomes lower than
the forward pass. Because a circuit is a loop with no natural start, both passes start from the slowest corner, the one
point whose speed nothing can raise. A worked example on a 500 m piece of track (50 m steps, constant 8 m/s² acceleration
and 12 m/s² braking, a 72 km/h corner at 0 m and 400 m), in km/h:

| Metre | 0 | 50 | 100 | 150 | 200 | 250 | 300 | 350 | 400 | 450 | 500 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Forward pass | 72 | 125 | 161 | 190 | 216 | 239 | 260 | 279 | 72 | 125 | 161 |
| Backward pass | 360 | 338 | 314 | 288 | 260 | 228 | 190 | 144 | 72 | – | – |
| **Lowest** | 72 | 125 | 161 | 190 | **216** | **228** | 190 | 144 | 72 | 125 | 161 |

The bike accelerates to about 228 km/h, brakes from around 225 m, and reaches the hairpin at the corner's limit.

The lap time of the profile is the sum of the time spent on each metre, `τ = Σ Δs / v(s)`.

### 8.5 Calibration, and the shape of the track

Two of the numbers are tuned on the race itself, each by bisection. Power is set so that the speed at the speed trap
matches the median measured top speed (311 km/h). Grip is set so that the profile's lap equals the median racing lap
(91.0 s, laps 2 onwards, slowest tenth left out). The two are alternated until both settle.

The first calibration needed 2.1 g of grip, which is too much for a motorcycle. The cause was the map: OpenStreetMap
draws a bend as a few straight pieces, and lightly smoothed, those kinks become tighter than the real bend, so the model
had to corner harder to make the lap time. The amount of smoothing used for the curvature was swept against an
independent check, the real median split of the lap into its four sectors:

| Curvature smoothing | Grip needed | Mismatch with the real sector times (RMS) |
|---|---|---|
| 10 m | 2.11 g | 2.44 s |
| 20 m | 1.80 g | 2.01 s |
| 30 m | 1.61 g | 1.63 s |
| 40 m | 1.46 g | 1.36 s |

Curvature is now taken from a line smoothed over 30 m, while positions on screen use the 10 m line. 40 m matched the
splits slightly better again, but at that width the smoothing spans a whole short corner, so the gain could come from
erasing real corners as much as from fixing drawn ones; 30 m is a judgement, not a measured optimum. With this setting
the grip is 1.52 g. Two earlier attempts failed in instructive ways: a smoothing spline through the mapped points
wiggled on the long straights and invented corners there, and drag was first tied to power, so that giving the bike
more power also gave it more drag and its top speed fell.

### 8.6 The time warp: matching every real crossing

The profile gives a shape; the timing gives the truth at four points per lap. For each rider and each stretch between two
consecutive crossings, at real times t_a and t_b and race distances s_a and s_b, the profile's time τ(s) is stretched
linearly so that the rider crosses both lines at the real moments. The rider's distance at any time t in between is:

```
τ_target = τ(s_a) + (t − t_a) / (t_b − t_a) × ( τ(s_b) − τ(s_a) )
s(t)     = τ⁻¹( τ_target )
```

This is the same as multiplying the profile's speed in that stretch by one factor, k = (τ(s_b) − τ(s_a)) / (t_b − t_a).
If a rider's sector took 5% longer than the profile, the whole sector is played 5% slower: the rider still brakes and
accelerates in the same places. Lap 1 uses a separate standing-start profile from zero speed at each rider's grid slot (rows of three,
9 m apart, from the starting grid sheet). A rider who retires continues for a few seconds after their last crossing and then
leaves the track, since the timing does not say where the rider stopped; finishers roll on through a slow lap. The output is each
rider's race distance four times a second (688 KB for the race), which the browser turns into map positions.

### 8.7 Checks

- Every rider is within 1.8 m of the right place at each of the 1,918 real timing-line crossings in the race, and no
  rider's trace ever moves backwards.
- The running order at the end of every lap matches MotoGP's official lap chart on all 24 laps that could be read from it
  (three rows of the chart are laid out differently and did not parse).
- Starts look right: 0 to 100 km/h in about three seconds from each grid slot.

### 8.8 Limits

- **Sector 2 is faster in reality than the shape suggests** (18.8 s against 22.0 s from the profile, scaled to the same
  lap). Its bends are probably faster sweepers than the mapped points imply. The time warp makes the sector time right,
  but the distribution of speed inside that sector is the least reliable part of the replay. The other three sectors
  are within 0.7 to 1.4 s.
- **The speed trap reads 303 km/h against 311 measured.** With these limits the simulated bike is held back by wheelies
  and drag, not by its engine (power reached its cap), so the straight is reached too slowly.
- **Not in the data, so not in the replay:** who passed whom between two timing lines, where a crashed rider stopped, and
  each rider's own way of riding a corner (every rider follows the same shape, scaled).
- **One race in this part.** Sections 8.9-8.11 extend the method to the other 38 races; the limits above apply to all
  of them to some degree.

The replay is shown on the MotoGP race timing page as a "reconstructed replay (beta)", with a note saying how it was
built and what is approximate.

### 8.9 Every race of 2025 and 2026

The same method was then run on every MotoGP race held in 2025 and 2026: 39 races at 23 circuits, 832 rider starts and
71,802 timing-line crossings. Indonesia was the easy case. Its track is mapped in OpenStreetMap as one clean loop, and its
documents happened to avoid every irregularity listed in Section 8.10. Doing all of them needed four scripts:

- `fetch_race_documents.py` downloads each race's Analysis, Grid, Lap Chart and Classification sheets (34 MB). For a
  restarted race it takes the documents of the restart, which is the official result (Section 5.17).
- `fetch_tracks.py` saves every OpenStreetMap raceway within 3 km of each circuit. The results service gives no
  coordinates, so an approximate centre per circuit is listed in the script.
- `track_loop.py` picks the racing loop out of that network (below), once per circuit, and caches it.
- `simulate_replay.py --all 2025 2026` builds every replay, about five minutes once the loops are cached.

**Finding the racing loop.** Most circuits are not mapped as one loop. The racing line is split into many pieces, and
pit lanes, kart tracks, shortcuts and other layouts share its points. Silverstone has 95 mapped pieces and Le Mans 82,
including the 24-hour circuit that shares part of the motorcycle track. The timing sheet's own track map shows which
layout MotoGP used, so it serves as the guide:

1. The PDF outline is laid over all mapped raceway points by iterative closest points: repeatedly match each outline
   point to its nearest mapped point and refit the rotation, scale and shift. The search starts from every 5 degrees of
   rotation and every 100 m across the area, and the fit with the smallest median distance wins. The scale is held to
   0.95-1.25 of the official lap length, because the PDF's coarse polygon cuts corners.
2. The fitted outline is walked every 25 m. Each step is routed through the network along the cheapest path, where an
   edge costs its length multiplied by `1 + (d/15 m)²`, with d its distance from the outline. The route therefore keeps
   to the layout the map shows even where a shorter variant exists. Mapped pieces are split every 8 m first, so that
   points snap precisely; gaps under 5 m between pieces are bridged, and dead ends are joined to a piece within 15 m.
   Kart tracks are excluded, and the route stays on the connected piece of network that most of the outline lands on.
3. The result is checked against the official lap length.

All 23 loops come out within 1.9% of the official length (median 0.3%), with the outline fitted to within 2.6-8.3 m
(median distance). A loop is built from the first race processed at a circuit and reused for the other season.

**Placing the timing lines when a map falls short.** A line missing from a race's map is borrowed from the other
race at the same circuit. A line that could only be placed roughly, with no leader line to follow, is replaced the same
way. Two races needed more. Mugello 2025's map put i3 67 m after the finish line, a misread leader. Silverstone 2026's
map has no labels at all. In both, the lines borrowed from the other season left the sectors up to 7.3 s out of line
with the race's own times, so they may have moved. For these two races the lines are placed where the speed profile
says the race's median sector times end, which matches the times by construction.

### 8.10 What broke at scale

Each problem below was found by a check failing on some race, not by inspection:

- **Laps silently dropped.** A track-limits star is sometimes printed attached to the time (`21.293*`) rather than
  separated from it. The parser rejected those laps, and five races came out three to six minutes short. Found because
  the winner's laps no longer added up to the official race time.
- **The pit stop that belongs to no sector.** On the lap out of the pits after a bike swap, the lap time includes the
  stop, but the four sector times do not. This is 24 of about 17,900 laps, nearly all in the wet, flag-to-flag Le Mans
  race of 2025. Building crossings from sector sums made Márquez 29 s early after his stop, and the order at the line
  disagreed with the official lap chart on 22 of 23 laps. The lap time is now the authority, and the rider waits out the
  stop at the start of the lap, in the pit lane beside the start/finish straight. Laps ending in the pit lane, which skip
  the later timing lines, are pinned by their lap time the same way.
- **Maps drawn differently each race.** Labels can be lower or upper case ("fl", "FL") and can run together in the
  extracted text: "fls" is "fl" then "s", and "i2s" is "i2" then "s". Leader lines can be straight lines, small open
  curves, or (in the 2026 sheets) very thin filled rectangles, read as the line down their middle. Some outlines repeat a
  point, and the resulting zero-length segment turned distances into NaN, which silently picked wrong points.
- **Loops that collapsed or took shortcuts.** The first loop builder failed at about half the circuits, for these
  reasons:
  - Routing through a straight mapped as one 500 m piece doubled back.
  - The outline fit could shrink onto a kart track: Misano fitted at 658 m for a 4,226 m lap.
  - A handful of starting positions was not enough where many layouts overlap (Silverstone, Aragón, Valencia).
  - A filter on the word "pit" also removed Silverstone's "National Pit Straight", which is part of the racing lap.

  Each fix in Section 8.9 answers one of these.

### 8.11 Results across all races

On all 39 races:

- The winner's laps add up to the official race time to the millisecond.
- Every rider is within 4.3 m of the right place at each real crossing (median of the race maxima: 2.6 m), and no
  trace ever moves backwards.
- The order at the end of each lap matches MotoGP's official lap chart on 831 of 832 laps. The exception is a dead heat:
  two riders crossed at the same recorded time, to the millisecond, at Phillip Island 2025 (lap 15).
- Calibrated grip is 1.2-1.5 g in dry races and 0.83 g in the wet Le Mans race of 2025.

The order check compares the riders that appear in both lists. Riders who rejoin after a long stop are left out of some
rows of the official chart.

What stays uncertain is where exactly each timing line is. At circuits raced in both seasons, the two seasons' maps place
the same line up to 162 m apart (median 80 m over 13 circuits). That is the limit of a track map only 1.5-3 cm across on the page.
The crossing times are exact; only the point on the track where they happen is uncertain by a few tens of metres.
Eleven riders in six races retired before the first timing line, so the timing does not contain them and they do not
appear. Around pit stops, the pit lane's timing line is not exactly the track's, so the order there can be off by a
fraction of a second.

| Race | Circuit | Laps | Riders | Lap-chart order | Max crossing error | Grip | Timing lines |
|---|---|---|---|---|---|---|---|
| 2025 R1 | Buriram | 26 | 22 | 23/23 | 2.6 m | 1.37 g | own map |
| 2025 R2 | Termas de Río Hondo | 25 | 19 | 22/22 | 1.7 m | 1.33 g | own map |
| 2025 R3 | COTA | 19 | 22 | 16/16 | 3.7 m | 1.36 g | own map |
| 2025 R4 | Lusail | 22 | 22 | 19/19 | 2.1 m | 1.43 g | own map |
| 2025 R5 | Jerez | 25 | 23 | 22/22 | 2.8 m | 1.41 g | own map |
| 2025 R6 | Le Mans | 26 | 21 | 23/23 | 3.3 m | 0.83 g | own map |
| 2025 R7 | Silverstone Circuit | 19 | 22 | 16/16 | 1.8 m | 1.35 g | own map |
| 2025 R8 | MotorLand Aragón | 23 | 21 | 20/20 | 2.3 m | 1.31 g | own map |
| 2025 R9 | Mugello | 23 | 22 | 20/20 | 3.0 m | 1.38 g | from sector times (map misread) |
| 2025 R10 | TT Circuit Assen | 26 | 21 | 23/23 | 3.2 m | 1.47 g | own map |
| 2025 R11 | Sachsenring | 30 | 18 | 27/27 | 2.0 m | 1.38 g | own map |
| 2025 R12 | Brno | 21 | 21 | 18/18 | 2.1 m | 1.40 g | own map |
| 2025 R13 | Red Bull Ring | 28 | 20 | 25/25 | 2.8 m | 1.24 g | own map |
| 2025 R14 | Balaton Park Circuit | 26 | 21 | 23/23 | 3.2 m | 1.30 g | own map |
| 2025 R15 | Barcelona-Catalunya | 24 | 24 | 21/21 | 4.2 m | 1.32 g | own map |
| 2025 R16 | Misano | 27 | 22 | 24/24 | 2.4 m | 1.47 g | own map |
| 2025 R17 | Motegi | 24 | 21 | 21/21 | 2.7 m | 1.37 g | own map |
| 2025 R18 | Mandalika | 27 | 19 | 24/24 | 2.5 m | 1.50 g | own map |
| 2025 R19 | Phillip Island | 27 | 22 | 23/24 | 2.8 m | 1.36 g | own map |
| 2025 R20 | Sepang | 20 | 23 | 17/17 | 2.6 m | 1.34 g | own map |
| 2025 R21 | Portimão | 25 | 21 | 22/22 | 2.8 m | 1.45 g | own map |
| 2025 R22 | Circuit Ricardo Tormo | 27 | 24 | 24/24 | 2.7 m | 1.41 g | own map |
| 2026 R1 | Buriram | 26 | 22 | 23/23 | 1.5 m | 1.37 g | own map |
| 2026 R2 | Goiânia | 23 | 22 | 20/20 | 3.2 m | 1.35 g | own map |
| 2026 R3 | COTA | 20 | 21 | 17/17 | 1.8 m | 1.38 g | own map |
| 2026 R4 | Jerez | 25 | 23 | 22/22 | 2.9 m | 1.41 g | own map |
| 2026 R5 | Le Mans | 27 | 21 | 24/24 | 2.0 m | 1.32 g | own map |
| 2026 R6 | Barcelona-Catalunya | 12 | 19 | 10/10 | 2.4 m | 1.34 g | own map |
| 2026 R7 | Mugello | 23 | 22 | 20/20 | 3.1 m | 1.39 g | own map |
| 2026 R8 | Balaton Park Circuit | 26 | 18 | 23/23 | 2.1 m | 1.26 g | own map |
| 2026 R9 | Brno | 21 | 20 | 18/18 | 2.5 m | 1.41 g | own map |
| 2026 R10 | TT Circuit Assen | 26 | 22 | 23/23 | 4.3 m | 1.45 g | own map |
| 2026 R11 | Sachsenring | 30 | 20 | 27/27 | 2.0 m | 1.37 g | own map |
| 2026 R12 | Silverstone Circuit | 20 | 23 | 17/17 | 1.7 m | 1.39 g | from sector times (map has no labels) |
| 2026 R13 | MotorLand Aragón | 23 | 22 | 20/20 | 2.2 m | 1.30 g | own map |
| 2026 R14 | Misano | 27 | 21 | 24/24 | 2.4 m | 1.48 g | own map |
| 2026 R15 | Red Bull Ring | 28 | 22 | 25/25 | 2.4 m | 1.23 g | own map |
| 2026 R16 | Motegi | 24 | 22 | 21/21 | 2.8 m | 1.44 g | own map |
| 2026 R17 | Mandalika | 27 | 21 | 24/24 | 1.7 m | 1.52 g | own map |

"Own map" means all four lines come from that race's sheet. Each race's replay is about 0.7 MB (27 MB for all 39). It is
shown on the MotoGP race timing page for whichever race is selected.

## 9. Current status

| Component | Status |
|---|---|
| Replay engine | Working, tested against live Monaco 2024 data, embedded in the dashboard. Any 2024-2026 race can be selected; the lookup by date was tested live for round 16 of 2026, and a full load of that race is still to be confirmed (OpenF1 was very slow at the time, Section 3.5) |
| Telemetry page | Real results, fastest lap, speed trap and winner's pace for all 64 races, from static files built offline |
| Lap-time dataset | Built and validated: 2024-2026, 64 races, 71,674 rows, 57 columns in six origin-ordered groups; per-season files plus a combined training file; automatic checks, all passing; the combined file is verified to be an exact copy of the season files |
| Data dictionary | Written, with a known-before-the-lap marking for every column |
| Leakage strategy | Rules 2-4 of Section 4.5 are met by both models. Rule 1 is partly met: the second model trains on earlier 2026 races, but with a filter bug, and not yet one model per race |
| Feature engineering | First pass: 15 inputs, using 23 of the 57 columns (Section 6.1) |
| Model selection / training | First model scored on 3 unseen 2026 races (Section 6.3), with drawbacks and an improvement plan (Sections 6.4-6.5). Second model, trained up to race 15, scored on Silverstone and round 16 (Section 6.6): small real gains on normal laps |
| Live prediction integration | Offline replay packs for all 24 races of 2025 and 15 of the 16 analysed 2026 races (Monaco 2026's position data from F1 is incomplete), so they play with no OpenF1 calls. Stored lap-time predictions for all of them; outside Silverstone and round 16, each race's model is trained walk-forward on earlier races only |
| Race-level dataset | Built and checked: 1,310 rows, 64 races, all inputs known before the start, history from earlier races only (Section 7.1) |
| Race-result model | Logistic regression, Random Forest and XGBoost compared walk-forward on 56 races: none beats the grid at picking the podium; the 20-input Random Forest gives the best probabilities and is shown in the replay for every race of 2025 and rounds 1-16 of 2026 (Sections 7.4-7.7) |
| Third lap-time version and pit-stop model | Built by the collaborator: training filter fixed, traffic inputs, leak tests, a calibrated pit-stop model (AUC 0.783 on round 16) and a notebook dashboard (Section 6.7). Not yet re-scored on the shared lap set or shown in the replay |
| Results site | Real standings, calendars, race and sprint results and line-ups for F1 (2024-2026) and MotoGP (2025-2026); standings, race results and race weather for Formula E (2024-25, 2025-26) and GT3 / GT World Challenge Europe (2025-2026), on shared pages per sport (Sections 3.7, 3.8) |
| Results checks | Points totals against the official standings for every series; all 167 race winners against Wikipedia (Section 3.9) |
| MotoGP replay | Reconstructed from official sector times for all 39 races of 2025-2026 at 23 circuits: winners' times exact, every rider within 4.3 m of each real crossing, lap order matching the official lap chart on 831 of 832 laps; shown as a beta on the MotoGP timing page (Section 8) |
| Generated data | About 470 MB of site data: F1 replay packs for 39 races (438 MB), MotoGP replays for 39 races (27 MB), and about 1 MB for Formula E and GT3, kept out of version control and rebuilt by the scripts |

## 10. Future work

- Carry out the model commitments of Section 6.5: one shared test, every completed race scored,
  walk-forward training, explicit handling of neutralised laps, and the unused columns tested one
  group at a time.
- Consider using the GPS position data FastF1 holds for nearly every race to measure the gap to
  the car ahead in true metres and the circuit length directly, in place of the current estimates.
- Finish the open data item: the team-name mapping across seasons.
- Score the third lap-time version (Section 6.7) on the same laps as the earlier versions, and on all
  completed 2026 races.
- Store the pit-stop model's chances per lap and show them on the replay's driver cards, like the
  lap-time predictions.
- Decide where the offline replay packs (about 12 MB per race, 440 MB so far) live: rebuilt from the FastF1
  cache on setup, or stored in a database. 2024 is not packed yet, for disk space.
- Add a small server-side proxy that holds an OpenF1 key, so replays also load during live sessions.
- Enforce the before-the-lap rule: replace same-lap sectors, speed traps and end-of-lap
  position with their previous-lap (lagged) versions, and decide whether the model may be
  told the current lap's flag state or must forecast without it.
- Check which columns actually matter, using correlation heatmaps and feature-importance
  measures, before deciding what to keep.
- Verify the open data questions against official results: why a few drivers have no qualifying
  time in some rounds. (Canada's 68-lap total is explained: the announced lap count was cut from
  70 to 68 during that race, one of five races whose total was revised.)
- Add aggregated telemetry features once the walk-forward model is working, to measure
  whether they actually improve it rather than assuming they will.
- Revisit older seasons specifically to cover wet-weather laps.
- Results site: decide how the generated data reaches a deployed site (run the scripts on deploy, or
  commit selected small files), check the MotoGP service's terms before publishing, and add GT3 or
  Formula E, with a replay rebuilt from lap and sector timing where no position data exists.
- MotoGP replay (Section 8): narrow the timing-line uncertainty (up to 162 m between the two seasons' maps), for
  example by choosing the placement that best fits each race's sector times within the map's tolerance; replace
  the mapped track with a more accurate line where possible (F1's own position data for circuits both series use);
  check the speed shape against published onboard speeds; let each rider's own sector times shape their curve
  instead of one shared shape; add the sprints; and run the scripts after each new race weekend.
- Formula E and GT3 (Section 3.8): find Formula E's race start times so its weather covers the race, not race day;
  add GT World Challenge's separate Endurance Cup and Sprint Cup standings; and, for a
  GT3 replay, use IMSA's GTD classes, whose lap and sector times are published as open files.
- Run the Wikipedia cross-check (Section 3.9) after every data refresh, and extend it to pole positions and podiums.
- Race-result model: build inputs the grid does not already contain (race pace on heavy fuel from
  practice long runs done properly, likely tyre strategy, reliability over a longer history); try
  scoring drivers against each other within a race; tune the models on earlier races only.

## 11. Conclusion

The more interesting half of this project so far has not been the parts that
worked on the first try — it's been the handful of places where the data looked
fine and wasn't: a race's official start time that wasn't the real start, a flag
field that silently holds more than one value, and a modeling shortcut that would
have made a prediction model look perfect by letting it see results it was never
supposed to know about. The first model added one more example: an R² of 0.90 that sounded
excellent, until a three-lap average turned out to score 0.81 to 0.83 on its own. Measured against
that, the model is 4 to 12% better in a normal race. That is a real but modest result, and
Section 6 says where the rest has to come from. The podium model repeated the lesson in a sharper
form. Three different kinds of model, tested on 56 races, all ended up level with simply reading the
starting grid. Without that baseline, a 68% podium hit rate would have looked like a success. The
results site added the same lesson for data: the wrong winner of a restarted race looked perfectly
normal on the page, and only adding every rider's points up against the official table exposed it.
The MotoGP replays showed the other side of the same habit: where data is missing, a simple physics model can fill
the gap, for one race or for 39, as long as it is pinned to everything that is known (every real crossing time) and its weak spots (one sector's
speed shape, the top speed) are measured and stated rather than smoothed over.
Checking every race winner against an independent source added the last version of the same lesson: the first
comparison reported mismatches that were all mistakes in reading the other source, and only after those were fixed
did 167 of 167 agree.
Documenting those as they were found, rather than quietly
fixing them and moving on, is what [`ml/RESEARCH_LOG.md`](ml/RESEARCH_LOG.md) is
for, and this paper is the summary of where that log has led so far.

## References

- OpenF1 API documentation — <https://openf1.org>
- FastF1 documentation — <https://docs.fastf1.dev>
- MotoGP results service (undocumented; used offline) — <https://api.motogp.pulselive.com/motogp/v1/results/seasons>
- MotoGP timing documents (Analysis, Grid, Lap Chart sheets per session) — <https://resources.motogp.com/files/results/>
- OpenStreetMap contributors, raceway geometry via the Overpass API — <https://www.openstreetmap.org/copyright>
- Siegler, B., Deakin, A. and Crolla, D. (2000). *Lap Time Simulation: Comparison of Steady State, Quasi-Static and
  Transient Racing Car Cycle Simulations.* SAE Technical Paper 2000-01-3563.
- Milliken, W. F. and Milliken, D. L. (1995). *Race Car Vehicle Dynamics.* SAE International.
- Formula E official results and standings — <https://www.fiaformulae.com/en/results-and-standings>
- GT World Challenge Europe official results, standings and event timetables — <https://www.gt-world-challenge-europe.com/results>
- Open-Meteo historical weather API — <https://open-meteo.com/en/docs/historical-weather-api>
- Hersbach, H. et al. (2020). The ERA5 global reanalysis. *Quarterly Journal of the Royal Meteorological Society*,
  146(730), 1999-2049.
- Wikipedia season articles (F1, MotoGP, Formula E, GT World Challenge Europe), via the MediaWiki API — <https://en.wikipedia.org/w/api.php>
- [`ml/RESEARCH_LOG.md`](ml/RESEARCH_LOG.md) — dated log of every issue and decision referenced above, in full detail
