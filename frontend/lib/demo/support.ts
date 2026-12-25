/**
 * The government's support price for paddy. This is the one real price on the dashboard: announced by the Cabinet on 13 May 2026
 * for the 2026-27 marketing season (pib.gov.in, press release 2260617). No official list was found that says whether BPT 5204 counts
 * as Grade A, so the lower, common price is used everywhere and Grade A is only mentioned.
 */
import { rupees } from "../format";

export const SUPPORT = { season: "2026-27", common: rupees(2441), gradeA: rupees(2461), maxMoisturePct: 17, url: "https://www.pib.gov.in/PressReleasePage.aspx?PRID=2260617" };
/** Selling the north field at the village centre. The costs are sample figures like the rest of the farm. */
export const SUPPORT_SALE = { transport: rupees(600), drying: rupees(1600), daysAfterHarvest: 4 };
/** Paddy is bought and quoted in bags of 75 kg in Andhra Pradesh. */
export const BAG_KG = 75;
