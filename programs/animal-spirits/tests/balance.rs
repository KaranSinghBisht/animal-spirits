//! Plays thousands of whole games with the real rules. Run with `--nocapture` to see the table.

use animal_spirits::logic::cards::{honest, mood};
use animal_spirits::logic::house::{decide, Move, Sees};
use animal_spirits::logic::rules::{call, must_call, play, shuffle, step};
use animal_spirits::state::*;
use anchor_lang::prelude::Pubkey;

fn table(animals: [u8; 4]) -> Table {
    Table {
        host: Pubkey::default(), player: Pubkey::default(), nonce: 0, bump: 0, phase: SEATED, animals,
        alive: [true; 4], cards: [0; 4], calls: [0; 4], out: [0; 4], round: 0, asset: 0, turn: 0, start: 0, last_seat: NONE,
        last_count: 0, claimed: 0, ringing: NONE, winner: NONE, settled: false, next_at: 0, prices: [0; 4],
        moves: [0; 4], commitment: [0; 32], vrf: [0; 32], salt: [0; 32], event_count: 0,
        events: [Event::default(); EVENTS],
    }
}

fn sealed(n: u32) -> Sealed {
    let mut salt = [0; 32];
    salt[..4].copy_from_slice(&n.to_le_bytes());
    Sealed { table: Pubkey::default(), salt, vrf: [0; 32], seed: [0; 32], hands: [[0; 5]; 4], left: [0; 4], last_cards: [NONE; 2] }
}

struct Played { table: Table, seconds: i64, plays: u32, lies: u32, calls: u32, right: u32 }

/// Seat 0 plays with the mind of whatever animal sits there.
fn game(animals: [u8; 4], n: u32) -> Played {
    let mut table = table(animals);
    let mut sealed = sealed(n);
    shuffle(&mut table, &mut sealed, [9; 32], 0);
    let mut out = Played { table: table.clone(), seconds: 0, plays: 0, lies: 0, calls: 0, right: 0 };
    let mut now = 0;
    for _ in 0..600 {
        if table.phase == OVER { break; }
        if table.phase == TURN && table.turn == 0 {
            now += 4;
            let choice = decide(&Sees {
                animal: table.animals[0], hand: &sealed.hands[0], left: sealed.left[0], asset: table.asset,
                last_count: table.last_count, claimed: table.claimed, must_call: must_call(&table),
                mood: mood(&sealed.seed, table.round, 200 + table.claimed),
            });
            match choice {
                Move::Call => call(&mut table, 0, now).unwrap(),
                Move::Play(mask) => play(&mut table, &mut sealed, 0, mask, now).unwrap(),
            }
        } else {
            now = now.max(table.next_at);
            step(&mut table, &mut sealed, now, None).unwrap();
        }
        let from = table.event_count.saturating_sub(1) as usize % EVENTS;
        match table.events[from].kind {
            EV_PLAY => { out.plays += 1; out.lies += u32::from(sealed.last_cards.iter().any(|c| *c != NONE && !honest(*c, table.asset))); }
            EV_RING => { out.calls += 1; out.right += u32::from(table.ringing == table.last_seat); }
            _ => {}
        }
    }
    assert_eq!(table.phase, OVER);
    out.table = table;
    out.seconds = now;
    out
}

#[test]
fn every_animal_has_a_fair_chance() {
    let orders = [[0, 1, 2, 3], [1, 2, 3, 0], [2, 3, 0, 1], [3, 0, 1, 2], [3, 2, 1, 0], [0, 2, 1, 3]];
    let (mut wins, mut seconds, mut rounds) = ([0u32; 4], Vec::new(), Vec::new());
    let (mut plays, mut lies, mut calls, mut right) = (0, 0, 0, 0);
    let games = 12_000;
    for n in 0..games {
        let played = game(orders[n as usize % 6], n);
        wins[usize::from(played.table.animals[usize::from(played.table.winner)])] += 1;
        seconds.push(played.seconds);
        rounds.push(played.table.round);
        plays += played.plays; lies += played.lies; calls += played.calls; right += played.right;
    }
    seconds.sort_unstable();
    rounds.sort_unstable();
    let at = |list: &Vec<i64>, p: usize| list[list.len() * p / 100] as f64 / 60.0;
    println!("wins bear/bull/swan/crab {:?}", wins.map(|w| w * 100 / games));
    println!("minutes median {:.1}, 9 in 10 under {:.1}; rounds median {}", at(&seconds, 50), at(&seconds, 90), rounds[rounds.len() / 2]);
    println!("lies {}% of plays, calls right {}%, plays per round {:.1}", lies * 100 / plays, right * 100 / calls, plays as f64 / calls as f64);
    for win in wins {
        assert!((20..=30).contains(&(win * 100 / games)), "{wins:?}");
    }
}

