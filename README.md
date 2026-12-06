# Undervisited Radar: Rank the Next Roblox Breakout

[![make.fun](https://make.fun/badge/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4.svg)](https://make.fun/bounty/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4)
[![rank](https://make.fun/badge/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4/Ger-Wer/roblox-breakout-radar/rank.svg)](https://make.fun/bounty/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4)
[![reward](https://make.fun/badge/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4/Ger-Wer/roblox-breakout-radar/reward.svg)](https://make.fun/bounty/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4)

A deterministic, offline TypeScript program (Node 22, standard library only)
for the make.fun bounty "Undervisited Radar: Rank the Next Roblox Breakout".
It reads one JSON snapshot of Roblox games and answers the question the
bounty asks: which small games — fewer than 25,000 total visits — are most
likely to cross 100,000 visits within the 30 days after the snapshot? The
answer is a shortlist of at most 10 game ids, most confident first, written
as `{"ranked": ["g123", ...]}`; on weeks where nothing is about to break out
the list is deliberately empty.

## How to run

The grader mounts each case as `<MAKEFUN_INPUT_DIR|/input>/<id>.in` and reads
the answer from `<MAKEFUN_OUTPUT_DIR|/output>/<id>.out`. No setup is needed:

```sh
node main.ts
```

For local checks you can pass explicit paths instead:

```sh
node main.ts <input.json> <output.json>
```

An input file that cannot be read (bad path, permissions) makes the program
print a short error to stderr and exit with code 1, instead of a stack
trace. Two runs on the same input produce byte-identical output.

## The model, in plain words

Only games under 25,000 total visits can be picked. For each of them the
program estimates four things from the last 14 daily counts:

- **level** — the sustainable daily level: the median of the recent nonzero
  days;
- **trimmed level** — the average of the last four nonzero days with their
  single biggest day dropped, which ignores one-day spikes;
- **pace** — the growth pace: the median of day-over-day log ratios over the
  last ten days;
- **quality** — a retention score from the favorite share and the average
  session length.

If the last day spikes (more than 2.5x the median of the six days before it)
the projection starts from the trimmed level instead of the level, so a
single viral day cannot carry the forecast. The daily growth rate is the
pace, damped, clamped to a ceiling (looser on hot platforms), scaled up by
quality, and halved for games with a thin history. The forecast adds to the
current visits a 30-day geometric projection from the chosen base level.

The whole snapshot is also read as a weather instrument: platform-wide daily
visits (last 7 days vs the 7 before) and the same for the big games
(25,000+ visits). If the platform is flat or shrinking while the big games
decline, the week has no breakouts and the program answers with an empty
list. Otherwise it sorts the eligible games by forecast, descending, and
outputs the top `min(10, max(3, number of games projected past 100,000))`
of them.

One known miss is accepted on purpose: a young game whose daily visits fall
right after release can still break out (the p01 practice snapshot has one),
and chasing such falling launches hurt quiet and normal weeks, so the model
leaves them off the list.
