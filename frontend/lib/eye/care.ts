/**
 * What-to-do cards for paddy problems Eye can name. General rice-disease practice, written for
 * farmers; no dose (the pack label and the agriculture assistant give that). Products to use come
 * from the CIB&RC registered-use list, not from here.
 */
import type { LText } from "@/lib/demo/types";

const t = (en: string): LText => ({ en });
const ASK = t("Show a few affected leaves to the village agriculture assistant before buying anything.");
const LABEL = t("If you spray, use a product registered for this problem on this crop (listed below) and follow its label for the dose.");

const CARE: Record<string, { signs?: LText; steps: LText[] }> = {
  blast: {
    signs: t("Spots shaped like an eye or a spindle: grey or white centre, brown edge. On the neck, the base of the panicle turns black and the head breaks."),
    steps: [t("Hold back the next urea dose until the spots stop spreading. Too much nitrogen makes blast worse."),
      t("Keep water standing in the field. Blast spreads faster in a dry field."),
      t("Look again in 3 days, especially after rain or heavy dew. Spray only if new spots keep appearing."), LABEL],
  },
  neck_blast: {
    signs: t("The neck just below the panicle turns black and breaks; grains stay empty."),
    steps: [t("Neck blast is fixed by protecting the crop at heading, not after: talk to the agriculture assistant today."), LABEL],
  },
  bacterial_leaf_blight: {
    signs: t("Leaves dry from the tip and edges in wavy yellow-to-white bands. Early in the morning, small milky drops can show on the leaf."),
    steps: [t("No spray cures it. Copper and bio-products on the list only slow it down."),
      t("Stop nitrogen top-dressing for now, and do not let water from this field flow into others."),
      t("Drain the field for 2 to 3 days if you can, then flood again."),
      t("Next season, ask for a variety resistant to bacterial leaf blight, such as Improved Samba Mahsuri.")],
  },
  brown_spot: {
    signs: t("Many oval brown spots with a grey centre. Common where the soil is short of potash or the crop is short of water."),
    steps: [t("Get the soil tested and give potash as the soil card says."), t("Avoid letting the field dry out."),
      t("Next season, sow treated seed."), LABEL],
  },
  narrow_brown_spot: {
    signs: t("Short, narrow brown streaks running along the leaf."),
    steps: [t("Usually mild. Give potash as the soil card says and avoid water stress."), ASK],
  },
  sheath_blight: {
    signs: t("Oval grey-green patches with brown edges on the stem sheath near the water, spreading upwards."),
    steps: [t("Do not add more nitrogen now. Thin crowded patches if you can."), t("Drain the field for a few days."),
      t("Spray only if it is climbing above the lower leaves."), LABEL],
  },
  tungro: {
    signs: t("Yellow-orange leaves and short plants with few tillers, in patches."),
    steps: [t("It is a virus: no spray cures it. It is spread by the green leafhopper."),
      t("Pull out and bury infected plants early, and control the leafhopper with a product registered for it."),
      t("Next season, plant at the same time as your neighbours and use a tolerant variety.")],
  },
  hispa: {
    signs: t("White streaks and patches where small spiny beetles scrape the leaf."),
    steps: [t("In the nursery, cut and destroy the leaf tips that carry eggs."), t("Spray only if there are many beetles in most hills."), LABEL],
  },
  leaf_scald: { signs: t("Large patches from the leaf tip with wavy light and dark bands."), steps: [ASK, LABEL] },
  leaf_smut: { signs: t("Small black raised specks scattered on the leaf."), steps: [t("Usually minor. Give potash as the soil card says."), ASK] },
};

export function careFor(riceLabel: string | null, healthy: boolean): { signs?: LText; steps: LText[] } {
  if (healthy) return { steps: [t("Nothing to spray. Check the field again in 5 to 7 days, and photograph any leaf that changes.")] };
  return (riceLabel && CARE[riceLabel]) || { steps: [ASK, LABEL] };
}
