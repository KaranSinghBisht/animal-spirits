//! The table calls whichever asset moved most since the last round, never the same one twice running.

use super::cards::asset_roll;

const MILLION: i128 = 1_000_000;

pub fn moves(before: &[i64; 4], now: &[i64; 4]) -> [i32; 4] {
    core::array::from_fn(|index| {
        if before[index] <= 0 || now[index] <= 0 {
            return 0;
        }
        let change = (i128::from(now[index]) - i128::from(before[index])) * MILLION / i128::from(before[index]);
        change.clamp(-MILLION, MILLION) as i32
    })
}

pub fn called(moves: &[i32; 4], last: u8, seed: &[u8; 32], round: u8) -> u8 {
    let mut best = asset_roll(seed, round);
    if best == last {
        best = (best + 1) % 4;
    }
    for asset in 0..4u8 {
        let size = moves[usize::from(asset)].unsigned_abs();
        if asset != last && size > moves[usize::from(best)].unsigned_abs() {
            best = asset;
        }
    }
    best
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_biggest_move_is_called_up_or_down() {
        let moves = moves(&[1000, 1000, 1000, 1000], &[1001, 990, 1005, 1000]);
        assert_eq!(moves, [1000, -10_000, 5000, 0]);
        assert_eq!(called(&moves, 0, &[1; 32], 1), 1);
        assert_eq!(called(&moves, 1, &[1; 32], 1), 2);
    }

    #[test]
    fn dead_prices_fall_back_to_the_seed_without_repeats() {
        let flat = moves(&[0; 4], &[5; 4]);
        assert_eq!(flat, [0; 4]);
        for round in 0..50 {
            for last in 0..4 {
                assert_ne!(called(&flat, last, &[3; 32], round), last);
            }
        }
    }
}
