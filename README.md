# Animal Spirits

**A bar where four animals bluff with tokens, dealt by MagicBlock's private rollup.** Everyone holds five cards, every card
is a token, and the last animal still sitting takes all twenty.

**Play it: [animalspirits.vercel.app](https://animalspirits.vercel.app)** · **Watch the film: [2:26 on YouTube](https://youtu.be/FyIHu2vNT28)**

![Four animals and the dealer at the table](client/public/share.jpg)

Built for Solana Blitz v11, "Play the Market". Runs on Solana devnet. You need no wallet and no download: pick an animal and you're dealt in.
You play against three house animals run by the Solana program itself. There's no player-versus-player mode yet.

- **The market picks the round.** Live Pyth prices, read inside the rollup, decide which token everyone has to claim to be playing.
- **The cards are tokens.** Four players put in SOL, Bitcoin, Ether, gold and cash, and the last one sitting owns all twenty.
- **The bluff is real.** Nobody can read your hand from the chain, so a lie is worth telling.

## How to play
1. Everyone puts in the same five cards: SOL, Bitcoin, Ether, gold and cash. The dealer shuffles all twenty and deals five each.
2. The table asks for one asset: whichever of the four has moved most in price since the last deal, never the same one twice
   running. If no price has moved, the shuffle picks.
3. On your turn, lay one or two cards face down and say they're that asset. Cash counts as anything. You may be lying.
4. The next animal plays on, or calls you a liar. On a call the cards are turned over, and whoever was wrong has to answer the phone.
5. One time in three, that opens the floor and you're out. A second call is one in two, and nobody survives a third.

If you win, the tokens for all twenty cards and the hats of the animals you outlasted are paid to your key on Solana. A game takes
about two and a half minutes.

One card is 0.1 SOL, 0.0001 Bitcoin, 0.004 Ether, 0.0015 oz of gold or 5 dollars of cash, so those are the amounts an explorer shows.
Your key is made in your browser and kept there. If you clear the site's data, you lose it and the tokens it holds.

## Why this needs a private rollup
Hardly anybody bluffs on a public blockchain, because everyone can read your cards. A normal server can hide them, but then you have
to trust whoever runs the server. Here the cards, the turns and the rules all run in a Solana program inside MagicBlock's
Private Ephemeral Rollup, which decides who may read each account:

| Account | Who can read it | What's in it |
|---|---|---|
| `Table` | everyone | whose turn it is, claims, card counts, the fingerprint of the shuffle |
| `Hand` | only its player | your five cards |
| `Sealed` | nobody, until the game ends and the shuffle is published | the shuffle, the rivals' cards and which phone call is the bad one |

**Try to cheat.** Click a rival's cards during a game. The page really asks the rollup for the `Sealed` account, and the answer
is `null`. The account does exist: Solana's explorer shows the copy from before the deal. `npm run spy` tries harder, as a player
and as a stranger: accounts, transaction history, a sample of blocks and the randomness queue.

Calling someone a liar is final before any card turns over. If both happened in one step, a cheat could cancel every call that
would have been wrong and learn who is lying for free.

## What MagicBlock does here
| Part | Its job in the game | Where |
|---|---|---|
| Private Ephemeral Rollup | hides hands, and makes moves fast and free of fees | [`sit.rs`](programs/animal-spirits/src/instructions/sit.rs) |
| Verifiable randomness (VRF) | one draw decides every deal, and which phone call drops each animal, before the first card | [`start.rs`](programs/animal-spirits/src/instructions/start.rs) |
| Crank | wakes the table twice a second, so the house animals play without a server | [`start.rs`](programs/animal-spirits/src/instructions/start.rs), [`turns.rs`](programs/animal-spirits/src/instructions/turns.rs) |
| Pyth prices on the rollup | choose which asset the table asks for | [`prices.rs`](programs/animal-spirits/src/logic/prices.rs) |
| Commit and undelegate | brings the result back to Solana, where the vault pays | [`finish.rs`](programs/animal-spirits/src/instructions/finish.rs) |

There is no game server. A new guest's devnet SOL for account rent comes from MagicBlock's public faucet. When that says no, the one
server function, [`fund.ts`](client/api/fund.ts), lends enough for a first game.

The house animals are part of the program ([`house.rs`](programs/animal-spirits/src/logic/house.rs)). Their code is given
their own hand and public facts, never yours.

## Checking the dealer
Your browser adds 32 random bytes of its own to the VRF result. The program hashes the two into a seed and publishes the
seed's fingerprint before the first card. During the game your browser keeps its own notes: that
fingerprint, the bytes it sent and every hand you were dealt. When the game ends the seed is revealed, and **Check the deal**
compares it with those notes and re-deals every hand in your browser.

**What you still have to trust:** MagicBlock's rollup runs in secure hardware (Intel TDX). The seal is only as good as that
hardware and the people operating it. The check above shows that your cards came from the shuffle fixed at the start. It can't
prove that nobody looked. The page also doesn't check the hardware's attestation yet, so it takes MagicBlock's address on trust.
You trust us too: we hold the key that can upgrade the program on devnet.

## On devnet
| | |
|---|---|
| Program | [`8pJVVXbHnxquN9tp65V9uCpAo51MZstxq6cvT113fmEe`](https://explorer.solana.com/address/8pJVVXbHnxquN9tp65V9uCpAo51MZstxq6cvT113fmEe?cluster=devnet) |
| Private rollup | `https://devnet-tee.magicblock.app` |
| Solana servers | `api.devnet.solana.com`, then MagicBlock's `rpc.magicblock.app/devnet` when that one is busy |

One real game, start to finish. The moves in between run on the private rollup, so they don't appear on Solana's explorer.

| What happened | On Solana |
|---|---|
| The player buys in and the table is handed to the private rollup | [transaction](https://explorer.solana.com/tx/4Ayiw7rFaKqmcc6efrZwFWMzyP5gFwwy2va8PyrFimUtxuMXnxeskzcHABmDGWAC9Aqmsw6Ehikp63ARvkPATuKC?cluster=devnet) |
| The rollup returns the finished table and the opened deal | [transaction](https://explorer.solana.com/tx/4sHUNt7s7U138cRLeL3Hp6UDnaeLZ9KbFEdk1XaU1vm11jfXZFW4hhcGeF2MZyQfGp45gDapKJEoJrumfrUz9Jy8?cluster=devnet) |
| The vault pays the winner twenty tokens | [transaction](https://explorer.solana.com/tx/4dmh1kYxRF58PhZbgyNBtmMcJsKsZR7h7zHwf9L1ub8cxcN96d2qBFJR9yqCgZ5cm2PHm25b8z36Wg3hAYecNLsx?cluster=devnet) |

The tokens are devnet copies minted for the game. They're worth nothing, and if you run out the bar lends you more. This isn't gambling, and there is no real-money version.

## Run it
You need Node 22 or newer.

```sh
cd client
npm install
cp .env.example .env.local   # FUNDER_KEY: a devnet wallet that lends guests their rent
npm run dev                  # http://127.0.0.1:5211
```

Program: `cargo test --release -p animal-spirits`, then `scripts/build.sh` and `scripts/deploy-devnet.sh`. These need Anchor 1.0.2 and Solana CLI 4.3 or newer.
To deploy your own copy, put your program's address in `declare_id!`, `Anchor.toml` and `client/src/gen/deployed.json` (and set its
`lookup` to an empty string). Point `PROGRAM_KEY` and `ADMIN_KEY` at your two keypair files. After deploying, run `npm run setup` in
`client` once to make the tokens and the vault.

| Check | What it proves |
|---|---|
| `cargo test --release -p animal-spirits` | fair shuffles, the floor opening on one first call in three, and an even chance for all four animals over simulated games |
| `npm test` | the browser re-deals exactly what the program dealt, the 3D scene follows events in order, a busy server or a lost answer doesn't stop a game or charge you twice, and the loan wallet can't be emptied by one visitor |
| `npm run live` | plays a whole game on devnet, then checks every hand it was dealt, and who fell, against the revealed seed |
| `npm run spy` | tries to read the secrets and fails if any come back |
| `npm run broke` | a player who has lost everything still gets a chair |
| `npm run crowd` | a dozen new guests can sit down at the same moment (`GUESTS=12`) |
| `npm run visitors` | how real visitors' games went, read from the chain |

`live`, `spy` and `broke` need `ADMIN_KEY`, the path to a funded devnet keypair.

## What's new and what isn't
The bluff-and-call rules are old: they come from the card game Cheat, and Liar's Bar made them famous with animals. None of its art, names or
sounds are used here. The phone and the trapdoor, token cards, price-picked rounds and hats are new.

The game, the program's rules, all the 3D art, the interface and the sound were made for this event. The MagicBlock plumbing
(delegation, permissions, randomness, crank, commit, the guest key, the rollup sign-in, the transaction feed and the
deploy script) is adapted from [Sunhoard](https://github.com/KaranSinghBisht/sunhoard), an earlier Blitz entry by the same author.

The animals and the room were modelled from scratch in Blender with Python scripts. Music, effects and the film's narrator were generated
with ElevenLabs. Built with Claude Code. Fonts: Limelight, Special Elite and Alegreya Sans, under open licences.

The dealer is MagicBlock's logo turned into a character, as a thank-you. This project isn't affiliated with or endorsed by MagicBlock.
