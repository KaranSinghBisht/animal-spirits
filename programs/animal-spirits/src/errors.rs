use anchor_lang::prelude::*;

#[error_code]
pub enum GameError {
    #[msg("It isn't your turn")]
    NotYourTurn,
    #[msg("Pick one or two cards you still hold")]
    BadCards,
    #[msg("Nobody else has cards left, so you have to call")]
    MustCall,
    #[msg("There's nothing to call yet")]
    NothingToCall,
    #[msg("The table isn't ready for that")]
    NotReady,
    #[msg("That account doesn't belong to this table")]
    BadAccount,
    #[msg("Pick four different animals")]
    BadAnimals,
}
