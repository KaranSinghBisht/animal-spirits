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
    #[msg("Somebody already plays that animal")]
    SeatTaken,
    #[msg("You already have a seat at this table")]
    AlreadySeated,
    #[msg("You don't have a seat at this table")]
    NotSeated,
    #[msg("Only the person who opened the table can deal")]
    NotYourTable,
    #[msg("That link doesn't open this table. Ask your friend to send it again")]
    WrongCode,
    #[msg("Every table in the bar is taken. Try again in a few minutes")]
    BarFull,
}
