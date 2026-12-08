# ·MOX· pi-mox

![pi-mox: schedule a message for the agent in Pi](assets/preview.png)

Schedule a message for the agent in [Pi](https://github.com/earendil-works/pi). Say when, say what, and at
that time the message reaches the agent and starts a turn. *Mox* is Latin for "soon".

Typical use: the session's quota runs out and says it refreshes at 10:30, but it is 8:24. Schedule the
next step once and walk away:

```
/mox 10:30 continúa con T3
```

## Install

```
pi install npm:pi-mox
```

## Usage

| Command | What it does |
| --- | --- |
| `/mox <time> <message>` | Deliver `<message>` to the agent at `<time>` |
| `/mox list` (or `/mox`) | Show the pending cues, each message on one line cut at 60 characters with `…` |
| `/mox show <id>` | Show one cue with its whole message |
| `/mox cancel <id>` | Cancel a cue; the id is Roman (`II`, `ii`) or Arabic (`2`) |

`list`, `show` and `cancel` are reserved first words.

### Time

- Absolute: `10:30` or `9:05`, 24-hour (`0:00`–`23:59`). Today at that time; if it is equal to or before now,
  tomorrow. `24:00`, `10:60` and `1030` are rejected.
- Absolute, 12-hour: `7:54pm` or `8:16am` (`am`/`pm` in any case, no space, `1:00`–`12:59`). `12:05am` is just
  after midnight and `12:05pm` just after noon. Same today-or-tomorrow rule; `0:30am` and `13:00pm` are rejected.
- Relative: `+` followed by `<n>h`, `<n>m`, `<n>s` in that order: `+2h15m`, `+90m`, `+45s`, `+1h30s`.
  The total must be above zero.
- Absolute plus offset: an absolute time followed by a relative offset, no space: `5:00pm+1m`, `17:00+1h`,
  `10:30+2h15m`. That time today plus the offset; if the sum is equal to or before now, tomorrow. At 8:24:

  ```
  /mox 5:00pm+1m sigue
  Scheduled I for 17:01 (in 8h37m): sigue
  ```

- Summed offsets: several relative offsets in a row, no space, are added together, after now or after an
  absolute time: `+1h+30m`, `+15m+2h`, `5:00pm+1h+20m`. Each offset follows the relative rules on its own, so
  `+1h+0m` and `+1h+15m2h` are rejected.

The message is the rest of the line, trimmed and delivered verbatim.

### Examples

```
/mox 10:30 continúa con T3
Scheduled I for 10:30 (in 2h06m): continúa con T3

/mox +5h36m corre la suite
Scheduled II for 14:00 (in 5h36m): corre la suite

/mox list
I   10:30  2h06m  continúa con T3
II  14:00  5h36m  corre la suite

/mox show I
I  10:30  2h06m
continúa con T3

/mox cancel II
Cancelled II (14:00): corre la suite
```

The footer shows the next cue with a one-line preview of its message, the time left in Roman numerals (hours
omitted at zero, minutes rounded up, under a minute shows `I m`) followed by the same time in Arabic digits, and
`(+N)` when more cues wait:

```
·MOX· 10:30 revisar PR · II h VI m (2h06m) (+1)
```

When a cue is due, the agent receives the message and the conversation shows:

```
·MOX· 10:30 — continúa con T3
```

Errors (bad time, missing message, unknown id) are shown with a usage line and change nothing:

```
Usage: /mox <time> <message>, /mox list, /mox show <id>, /mox cancel <id> (time: 10:30, 7:54pm, +2h15m or 5:00pm+20m)
```

### The agent schedules too

The agent gets a `mox` tool with the same cues, so it can schedule its own next step ("the quota resets at
10:30, continue then"):

| Action | Parameters | What it does |
| --- | --- | --- |
| `schedule` | `time`, `message` | Same time grammar as `/mox`; answers `Scheduled I for 10:30 (in 2h06m): <message>` |
| `list` | | Every pending cue, the user's and the agent's, in plain text |
| `cancel` | `id` | Cancels a cue the agent scheduled; cues the user scheduled are refused |

- **Limit.** At most 3 cues scheduled by the agent can be pending at once; one more is refused with
  `The agent already has 3 pending cues, the limit. Cancel one or wait for one to be delivered.`
  The user's cues do not count.
- **Marked.** Cues the agent scheduled end in `(agent)` in `/mox list`, `/mox show`, the footer and the
  OSC 7501 record. The user can show and cancel them with `/mox` as any other cue.

```
/mox list
II  10:30  2h06m  continúa con T3 (agent)
I   14:00  5h36m  corre la suite
```

## Behavior

- **Delivery.** The message is sent as a follow-up that triggers a turn: when Pi is idle a turn starts at
  once; when Pi is busy the message waits for the current run to finish.
- **One shot.** A cue fires once and is removed. If delivery fails the error is shown like any other error;
  there is no retry.
- **In memory.** Cues are kept only while Pi runs. Closing Pi (or ending the session) drops them.
- **Wall clock.** The next cue is checked against the clock at least every 30 seconds, so a cue that came due
  while the computer was suspended is delivered as soon as it resumes. Timers never keep Pi from exiting.
- **Program status (OSC 7501).** In any terminal, the next cue is reported with the
  [Program Status Protocol](https://www.superlogical.com/rex/docs/build/program-status) (draft 0.4) as an `idle`
  record `mox` (`app=mox`, `title=mox`, `msg` = `·MOX· 10:30 revisar PR`), and cleared with
  `state=clear:id=mox` when no cue is left or Pi shuts down. It is written to stdout only when stdout is a TTY,
  once per change; terminals that do not know the sequence ignore it. It is the only report to the terminal:
  pi-mox sends nothing to Herdr's socket and runs no `hc label`. A herdr-core terminal keeps the record as
  `records.mox` (see `hc get <terminal> --json`).
- **Ids.** Roman numerals counting up from `I` in each session; an id is never reused, even after a cue is
  cancelled or fired.

## Development

Requires Node.js 22.18 or newer (the sources are TypeScript run with type stripping; there is no build).

```
npm test
```

- `src/mox.ts`: core with no Pi runtime imports: time parsing, Roman numerals, the cue list and scheduler
  (injectable clock and timers), the command runner.
- `src/wire.ts`: connects the core to Pi's extension API.
- `src/program-status.ts`: the OSC 7501 report builder and writer.
- `extensions/mox.ts`: the package's Pi extension entry.

## Releasing

Branches: work goes to `develop` through pull requests; `main` receives `develop` when a release closes.

1. On a `release/X.Y.Z` branch from `develop`: set `version` in `package.json`, rename `## Unreleased` in `CHANGELOG.md` to `## X.Y.Z`, and commit `release X.Y.Z: <summary>`. Merge it into `develop`, then `develop` into `main`.
2. Tag `main` with `vX.Y.Z` and push the tag.
3. The [release workflow](.github/workflows/release.yml) checks the tag against `package.json` and `CHANGELOG.md`, runs the tests, and stages the version on npm through trusted publishing, with provenance. Approve it with 2FA: `npm stage list`, then `npm stage approve <id>`, or on npmjs.com. It then creates the GitHub release with the version's CHANGELOG section as notes.

## License

MIT
