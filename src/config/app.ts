/**
 * Product name and the strings that must move with it.
 * Rename the game by editing APP_NAME. Title, share text, and config read it from here.
 */
export const APP_NAME = "PokeillionTCG";

export const APP_TAGLINE =
  "Seven prompts a day. The rarer the answer, the better the pull.";

export const APP_SUBTITLE = "A Pokémon TCG trivia game";

export const PLAYER_STORAGE_KEY = "pokeilliontcg.player";

export const RUN_STORAGE_KEY = "pokeilliontcg.run";

/** Custom-header speed bump required on every player API call. */
export const API_HEADER = "x-daily-pull";

export const API_HEADER_VALUE = "1";

export const PROMPT_COUNT = 7;

export const PROMPT_MS = 20_000;

export const MASTER_SET_GOAL = 128;

export const THEORETICAL_MAX = 210;

export const RESET_LABEL = "00:00 UTC";

export const CONTACT = "TBD";

export const OWNER = "Joseph Vargas";

export const DEFAULT_LAUNCH_DATE = "2026-12-02";

export const DISCLAIMER =
  `${APP_NAME} is a fan project and is not affiliated with, endorsed by, or sponsored by Nintendo, Creatures Inc., GAME FREAK, or The Pokémon Company International. Pokémon and Pokémon TCG properties are trademarks of their respective owners. Card images, when shown, are provided for identification and commentary.`;

export const CARD_ATTRIBUTION =
  "Card image © Nintendo / Creatures / GAME FREAK / The Pokémon Company.";

export const DATA_CREDIT =
  "Card data from the public Pokémon TCG data project (PokemonTCG/pokemon-tcg-data).";

export const PRIOR_NOTE =
  "Answer values are set for the day and are the same for everyone. They start from how well known each answer is, and get better as more trainers play.";
