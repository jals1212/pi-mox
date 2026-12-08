# Changelog

Each release of `pi-mox`. Versions follow [semantic versioning](https://semver.org); before 1.0.0 a minor
version may add commands and options and a patch version fixes.

## Unreleased

## 0.8.0

### Added

- Summed offsets: several relative offsets in a row are added together, after now or after an absolute time:
  `/mox +1h+30m sigue` or `5:00pm+1h+20m`. Each offset must be valid on its own (`+1h+0m` is rejected). Also
  accepted by the `mox` tool.

## 0.7.0

### Added

- Absolute time plus offset: `/mox 5:00pm+1m sigue` or `17:00+1h` schedules the cue at that time plus the offset
  (today, or tomorrow when the sum is not after now). Also accepted by the `mox` tool.

### Changed

- The usage line, the command description and the tool's invalid-time hint list the new form:
  `(time: 10:30, 7:54pm, +2h15m or 5:00pm+20m)` and `Use 10:30 (24-hour), 7:54pm, +2h15m or 5:00pm+20m.`

## 0.6.0

### Added

- Program Status Protocol (OSC 7501): the next cue is reported to the terminal as an `idle` record `mox`, with the
  marker text (`·MOX· 10:30 <message preview>`) as its message, and cleared when no cue is left or Pi shuts down.
  Written only to a TTY, once per change.

### Removed

- The Herdr marker: the pane's `$mox` token over Herdr's socket (refreshed every 10 seconds) and the herdr-app
  terminal's `mox` label (`hc label`). OSC 7501 is now the only report to the terminal; a herdr-core terminal keeps
  it as `records.mox`. `src/herdr.ts` is gone.

## 0.5.0

### Added

- 12-hour absolute times with `am`/`pm`, such as `7:54pm` and `8:16am`, in `/mox` and the `mox` tool.

## 0.4.1

### Changed

- A test pins the `(agent)` mark in the Herdr pane token and app label.
- The repository ignores macOS `.DS_Store` files.

## 0.4.0

### Added

- A `mox` tool for the agent: `schedule`, `list` and `cancel` the same cues as `/mox`. The agent may have at most
  3 pending cues and can cancel only its own.
- Cues the agent scheduled end in `(agent)` in `/mox list`, `/mox show`, the footer and the Herdr marker.

## 0.3.2

### Changed

- The footer adds the time left in Arabic digits after the Roman one: `II h VI m (2h06m)`.

## 0.3.1

### Changed

- README: shorter Herdr section.

## 0.3.0

### Added

- Herdr marker: in a Herdr pane the next cue is the pane's `$mox` sidebar token, and in a Herdr app terminal
  its `mox` label, as `·MOX· 10:30 <message preview>`. Cleared when no cue is left and when the session ends.

### Changed

- The footer previews the next message: `·MOX· 10:30 revisar PR · II h VI m (+1)`.

## 0.2.0

### Added

- `/mox show <id>` shows one cue with its whole message.

### Changed

- `/mox list` and the id completions show each message on one line: whitespace and line breaks collapse to
  one space, and a message over 60 characters is cut with `…`. `/mox show <id>` gives the whole message.

## 0.1.1

### Added

- A gallery preview image (`pi.image`) in the Roman inscription look, also at the top of the README;
  its source is `assets/preview.html`.

## 0.1.0

### Added

- `/mox <time> <message>` schedules a message for the agent. At that time the message is delivered as a
  follow-up (after the current turn, or at once when Pi is idle) and starts a turn.
- Absolute times `10:30` (24-hour; today, or tomorrow when the time is not ahead) and relative times
  `+2h15m`, `+90m`, `+45s`.
- `/mox list` (or bare `/mox`) shows the pending cues; `/mox cancel <id>` cancels one by Roman or Arabic id.
  Several cues can wait at once, and ids are never reused within a session.
- Footer `·MOX· 10:30 · II h VI m` for the next cue, with `(+N)` when more wait.
- The delivered message is shown as `·MOX· 10:30 — <message>`.
- Cues live in memory only: closing Pi drops them. Each fires once and is not retried.
