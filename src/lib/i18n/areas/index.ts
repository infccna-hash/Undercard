import { fights } from "./fights";
import { daily } from "./daily";
import { fightpage } from "./fightpage";
import { floor } from "./floor";
import { gym } from "./gym";
import { misc } from "./misc";
import { profile } from "./profile";
import { wall } from "./wall";

/** Every area's words, merged. Add an area here and in all three spreads. */
export const areasEn = { ...floor.en, ...fights.en, ...profile.en, ...fightpage.en, ...gym.en, ...wall.en, ...daily.en, ...misc.en };
export const areasFr = { ...floor.fr, ...fights.fr, ...profile.fr, ...fightpage.fr, ...gym.fr, ...wall.fr, ...daily.fr, ...misc.fr };
export const areasAr = { ...floor.ar, ...fights.ar, ...profile.ar, ...fightpage.ar, ...gym.ar, ...wall.ar, ...daily.ar, ...misc.ar };