#[test]
fn the_phone_never_rings_a_fourth_time_and_the_seed_comes_out_only_at_the_end() {
    for n in 0..500 {
        let played = game([0, 1, 2, 3], n);
        assert!(played.table.calls.iter().all(|calls| *calls <= 3));
        assert_eq!(played.table.alive.iter().filter(|alive| **alive).count(), 1);
        assert_eq!(played.table.vrf, [9; 32]);
    }
    let mut early = table([0, 1, 2, 3]);
    let mut secret = sealed(1);
    shuffle(&mut early, &mut secret, [9; 32], 0);
    step(&mut early, &mut secret, 1, None).unwrap();
    assert_eq!((early.vrf, early.salt), ([0; 32], [0; 32]));
    assert_ne!(early.commitment, [0; 32]);
}

/// Otherwise a cheat could wrap a call in a transaction that cancels itself whenever the call would have been wrong.
#[test]
fn a_call_gives_nothing_away_until_the_next_tick() {
    let after_calling = |card: u8| {
        let (mut table, mut secret) = (table([3, 0, 1, 2]), sealed(1));
        shuffle(&mut table, &mut secret, [9; 32], 0);
        step(&mut table, &mut secret, 1, None).unwrap();
        (table.turn, table.last_seat, table.last_count) = (0, 3, 1);
        secret.last_cards = [card, NONE];
        call(&mut table, 0, 100).unwrap();
        assert!(!step(&mut table, &mut secret, 100, None).unwrap(), "a tick in the same transaction must do nothing");
        let shown = format!("{table:?}");
        assert!(step(&mut table, &mut secret, 101, None).unwrap());
        (shown, table.ringing)
    };
    let (asset, other) = (0..4).map(|asset| (asset, (asset + 1) % 4)).find(|(asset, _)| {
        let (mut table, mut secret) = (table([3, 0, 1, 2]), sealed(1));
        shuffle(&mut table, &mut secret, [9; 32], 0);
        step(&mut table, &mut secret, 1, None).unwrap();
        table.asset == *asset
    }).unwrap();
    let (truth, lie) = (after_calling(asset), after_calling(other));
    assert_eq!(truth.0, lie.0);
    assert_eq!((truth.1, lie.1), (0, 3), "the phone rings for whoever was wrong");
}

/// The browser re-deals finished games with its own copy of these functions. Both sides test against this file.
#[test]
fn the_browser_deals_the_same_cards() {
    use animal_spirits::logic::cards::{commitment, deck, fatal_call, seed};
    let hex = |bytes: &[u8]| bytes.iter().map(|byte| format!("{byte:02x}")).collect::<String>();
    let rows: Vec<String> = (0u8..6).map(|n| {
        let (vrf, salt) = ([n.wrapping_mul(41).wrapping_add(3); 32], [n.wrapping_mul(17).wrapping_add(9); 32]);
        let seed = seed(&vrf, &salt);
        let decks: Vec<Vec<u8>> = (1..=4).map(|round| deck(&seed, round).to_vec()).collect();
        let fatal: Vec<u8> = (0..4).map(|seat| fatal_call(&seed, seat)).collect();
        format!(r#"{{"vrf":"{}","salt":"{}","commitment":"{}","decks":{decks:?},"fatal":{fatal:?}}}"#, hex(&vrf), hex(&salt), hex(&commitment(&seed)))
    }).collect();
    let fresh = format!("[\n  {}\n]\n", rows.join(",\n  "));
    let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../../client/test/deals.json");
    if std::env::var("WRITE_DEALS").is_ok() {
        std::fs::write(path, &fresh).unwrap();
    }
    assert_eq!(std::fs::read_to_string(path).unwrap(), fresh);
}
