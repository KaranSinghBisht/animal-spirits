# Animal Spirits

**A bar where four animals bluff with cards, dealt by MagicBlock's private rollup.** Everyone holds five cards, somebody is
lying, and the last animal still sitting wins. Play the house, or send your friends a link.

**Play it: [animalspirits.vercel.app](https://animalspirits.vercel.app)** · **Watch the film: [2:26 on YouTube](https://youtu.be/FyIHu2vNT28)**

![Four animals and the dealer at the table](client/public/share.jpg)

Built for Solana Blitz v11, "Play the Market". Runs on Solana devnet. It's free, with no wallet and no download: pick an animal and
you're dealt in. Up to four people can share a table, and house animals run by the Solana program play every chair nobody takes.

- **The market picks the round.** Live Pyth prices, read inside the rollup, decide which token everyone has to claim to be playing.
- **Your friends are at the table.** Open one, send the link, and they're in with one press. They need nothing installed.
- **The bluff is real.** Ask the rollup for somebody else's hand and it answers `null`, so a lie is worth telling.

## How to play
1. There are twenty cards: four each of SOL, Bitcoin, Ether, gold and cash. The dealer shuffles them and deals five to each animal.
2. The table asks for one asset: whichever of the four has moved most in price since the last deal, never the same one twice
   running. If no price has moved, the shuffle picks.
3. On your turn, lay one or two cards face down and say they're that asset. Cash counts as anything. You may be lying.
4. The next animal plays on, or calls you a liar. On a call the cards are turned over, and whoever was wrong has to answer the phone.
5. One time in three, that opens the floor and you're out. A second call is one in two, and nobody survives a third.

You keep the hat of every animal you outlasted, and wear it at your next table. A game takes two to three minutes.

With friends at the table everyone has 30 seconds a turn; alone you have a minute. If someone runs out of time the table plays for
them, and after two missed turns it stops waiting until they touch the page again. When the game ends, **Same table again** seats
the same people without a new link.

Your key is made in your browser and kept there. If you clear the site's data, you lose it and the hats on it.

## Why this needs a private rollup
Hardly anybody bluffs on a public blockchain, because everyone can read your cards. A normal server can hide them, but then you have
to trust whoever runs the server. Here the cards, the turns and the rules all run in a Solana program inside MagicBlock's
Private Ephemeral Rollup, which decides who may read each account:

| Account | Who can read it | What's in it |
|---|---|---|
| `Table` | everyone | whose turn it is, claims, card counts, the fingerprint of the shuffle |
| `Hand` | only its player, and there is one for each person | your five cards |
| `Sealed` | nobody, until the game ends and the shuffle is published | the shuffle, the rivals' cards and which phone call is the bad one |

**Try to cheat.** Click a rival's cards during a game. The page really asks the rollup for the account that holds them, a friend's
`Hand` or the `Sealed` deck behind a house animal, and the answer is `null`. `npm run spy` tries harder, as a player, as a friend at
the same table and as a stranger: accounts, transaction history, a sample of blocks and the randomness queue. What it doesn't cover: whether another
program running on the rollup could be handed one of these accounts. That is up to the rollup, and we haven't settled it.

**A seat is your friends', not a stranger's.** Anyone can list the open tables, so the link carries an eight-byte code that only your
friends have, and `join` needs it. The program keeps it in `Sealed`, not in the public `Table`.

Calling someone a liar is final before any card turns over. If both happened in one step, a cheat could cancel every call that
would have been wrong and learn who is lying for free.

## What MagicBlock does here
| Part | Its job in the game | Where |
|---|---|---|
| Private Ephemeral Rollup | hides hands, and makes moves fast and free of fees | [`sit.rs`](programs/animal-spirits/src/instructions/sit.rs) |
| Ephemeral accounts | every table, hand and sealed deck exists only on the rollup, on a small deposit that comes back when the table is cleared | [`deposit.rs`](programs/animal-spirits/src/instructions/deposit.rs) |
| Verifiable randomness (VRF) | one draw decides every deal, and which phone call drops each animal, before the first card | [`deal.rs`](programs/animal-spirits/src/instructions/deal.rs) |
| Crank | wakes the table twice a second, so the house animals play without a server, and clears tables nobody needs | [`turns.rs`](programs/animal-spirits/src/instructions/turns.rs), [`clear.rs`](programs/animal-spirits/src/instructions/clear.rs) |
| Pyth prices on the rollup | choose which asset the table asks for | [`prices.rs`](programs/animal-spirits/src/logic/prices.rs) |

**A game costs nothing.** One account, the bar, is lent to the rollup once and pays every table's deposit. A table borrows about
50,000 lamports while it's open. Players sign with a key that has never held any SOL, and a game leaves no transaction on Solana.

There is no game server. The page is static files, and it talks only to the rollup.

The house animals are part of the program ([`house.rs`](programs/animal-spirits/src/logic/house.rs)). Their code is given
their own hand and public facts, never yours.

## Checking the dealer
Every person's browser adds 32 random bytes of its own to the VRF result. The program hashes them all into a seed and publishes the
seed's fingerprint before the first card. During the game your browser keeps its own notes: that
fingerprint, the bytes it sent and every hand you were dealt. When the game ends the seed is revealed, and **Check the deal**
compares it with those notes and re-deals every hand in your browser.

**What you still have to trust:** MagicBlock's rollup runs in secure hardware (Intel TDX). The seal is only as good as that
hardware and the people operating it. The check above shows that your cards came from the shuffle fixed at the start. It can't
prove that nobody looked. The page also doesn't check the hardware's attestation yet, so it takes MagicBlock's address on trust.
You trust us too: we hold the key that can upgrade the program on devnet. Results and hats are records on the rollup. They aren't
saved to Solana, so they last as long as the rollup keeps them, and if it restarts in the middle of a game, that game is lost.

## On devnet
| | |
|---|---|
| Program | [`8pJVVXbHnxquN9tp65V9uCpAo51MZstxq6cvT113fmEe`](https://explorer.solana.com/address/8pJVVXbHnxquN9tp65V9uCpAo51MZstxq6cvT113fmEe?cluster=devnet) |
| Private rollup | `https://devnet-tee.magicblock.app` |

This is a free game. There is nothing to buy, stake, win or cash out, and there is no real-money version. The version that played in the
hackathon sold devnet tokens for the cards and paid the winner on Solana; it's in this repository's history.

## Run it
You need Node 22 or newer.

```sh
cd client
npm install
npm run dev                  # http://127.0.0.1:5211
```

Program: `cargo test --release -p animal-spirits`, then `scripts/build.sh` and `scripts/deploy.sh devnet`. These need Anchor 1.0.2 and Solana CLI 4.3 or newer.
`CHECK=1 scripts/deploy.sh devnet` only shows what it would cost.
To deploy your own copy, put your program's address in `declare_id!`, `Anchor.toml` and `client/src/gen/deployed.json`. Point
`PROGRAM_KEY` and `ADMIN_KEY` at your two keypair files. After deploying, run `npm run bar` in `client` once, with the same
`ADMIN_KEY`. It opens the bar with 0.05 SOL for deposits and lends it to the rollup. `TOPUP=0.05` adds more later, and `CLOSE=1` brings it back.

`network` in `client/src/gen/deployed.json` says where the site and the scripts run: `devnet` or `mainnet`. `NETWORK=mainnet` before a script,
or `VITE_NETWORK=mainnet` before `npm run dev`, tries the other one.

| Check | What it proves |
|---|---|
| `cargo test --release -p animal-spirits` | fair shuffles, the floor opening on one first call in three, and an even chance for all four animals over simulated games |
| `npm test` | the browser re-deals exactly what the program dealt, everyone sees the table from their own chair, a link that's old, full or broken says so, and a lost answer never opens two tables |
| `npm run friends` | strangers' keys with no SOL play whole games at one table (`PEOPLE=4 TABLES=3`); every deal is checked, and nobody can read anybody else's cards |
| `npm run spy` | tries to read the secrets and fails if any come back, and that a stranger without the link code can't sit down |
| `npm run crowd` | a dozen new guests can sit down at the same moment (`GUESTS=12`) |
| `npm run visitors` | who is at the tables right now, and how many games have finished |

Only `npm run bar` needs a key with SOL.

## What's new and what isn't
The bluff-and-call rules are old: they come from the card game Cheat, and Liar's Bar made them famous with animals. None of its art, names or
sounds are used here. The phone and the trapdoor, price-picked rounds and hats are new.

The game, the program's rules, all the 3D art, the interface and the sound were made for this event. The MagicBlock plumbing
(delegation, permissions, randomness, crank, the guest key, the rollup sign-in, the transaction feed and the
deploy script) is adapted from [Sunhoard](https://github.com/KaranSinghBisht/sunhoard), an earlier Blitz entry by the same author.

The animals and the room were modelled from scratch in Blender with Python scripts. Music, effects and the film's narrator were generated
with ElevenLabs. Built with Claude Code. Fonts: Limelight, Special Elite and Alegreya Sans, under open licences.

The dealer is MagicBlock's logo turned into a character, as a thank-you. This project isn't affiliated with or endorsed by MagicBlock.
