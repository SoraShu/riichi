//! Single-winner Mahjong Soul settlement after agari computes ordinary payments.
//! Seats are East = 0 through North = 3. Seat 4 means no discarder/liable player.
mod vision;

const NONE: u32 = 4;

#[unsafe(no_mangle)]
pub extern "C" fn payer_amount(
    players: u32,
    winner: u32,
    discarder: u32,
    payer: u32,
    ordinary_payment: u32,
    liable: u32,
    liable_yakuman: u32,
    honba: u32,
) -> u32 {
    if payer == winner || payer >= players {
        return 0;
    }
    let tsumo = discarder == NONE;
    let honba_total = (players - 1) * 100 * honba;
    if liable == NONE || liable_yakuman == 0 {
        return ordinary_payment
            + if tsumo {
                100 * honba
            } else if payer == discarder {
                honba_total
            } else {
                0
            };
    }
    // Reassign only the part belonging to the liable yakuman.
    let ron_unit = if winner == 0 { 48_000 } else { 32_000 };
    let (old_share, new_share) = if tsumo {
        let unit_share = if winner == 0 || payer == 0 {
            16_000
        } else {
            8_000
        };
        let total = if winner == 0 {
            (players - 1) * 16_000
        } else {
            16_000 + (players - 2) * 8_000
        };
        (unit_share, if payer == liable { total } else { 0 })
    } else {
        let half = ron_unit / 2;
        (
            if payer == discarder { ron_unit } else { 0 },
            u32::from(payer == discarder) * half + u32::from(payer == liable) * half,
        )
    };
    ordinary_payment - old_share * liable_yakuman
        + new_share * liable_yakuman
        + if payer == liable { honba_total } else { 0 }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn sanma_mixed_responsibility() {
        // West wins daisangen and all honors; South is liable for daisangen.
        assert_eq!(payer_amount(3, 2, NONE, 0, 32_000, 1, 1, 1), 16_000);
        assert_eq!(payer_amount(3, 2, NONE, 1, 16_000, 1, 1, 1), 32_200);
    }
    #[test]
    fn splits_third_party_ron_but_assigns_all_honba_to_liable_seat() {
        assert_eq!(payer_amount(4, 1, 2, 2, 32_000, 3, 1, 1), 16_000);
        assert_eq!(payer_amount(4, 1, 2, 3, 0, 3, 1, 1), 16_300);
        assert_eq!(payer_amount(4, 1, 2, 2, 32_000, 2, 1, 1), 32_300);
    }
    #[test]
    fn ordinary_payments_follow_table_size() {
        assert_eq!(payer_amount(3, 1, 2, 2, 7_700, NONE, 0, 2), 8_100);
        assert_eq!(payer_amount(4, 1, NONE, 0, 4_000, NONE, 0, 1), 4_100);
        assert_eq!(payer_amount(4, 1, 2, 3, 0, NONE, 0, 1), 0);
    }
}
