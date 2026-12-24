/**
 * The Grow knowledge base: farming systems and methods from Andhra Pradesh, the rest of India
 * and abroad, each written for an Andhra Pradesh field.
 *
 * Rules this file keeps:
 * - every number has the place it was measured in the same sentence, and a source link below it;
 * - where studies disagree, both results are given (e.g. push-pull: 2.7x in trial plots, +12–15% in a
 *   1,181-household survey);
 * - an idea that needs a species not native to India, or a law the farmer must know, says so;
 * - no rupee figures: costs and prices differ by village and year, so the page shows direction only and
 *   sends the farmer to "Compare plans" with their own numbers.
 * Researched 2026-12-23. Review once a year, or when a scheme or a ban changes.
 */
import type { Practice } from "./types";
import { MORE_PRACTICES } from "./practices-more";

/** Pesticides harmful to fish or prawn in field and lab studies, or by their label's aquatic warning (active ingredients). */
export const FISH_TOXIC = [
  "chlorpyrifos", "carbofuran", "diazinon", "cadusafos", "cypermethrin", "alpha-cypermethrin", "alphamethrin", "lambda-cyhalothrin", "deltamethrin", "fenvalerate",
  "fipronil", "phorate", "quinalphos", "profenofos", "monocrotophos", "triazophos", "cartap", "endosulfan", "butachlor", "pretilachlor", "oxyfluorfen",
];
/** herbicides used in paddy: none while ducks or fish are in the field */
const PADDY_HERBICIDES = ["butachlor", "pretilachlor", "bispyribac", "pyrazosulfuron", "bensulfuron", "oxadiargyl", "2,4-d", "penoxsulam", "cyhalofop", "oxyfluorfen"];
export const DUCK_UNSAFE = [...new Set([...FISH_TOXIC, ...PADDY_HERBICIDES, "imidacloprid", "thiamethoxam", "acephate", "dimethoate", "buprofezin"])];
/** insecticides highly toxic to honey bees (neonicotinoids, fipronil, organophosphates, pyrethroids) */
export const BEE_TOXIC = ["imidacloprid", "thiamethoxam", "clothianidin", "fipronil", "chlorpyrifos", "profenofos", "quinalphos", "monocrotophos", "acephate", "dimethoate", "cypermethrin", "lambda-cyhalothrin", "deltamethrin", "triazophos"];
/** common Indian brand names on spray records, to their active ingredient */
export const BRAND_ACTIVE: Record<string, string> = {
  furadan: "carbofuran", regent: "fipronil", thimet: "phorate", padan: "cartap", caldan: "cartap", ekalux: "quinalphos", curacron: "profenofos",
  monocil: "monocrotophos", nuvacron: "monocrotophos", machete: "butachlor", rifit: "pretilachlor", confidor: "imidacloprid", actara: "thiamethoxam",
  dursban: "chlorpyrifos", karate: "lambda-cyhalothrin", decis: "deltamethrin", nominee: "bispyribac",
};

const CORE: Practice[] = [
  // ------------------------------------------------------------ paddy: animals in the water
  {
    id: "rice-fish", kind: "integration",
    title: { en: "Fish in the paddy field" },
    gist: { en: "Raise native carp in the standing water of your paddy. The fish eat insects and weeds and add manure, and you sell fish as well as rice." },
    origin: { where: { en: "China (Qingtian, Zhejiang: a UN-recognised heritage system for over 1,200 years); also Assam and Odisha" } },
    hosts: ["paddy"],
    adds: { other: { en: "Rohu, catla, mrigal or common carp fingerlings; freshwater prawn as an option" } },
    // the trench is dug before puddling, so a field already transplanted without one waits for the next crop
    timing: { kind: "days-after-planting", from: -20, to: 0 },
    needs: { soils: ["clay", "black", "loam"], water: ["canal", "tank", "borewell"], waterSure: ["assured"], drainage: ["normal", "waterlogs"], minAcres: 0.5, animals: true, labour: "medium", capital: "medium", noSprays: FISH_TOXIC, sprayHarms: "fish", longTerm: true },
    layout: { kind: "trench", note: { en: "A trench along one or two sides, about 1 m wide and 0.5–1 m deep, on 5–10% of the field. Bunds raised so the water can stand 15–20 cm." } },
    changes: { yield: 0, cost: 1, labour: -1, water: -1, risk: -1, extra: 2 },
    numbers: [
      { en: "Zhejiang farm survey plus field trial (2005–2010): rice yield the same as rice alone, with 68% less pesticide and 24% less chemical fertiliser." },
      { en: "A later Chinese study: rice yield fell once fish yield passed a threshold. Keep stocking moderate; rice stays the main crop." },
      { en: "ICAR deep-water trials in Odisha (rice, fish and prawn): rice yield 16.9% above rice alone." },
    ],
    steps: [
      { when: { en: "Before puddling" }, what: { en: "Dig the trench, raise and compact the bunds, fit fine mesh on the inlet and outlet." } },
      { when: { en: "7–15 days after transplanting" }, what: { en: "Stock fingerlings when seedlings stand firm. Buy from a registered hatchery." } },
      { when: { en: "During the crop" }, what: { en: "Keep water standing. Before any spray, check the active ingredient is not toxic to fish; drain fish into the trench first." } },
      { when: { en: "At harvest" }, what: { en: "Drain slowly; fish gather in the trench. Harvest fish, then the rice." } },
    ],
    risks: [
      { en: "The field cannot be dried during the crop, so it rules out alternate wetting and drying." },
      { en: "Floods let fish escape; birds, otters and theft take fish." },
      { en: "Many common rice chemicals kill fish or prawn: chlorpyrifos, carbofuran, fipronil, phorate, pyrethroids such as cypermethrin, and the herbicides butachlor and pretilachlor." },
    ],
    legal: { en: "A small refuge trench keeps the field a paddy field. Turning paddy land into fish ponds is regulated in Andhra Pradesh under the AP State Aquaculture Development Authority Act, 2020, and needs registration. Ask the Fisheries Development Officer before digging anything larger." },
    conflictsWith: ["awd"],
    evidence: "abroad-proven",
    sources: [
      { title: "Xie et al., Ecological mechanisms underlying the sustainability of the rice–fish coculture system (PNAS)", url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC3250190/", year: 2011 },
      { title: "Hu et al., Can the co-cultivation of rice and fish help sustain rice production? (Scientific Reports)", url: "https://www.ncbi.nlm.nih.gov/pmc/articles/PMC4923892/", year: 2016 },
      { title: "ICAR-NRRI Research Bulletin 17: rice-fish models", url: "https://krishi.icar.gov.in/jspui/bitstream/123456789/31870/1/NRRI_Research%20Bulletin%20No.%2017.pdf", year: 2019 },
      { title: "Andhra Pradesh State Aquaculture Development Authority Act, 2020 (India Code)", url: "https://www.indiacode.nic.in/handle/123456789/16189", year: 2020 },
      { title: "Toxicity of rice insecticides to fish (review table)", url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC10613562/", year: 2023 },
    ],
  },
  {
    id: "rice-duck", kind: "integration",
    title: { en: "Ducks in the paddy field" },
    gist: { en: "Let a small flock of ducklings work the field after transplanting. They eat weeds and insects and stir the water, so you need little or no weeding." },
    origin: { where: { en: "Japan (the aigamo method) and China" } },
    hosts: ["paddy"],
    adds: { other: { en: "Ducklings 1–2 weeks old, removed before the grain forms" } },
    timing: { kind: "days-after-planting", from: 7, to: 21 },
    needs: { soils: ["clay", "black", "loam"], waterSure: ["assured"], drainage: ["normal", "waterlogs"], animals: true, labour: "medium", capital: "low", noSprays: DUCK_UNSAFE, sprayHarms: "ducks" },
    layout: { kind: "border", note: { en: "A low fence or net around the field, a small night shelter on the bund, and a gap for the ducks to reach water." } },
    changes: { yield: 0, cost: 1, labour: 1, water: 0, risk: -1, extra: 1 },
    numbers: [
      { en: "Japanese field trials: weeds almost absent. Rice yield equal in one trial (1998) and slightly lower in another, 454 vs 471 kg per 10 are (2003)." },
      { en: "Zhejiang trial (2022): weeds controlled, but planthoppers and leafhoppers rose where ducks roamed. With organic certification, net income was 7.6 times that of conventional." },
    ],
    steps: [
      { when: { en: "Before transplanting" }, what: { en: "Fence the field; build a shelter; arrange ducklings from a hatchery that vaccinates." } },
      { when: { en: "7–21 days after transplanting" }, what: { en: "Release the ducklings once seedlings are firm." } },
      { when: { en: "At panicle emergence" }, what: { en: "Take the ducks out, before they start eating grain." } },
    ],
    risks: [
      { en: "No herbicide or insecticide while ducks are in the field." },
      { en: "Watch planthoppers: one study found more of them with ducks." },
      { en: "Bird flu alerts can stop duck movement; follow the animal husbandry department." },
    ],
    conflictsWith: ["awd"],
    evidence: "abroad-proven",
    sources: [
      { title: "Effects of integrated rice-duck farming on weed pressure, herbivore-predator interactions and economic benefits (Zhejiang)", url: "https://agris.fao.org/search/en/records/65de56370f3e94b9e5cdb74f", year: 2022 },
      { title: "Integrated azolla-duck-rice farming: weeding, pest control and duck behaviour (Kagoshima)", url: "https://agris.fao.org/search/zh/records/647236fbe17b74d2224ed3c8" },
    ],
  },
  {
    id: "azolla", kind: "method",
    title: { en: "Azolla mat on the paddy water" },
    gist: { en: "Grow azolla, a small floating fern that fixes nitrogen, on the water of your paddy. It shades out weeds and lets you cut back on urea." },
    origin: { where: { en: "China and Vietnam (centuries old); ICAR-NRRI in India" } },
    hosts: ["paddy"],
    adds: { other: { en: "Azolla inoculum from a KVK or a neighbour's pit" } },
    timing: { kind: "days-after-planting", from: 5, to: 20 },
    needs: { waterSure: ["assured"], drainage: ["normal", "waterlogs"], labour: "low", capital: "low" },
    layout: { kind: "broadcast", note: { en: "Spread over standing water 5 cm deep; it doubles in a few days." } },
    changes: { yield: 0, cost: 1, labour: 0, water: 0, risk: 0, extra: 0 },
    numbers: [
      { en: "Three-year double-rice trial, southern China: rice with azolla and a moderate nitrogen dose yielded the same as full-nitrogen rice (about 12.7 t/ha a year)." },
      { en: "Studies disagree on methane: some find less, some more. Ploughing azolla in early has cut yield in one trial, so leave it as a cover." },
    ],
    steps: [
      { when: { en: "5–20 days after transplanting" }, what: { en: "Spread the azolla over standing water." } },
      { when: { en: "Through tillering" }, what: { en: "Keep 5 cm of water; reduce the urea split as your KVK advises." } },
    ],
    risks: [{ en: "Needs standing water; dries out under alternate wetting and drying or in hot dry spells." }],
    conflictsWith: ["awd"],
    evidence: "mixed",
    sources: [
      { title: "Azolla and rice: review (Agronomy for Sustainable Development)", url: "https://link.springer.com/doi/10.1007/s13593-017-0440-z", year: 2017 },
    ],
  },
  {
    id: "awd", kind: "method",
    title: { en: "Alternate wetting and drying" },
    gist: { en: "Let the paddy water sink 5 to 10 cm below the soil before you irrigate again, instead of keeping the field flooded all the time. Less water and pumping, with little or no loss of yield." },
    origin: { where: { en: "IRRI (Philippines); used widely in Bangladesh and Vietnam" } },
    hosts: ["paddy"],
    adds: { other: { en: "A field water tube: 25 cm of perforated pipe, 10–15 cm wide" } },
    timing: { kind: "days-after-planting", from: 10, to: 60 },
    needs: { soils: ["clay", "black", "loam"], labour: "low", capital: "none" },
    layout: { kind: "none", note: { en: "One tube in the middle of the field, pushed 15 cm into the soil." } },
    changes: { yield: 0, cost: 1, labour: 0, water: 2, risk: 0, extra: 1 },
    numbers: [
      { en: "State university trial in Telangana (published 2020): irrigating again at 5 to 10 cm down saved 26.6 to 35.0% of the water and gave 7.1 to 7.2 t/ha, against 7.6 with water always standing. Waiting until 15 cm down gave only 6.0 to 6.6 t/ha." },
      { en: "IRRI study in the Philippines: water use 8–13% lower with no yield loss; other IRRI estimates go up to 30%." },
      { en: "Methane falls by up to 50% when the water goes 15 cm down (IRRI). Draining only part of the way cuts it much less, but in Telangana 15 cm also cut the yield." },
    ],
    steps: [
      { when: { en: "Before or soon after transplanting" }, what: { en: "Level the field. Install the tube in the middle." } },
      { when: { en: "From about 10 days after transplanting" }, what: { en: "Irrigate to about 5 cm; let it sink until the water in the tube is 5 to 10 cm below the soil; irrigate again." } },
      { when: { en: "From panicle initiation to the end of flowering" }, what: { en: "Keep the field flooded." } },
    ],
    risks: [
      { en: "Not for sandy soils over deep groundwater." },
      { en: "On canal water you can only follow it where you control when water comes; plan with the water users' association." },
    ],
    conflictsWith: ["rice-fish", "rice-duck", "azolla"],
    evidence: "abroad-proven",
    sources: [
      { title: "Mote, Praveen Rao, Anitha (PJTSAU): Alternate wetting and drying irrigation technology in rice, Indian Farming (ICAR)", url: "https://epubs.icar.org.in/index.php/IndFarm/article/download/105779/41453/274019", year: 2020 },
      { title: "IRRI Rice Today: safe AWD", url: "https://ricetoday.irri.org/?p=32436" },
      { title: "TNAU: Smart water technique for rice", url: "https://agritech.tnau.ac.in/agriculture/pdf/csa_pdf/Smart_water_technique_for_rice.pdf" },
      { title: "CGIAR CCAFS: New irrigation technique can ease drought effects for rice farmers", url: "https://ccafs.cgiar.org/node/49104" },
    ],
    link: { href: "/app/knowledge/kn-awd-irrigation", label: { en: "Read the AWD guidance" } },
  },
  {
    id: "rice-fallow-pulse", kind: "relay",
    title: { en: "Black gram or green gram into the standing paddy" },
    gist: { en: "Broadcast pulse seed into the paddy a week before harvest. It grows on the moisture the rice leaves behind: a second crop with no ploughing and no irrigation." },
    origin: { where: { en: "Andhra Pradesh's own: the Krishna–Godavari delta and north coastal districts" } },
    hosts: ["paddy"],
    adds: { crops: ["blackgram", "greengram"] },
    timing: { kind: "stage", stages: ["grain-fill", "mature"] }, companionSeasons: ["rabi"],
    needs: { zones: ["godavari", "krishna", "north-coastal"], soils: ["clay", "black", "loam"], drainage: ["normal", "waterlogs"], labour: "low", capital: "low" },
    layout: { kind: "broadcast", note: { en: "Seed broadcast evenly into the standing crop after the last irrigation is stopped." } },
    changes: { yield: 0, cost: 0, labour: 0, water: 2, risk: 0, extra: 2 },
    numbers: [
      { en: "Krishna–Godavari delta trial: broadcasting dry seed right after the water is withdrawn, about a week before harvest, gave the best stand." },
      { en: "Same trial: 45 kg/ha of seed gave 11.5% more grain than 70 kg/ha. If a combine harvester will cut the rice, trials in Tamil Nadu raised the seed rate to make up for crushed seedlings." },
    ],
    steps: [
      { when: { en: "7–10 days before rice harvest" }, what: { en: "Stop irrigation. Broadcast seed of a yellow-mosaic-resistant variety into the moist field." } },
      { when: { en: "At rice harvest" }, what: { en: "Cut the rice high and leave the stubble; it shades the young pulse." } },
      { when: { en: "After 3–4 weeks" }, what: { en: "Watch for whitefly (it spreads yellow mosaic) and weeds." } },
    ],
    risks: [
      { en: "Yellow mosaic virus, weeds and late-season moisture stress are the main reasons this practice has shrunk in Andhra Pradesh." },
      { en: "Sowing too late leaves the pulse without moisture at flowering." },
      { en: "A combine harvester crushes many seedlings; if one will cut your rice, raise the seed rate or sow right after harvest instead." },
    ],
    evidence: "ap-recommended",
    sources: [
      { title: "Rice fallow pulses: relay sowing with mechanical harvest (Frontiers in Sustainable Food Systems)", url: "https://www.frontiersin.org/articles/10.3389/fsufs.2024.1495723/full", year: 2024 },
      { title: "ANGRAU / Government of AP note on rice-fallow pulses", url: "https://dbtindia.gov.in/sites/default/files/uploadfiles/4%20T%20Srinias.pdf" },
      { title: "Relay cropping lecture (utera / paira cropping)", url: "https://eagriorg.github.io/eagri50/AGRO302/lec13.pdf" },
    ],
  },
  {
    id: "paddy-bund", kind: "intercrop",
    title: { en: "A row of red gram or black gram on the paddy bunds" },
    gist: { en: "Bunds are land you already own and never crop. One row of a pulse on them adds a harvest, and the roots hold the bund together." },
    origin: { where: { en: "Indian paddy areas, where it is common practice" } },
    hosts: ["paddy"],
    adds: { crops: ["redgram", "blackgram"] },
    timing: { kind: "days-after-planting", from: -10, to: 20 },
    needs: { labour: "low", capital: "none" },
    layout: { kind: "border", note: { en: "One row along the top of each bund, about 30 cm apart." } },
    changes: { yield: 0, cost: 0, labour: 0, water: 0, risk: 0, extra: 1 },
    numbers: [{ en: "A small extra: the area is the bund only. Choose a short variety so it does not shade the paddy edge." }],
    steps: [
      { when: { en: "At transplanting" }, what: { en: "Dibble seed along the bund top." } },
      { when: { en: "During the crop" }, what: { en: "Keep spray drift from the paddy in mind; red gram flowers attract pod borer." } },
    ],
    risks: [{ en: "Rats and bund cutting; tall red gram shades the edge rows of paddy." }],
    evidence: "traditional",
    sources: [],
  },
  // ------------------------------------------------------------ dryland and garden crops
  {
    id: "gn-redgram", kind: "intercrop",
    title: { en: "Groundnut with red gram, 8 rows to 1" },
    gist: { en: "Sow one row of red gram after every eight rows of groundnut. In a dry year the deep-rooted red gram still gives a crop; in a good year you get both." },
    origin: { where: { en: "ANGRAU Agricultural Research Station, Ananthapuramu (Rayalaseema)" } },
    hosts: ["groundnut"],
    adds: { crops: ["redgram"] },
    timing: { kind: "with-sowing" }, graceDays: 10,
    needs: { zones: ["scarce-rainfall", "southern", "krishna"], soils: ["red-sandy", "sandy", "loam"], drainage: ["normal", "drains-fast"], labour: "low", capital: "low" },
    layout: { kind: "rows", unit: ["main", "main", "main", "main", "main", "main", "main", "main", "with"], note: { en: "8 rows of groundnut : 1 row of red gram. ARS Ananthapuramu's Anantha planter sows both in one pass." } },
    changes: { yield: 0, cost: 0, labour: 0, water: 0, risk: 2, extra: 1 },
    numbers: [
      { en: "ARS Ananthapuramu: the groundnut fertiliser dose (20-40-40 kg NPK/ha) is enough for the intercrop too." },
      { en: "Same station: groundnut with mixed pulses in 15:1 rows reduced runoff loss." },
    ],
    steps: [
      { when: { en: "At kharif sowing" }, what: { en: "Sow 8:1 rows, with the planter if you can hire one." } },
      { when: { en: "At groundnut harvest" }, what: { en: "Lift the groundnut carefully; the red gram keeps growing for two more months." } },
    ],
    risks: [{ en: "Red gram attracts pod borer at flowering; scout from 60 days." }],
    evidence: "ap-recommended",
    sources: [{ title: "ANGRAU ARS Ananthapuramu: notable achievements", url: "https://angrau.ac.in/downloads/23.%20ARS,%20Ananthapuramu%20Notable%20achievements.pdf" }],
  },
  {
    id: "gn-castor-border", kind: "trap",
    title: { en: "Castor around groundnut, as a trap for tobacco caterpillar" },
    gist: { en: "A border of castor draws the Spodoptera moth to lay its eggs there. You pick the egg masses and young larvae off a few castor plants instead of spraying the whole field." },
    origin: { where: { en: "Indian integrated pest management guidance" } },
    hosts: ["groundnut"],
    adds: { crops: ["castor"] },
    timing: { kind: "with-sowing" }, graceDays: 15,
    needs: { labour: "low", capital: "none" },
    layout: { kind: "border", note: { en: "One row of castor along the field edge (or as a sparse intercrop)." } },
    changes: { yield: 0, cost: 1, labour: -1, water: 0, risk: 1, extra: 0 },
    numbers: [{ en: "Extension guidance; we found no Andhra Pradesh trial with a measured yield effect, so treat it as pest-scouting help, not a yield gain." }],
    steps: [
      { when: { en: "With groundnut sowing" }, what: { en: "Sow castor along the border." } },
      { when: { en: "From 25 days, weekly" }, what: { en: "Check castor leaves for egg masses and lace-like feeding; remove and destroy them." } },
    ],
    risks: [{ en: "A trap that is never checked becomes a breeding ground." }],
    evidence: "india-trials",
    sources: [{ title: "Vikaspedia: crop-stage-wise IPM for castor (guard and trap crops)", url: "https://vikaspedia.in/agriculture/crop-production/integrated-pest-managment/ipm-for-oilseeds/ipm-strategies-for-castor/crop-stage-wise-ipm" }],
  },
  {
    id: "maize-legume-strip", kind: "intercrop",
    title: { en: "Maize in strips with a pulse" },
    gist: { en: "Grow maize in narrow strips with strips of a pulse between them. The tall maize takes the light above, the pulse fixes nitrogen below, and one field gives two harvests." },
    origin: { where: { en: "China (maize–soybean strip intercropping, a national programme since 2022)" }, flagNote: { en: "Adapted: soybean is a minor crop in Andhra Pradesh, so the strip uses green gram, black gram or soybean." } },
    hosts: ["maize"],
    adds: { crops: ["greengram", "blackgram"] },
    timing: { kind: "with-sowing" }, graceDays: 7,
    needs: { soils: ["loam", "black", "red-sandy", "clay"], drainage: ["normal", "drains-fast"], labour: "medium", capital: "low" },
    layout: { kind: "rows", unit: ["main", "main", "with", "with", "with", "with"], note: { en: "Example: 2 rows of maize, then 4 rows of pulse. Chinese layouts vary; your KVK sets the spacing for your machine." } },
    changes: { yield: -1, cost: 0, labour: -1, water: 0, risk: 1, extra: 2 },
    numbers: [
      { en: "Across China (meta-analysis): land equivalent ratio 1.4, i.e. the strips produce what 1.4 acres of the two crops grown apart would." },
      { en: "Field trials in China range from about 1.25 to 1.5. Maize yield per acre is a little lower than sole maize; the pulse is the gain." },
    ],
    steps: [
      { when: { en: "At sowing" }, what: { en: "Mark strips so a sprayer or harvester can pass. Sow both crops the same week." } },
      { when: { en: "During the crop" }, what: { en: "Herbicides must suit both crops; many maize herbicides kill pulses." } },
    ],
    risks: [{ en: "Herbicide choice is the most common failure. Hand or mechanical weeding may be needed." }],
    evidence: "abroad-proven",
    sources: [
      { title: "Intensive soybean/maize strip intercropping in China (Plant and Soil)", url: "https://link.springer.com/10.1007/s11104-023-06423-7", year: 2024 },
      { title: "Maize-soybean strip intercropping (Journal of Integrative Agriculture)", url: "https://doaj.org/article/edf697730103416882d24772049a77f5", year: 2018 },
    ],
  },
  {
    id: "push-pull", kind: "trap",
    title: { en: "Push-pull against fall armyworm" },
    gist: { en: "Desmodium between the maize rows pushes the fall armyworm moth away; a border of Brachiaria grass pulls it out of the crop. It also feeds cattle." },
    origin: { where: { en: "Kenya (icipe); studied on 250 farms in Kenya, Uganda and Tanzania" } },
    hosts: ["maize", "sorghum"],
    adds: { other: { en: "Desmodium between rows, Brachiaria (Mulato II) border" } },
    timing: { kind: "with-sowing" }, graceDays: 0,
    needs: { soils: ["loam", "black", "red-sandy"], drainage: ["normal", "drains-fast"], minAcres: 0.25, labour: "medium", capital: "medium", longTerm: true },
    layout: { kind: "rows", unit: ["gap", "main", "with", "main", "with", "main", "with", "main", "gap"], note: { en: "Desmodium between every maize row; three rows of Brachiaria around the plot." } },
    changes: { yield: 1, cost: 1, labour: -1, water: 0, risk: 1, extra: 1 },
    numbers: [
      { en: "Trial farms in East Africa: 82.7% fewer fall armyworm larvae, 86.7% less damage, and 2.7 times the maize grain." },
      { en: "A survey of 1,181 households: a smaller but still real effect, 12–15% more maize. Expect the smaller figure on a working farm." },
    ],
    steps: [
      { when: { en: "A season ahead" }, what: { en: "Find desmodium seed or vines. It is not commonly sold in Andhra Pradesh; ask your KVK." } },
      { when: { en: "At sowing" }, what: { en: "Plant the Brachiaria border and desmodium rows; desmodium stays for years." } },
    ],
    risks: [{ en: "Desmodium is slow to establish; there are few trials of it in India so far." }],
    evidence: "abroad-proven",
    sources: [
      { title: "Climate-adapted push-pull against fall armyworm (Crop Protection, icipe and Rothamsted)", url: "https://orca.cardiff.ac.uk/106916/1/1-s2.0-S0261219417303216-main.pdf", year: 2018 },
      { title: "ReliefWeb: push-pull crop system to curb fall armyworms", url: "https://reliefweb.int/report/world/push-pull-crop-system-curb-fall-armyworms" },
      { title: "Household survey: push-pull and fall armyworm yield losses", url: "https://ageconsearch.umn.edu/record/315246/files/0-0_Paper_19205_handout_210_0.pdf" },
      { title: "Review: intercropping maize with legumes reduces fall armyworm", url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC8048848" },
    ],
  },
  {
    id: "tomato-marigold", kind: "trap",
    title: { en: "Marigold rows as a trap in tomato" },
    gist: { en: "Fruit borer moths lay eggs on marigold flowers first. A marigold row at each side of the tomato block catches them, and the flowers sell too." },
    origin: { where: { en: "Indian field trials (IIHR, Bengaluru, and later)" } },
    hosts: ["tomato"],
    adds: { crops: ["marigold"] },
    timing: { kind: "with-sowing" }, graceDays: 10,
    needs: { labour: "low", capital: "low" },
    layout: { kind: "rows", unit: ["with", "main", "main", "main", "main", "main", "main", "main", "main", "main", "main", "main", "main", "main", "main", "with"], note: { en: "One marigold row on each side of 14–16 tomato rows. Transplant 40-day-old marigold with 25-day-old tomato so both flower together." } },
    changes: { yield: 1, cost: 1, labour: 0, water: 0, risk: 1, extra: 1 },
    numbers: [
      { en: "Indian trial: under 6% fruit borer damage with only two insecticide sprays, at 14–16 tomato rows per marigold row." },
      { en: "A newer trial (Arunachal Pradesh) used 3 tomato rows to 1 marigold: 16.3 t/ha against 14.3 t/ha without marigold." },
    ],
    steps: [
      { when: { en: "15 days before transplanting tomato" }, what: { en: "Raise marigold seedlings (they need to be older)." } },
      { when: { en: "At transplanting" }, what: { en: "Plant the marigold rows at the block edges." } },
    ],
    risks: [{ en: "Marigold draws mites in hot dry weather; check the trap rows as well as the tomato." }],
    evidence: "india-trials",
    sources: [
      { title: "Marigold trap crop in tomato: row-ratio trials", url: "https://hero.epa.gov/hero/index.cfm/reference/details/reference_id/5204415" },
      { title: "Tomato with marigold 3:1 trial (Plant Archives)", url: "https://www.plantarchives.org/PDF%2017-1/532-534%20(3470).pdf" },
    ],
  },
  {
    id: "sunflower-bees", kind: "integration",
    title: { en: "Bee boxes at sunflower flowering" },
    gist: { en: "Sunflower sets more seed when bees visit. Hire or keep a few bee boxes for the flowering weeks, and get honey as well." },
    origin: { where: { en: "Bee-keepers worldwide; Indian trials in West Bengal and Odisha" } },
    hosts: ["sunflower"],
    adds: { other: { en: "Bee colonies: about 3 per hectare of Italian bee or 5 of Indian bee" } },
    timing: { kind: "days-after-planting", from: 40, to: 70 },
    needs: { labour: "low", capital: "low", noSprays: BEE_TOXIC, sprayHarms: "bees" },
    layout: { kind: "border", note: { en: "Boxes along the field edge in shade, facing east, at 5–10% flowering." } },
    changes: { yield: 2, cost: 0, labour: 0, water: 0, risk: 0, extra: 1 },
    numbers: [
      { en: "Odisha two-year trial: about 33% more seed with bees." },
      { en: "A review of trials gives 32–48% as typical. Some studies report far more, against hand-bagged heads; expect the lower range." },
    ],
    steps: [
      { when: { en: "At 5–10% flowering" }, what: { en: "Place boxes. Tell your neighbours." } },
      { when: { en: "During flowering" }, what: { en: "Spray only if you must, and only in the evening, with a product less toxic to bees." } },
    ],
    risks: [{ en: "A single morning spray at flowering can kill the colonies." }],
    evidence: "india-trials",
    sources: [
      { title: "Impact of foraging activity of pollinators including honeybees on seed yield of sunflower", url: "https://agris.fao.org/search/en/records/6473a2c213d110e4e7a77232" },
      { title: "TNAU: bee flora and pollination of crops", url: "https://agritech.tnau.ac.in/apiculture/fe_api_beefloraapollin.html" },
    ],
  },
  {
    id: "sugarcane-intercrop", kind: "intercrop",
    title: { en: "A short crop between young sugarcane rows" },
    gist: { en: "Sugarcane rows stay open for three months after planting. Onion, green gram or coriander fill that space and are harvested before the cane closes in." },
    origin: { where: { en: "ICAR-Sugarcane Breeding Institute and state trials" } },
    hosts: ["sugarcane"],
    adds: { crops: ["onion", "greengram", "coriander"] },
    timing: { kind: "with-sowing" }, graceDays: 15,
    needs: { waterSure: ["assured", "limited"], labour: "medium", capital: "low" },
    layout: { kind: "rows", unit: ["main", "with", "with", "main", "with", "with"], note: { en: "Two rows of the short crop between cane rows." } },
    changes: { yield: 0, cost: 0, labour: -1, water: 0, risk: 1, extra: 2 },
    numbers: [
      { en: "ICAR-Sugarcane Research trial: cane with onion yielded 104.2 t/ha, the best of the intercrops tested; the low onion does not shade the cane." },
      { en: "Green gram and black gram are reported as profitable intercrops in spring-planted cane." },
    ],
    steps: [{ when: { en: "At cane planting" }, what: { en: "Sow or transplant the short crop in the inter-row." } }],
    risks: [{ en: "Do not let the intercrop delay the cane's first earthing up." }],
    evidence: "india-trials",
    sources: [
      { title: "ICAR-SBI: intercropping in sugarcane", url: "https://sugarcane.icar.gov.in/wp-content/uploads/2023/05/pp52-1.pdf" },
      { title: "Vegetables intercropped with autumn-planted sugarcane (ICAR)", url: "https://krishi.icar.gov.in/jspui/bitstream/123456789/23333/1/Vegetables%20intercropping%20with%20autumn%20planted%20sugarcane.pdf" },
    ],
  },
  {
    id: "palm-cocoa", kind: "intercrop",
    title: { en: "Cocoa under coconut or oil palm" },
    gist: { en: "Cocoa grows in shade. Under adult coconut or oil palm it uses light and soil the palms leave, and gives a second income from the same land for decades." },
    origin: { where: { en: "Andhra Pradesh, India's top cocoa state, where most cocoa grows under palms in the Godavari districts" } },
    hosts: ["coconut", "oilpalm"],
    adds: { crops: ["cocoa"] },
    timing: { kind: "window", windows: [{ season: "kharif", from: "06-01", to: "09-30" }] },
    needs: { waterSure: ["assured"], labour: "medium", capital: "medium", hostAgeYears: { coconut: 7, oilpalm: 4 }, longTerm: true },
    layout: { kind: "canopy", note: { en: "One cocoa plant in the middle of each square of four palms; about 200 plants per acre under coconut (Horticulture Department, 2016)." } },
    changes: { yield: 0, cost: -1, labour: -1, water: -1, risk: 1, extra: 2 },
    numbers: [
      { en: "Andhra Pradesh cocoa grew from 11,830 ha (2005-06) to 37,488 ha (2020-21), as an intercrop." },
      { en: "ICAR study: oil palm with cocoa holds 155 t/ha of biomass against 95 t/ha for oil palm alone." },
    ],
    steps: [
      { when: { en: "Before the rains" }, what: { en: "Check with the Horticulture Department for planting material and the current subsidy." } },
      { when: { en: "June–September" }, what: { en: "Plant; give shade and water in the first summer." } },
    ],
    risks: [{ en: "Needs irrigation in summer; pods are sold mostly to a few buyers, so agree the sale first." }],
    evidence: "ap-recommended",
    sources: [
      { title: "The Hans India: growing cocoa as intercrop in coconut plantations hailed", url: "https://www.thehansindia.com/andhra-pradesh/rajamahendravaram-growing-cocoa-as-intercrop-in-coconut-plantations-hailed-792755" },
      { title: "Carbon sequestration in oil palm–cocoa systems in Andhra Pradesh (ICAR)", url: "https://krishi.icar.gov.in/ohs-2.3.1/index.php/record/view/739555" },
      { title: "Dr YSR Horticultural University: Coastal zone", url: "https://drysrhu.ap.gov.in/Publications/Coastal%20Zone.pdf" },
    ],
  },
  // ------------------------------------------------------------ methods for any crop
  {
    id: "micro-irrigation", kind: "method",
    title: { en: "Drip or sprinkler, with fertiliser through the water" },
    gist: { en: "Water and fertiliser go to the root, not the whole field. Drip suits widely spaced crops; sprinklers suit close-spaced ones like groundnut and pulses." },
    origin: { where: { en: "Israel (drip fertigation); Andhra Pradesh leads India in micro-irrigation area" } },
    hosts: ["chilli", "cotton", "sugarcane", "turmeric", "tomato", "okra", "onion", "maize", "groundnut", "greengram", "blackgram", "bengalgram", "sunflower", "coconut", "oilpalm", "castor", "redgram"],
    adds: { other: { en: "Drip lines or sprinkler set, filter, fertiliser tank" } },
    // laid before or just after sowing; for a crop already well grown, plan it for the next sowing
    timing: { kind: "days-after-planting", from: -30, to: 25 },
    needs: { water: ["borewell", "tank", "canal"], labour: "low", capital: "high", longTerm: true },
    layout: { kind: "none", note: { en: "A lateral along each row (drip) or a grid of risers (sprinkler)." } },
    changes: { yield: 1, cost: 0, labour: 1, water: 2, risk: 1, extra: 0 },
    numbers: [
      { en: "Andhra Pradesh brought a record 1,26,057 ha under micro-irrigation in 2025-26." },
      { en: "District APMIP pages (G.O.Ms.No.493, 2022) list 90% subsidy on drip and 55% on sprinklers for small and marginal farmers up to 5 acres. A 2024 Rajya Sabha answer gives 55% under Per Drop More Crop. Confirm at the APMIP office." },
    ],
    steps: [
      { when: { en: "Any time" }, what: { en: "Apply through APMIP (Rythu Seva Kendram) with land and Aadhaar details; a registered company designs and installs." } },
    ],
    risks: [{ en: "Filters must be cleaned; rats cut lines. Paddy is not suited." }],
    evidence: "ap-recommended",
    sources: [
      { title: "APMIP, Tirupati district (subsidy table, G.O.Ms.No.493)", url: "https://tirupati.ap.gov.in/andhra-pradesh-micro-irrigation-project-apmip/" },
      { title: "Rajya Sabha answer on micro-irrigation subsidy (Feb 2024)", url: "https://rsdebate.nic.in/bitstream/123456789/748069/1/PQ_263_09022024_U830_p197_p197.pdf", year: 2024 },
    ],
  },
  {
    id: "drone-spray", kind: "method",
    title: { en: "Hire a drone for spraying" },
    gist: { en: "A drone sprays an acre in minutes with far less water and nobody walking in the crop. For a small farm, hire one from a custom hiring centre rather than buying." },
    origin: { where: { en: "China and Japan (decades of use); India's Kisan drone programme since 2021" } },
    hosts: ["paddy", "maize", "cotton", "chilli", "groundnut", "redgram", "blackgram", "greengram", "sugarcane", "sunflower", "sorghum", "bengalgram", "castor", "tomato", "okra", "turmeric", "onion"],
    adds: { other: { en: "A licensed drone operator (custom hiring centre, FPO or Drone Didi)" } },
    timing: { kind: "growing" },
    needs: { labour: "low", capital: "low" },
    layout: { kind: "none", note: { en: "Operators need the field boundary and clear edges (no power lines)." } },
    changes: { yield: 0, cost: 0, labour: 1, water: 1, risk: 0, extra: 0 },
    numbers: [
      { en: "A 2021 Government of India SOP governs drone spraying: operator licence, permissions, insurance and spray records sent to CIB&RC within 7 days." },
      { en: "Up to 75% of a drone's cost is granted for farm demonstrations under SMAM. Rules after the 2022 interim approval of pesticides for drones changed since; check that the product label allows drone use." },
    ],
    steps: [{ when: { en: "Before a planned spray" }, what: { en: "Book an operator; confirm the product label allows drone use; warn fish and bee keepers nearby." } }],
    risks: [{ en: "Drift onto fish ponds, bee boxes and a neighbour's crop." }],
    evidence: "india-trials",
    sources: [
      { title: "PIB: SOP for use of drones in pesticide spraying", url: "https://pib.gov.in/PressReleasePage.aspx?PRID=1783937", year: 2021 },
      { title: "PIB: Kisan drones", url: "https://pib.gov.in/PressReleasePage.aspx?PRID=1918341", year: 2023 },
      { title: "Vikaspedia: use of drones in agriculture", url: "https://vikaspedia.in/agriculture/ict-applications-in-agriculture/use-of-drones-in-agriculture" },
    ],
  },
  // ------------------------------------------------------------ empty fields
  {
    id: "pmds", kind: "system",
    title: { en: "Pre-monsoon dry sowing (green cover before kharif)" },
    gist: { en: "Before the rains, sow a mix of 15–20 seeds (pulses, millets, oilseeds, greens) into the bare summer field. Living roots open the soil, and the mix gives fodder and greens." },
    origin: { where: { en: "Andhra Pradesh's own: AP Community-managed Natural Farming (APCNF)" } },
    hosts: [], forEmptyField: true,
    adds: { other: { en: "A navadhanya seed mix" } },
    timing: { kind: "window", windows: [{ season: "summer", from: "04-15", to: "06-10" }] },
    needs: { labour: "low", capital: "low" },
    layout: { kind: "broadcast", note: { en: "Seed pelleted and broadcast or dibbled before the first rains." } },
    changes: { yield: 0, cost: 1, labour: 0, water: 0, risk: 0, extra: 1 },
    numbers: [
      { en: "CIFOR-ICRAF analysis of APCNF as a whole: groundnut yields about 36% and rice about 9% higher, with lower input costs." },
      { en: "An ICAR-NAARM national study found natural farming did not generally beat conventional yields; its gain is lower costs. Results are mixed." },
    ],
    steps: [{ when: { en: "Mid-April to early June" }, what: { en: "Get the seed mix from your village natural-farming community resource person." } }],
    risks: [{ en: "Evidence specific to dry sowing is mostly case studies." }],
    evidence: "mixed",
    sources: [
      { title: "CIFOR-ICRAF: APCNF brief", url: "https://cifor-icraf.org/publications/pdf/briefs/APCNF-Brief.pdf" },
      { title: "ICAR-NAARM natural farming study (NITI Aayog)", url: "https://www.niti.gov.in/sites/default/files/2021-03/NaturalFarmingProjectReport-ICAR-NAARM.pdf", year: 2021 },
      { title: "FAO Agroecology Knowledge Hub: APCNF", url: "https://www.fao.org/agroecology/new-knowledge-module/publications/detail/1681706/en" },
    ],
  },
  {
    id: "floating-garden", kind: "system",
    title: { en: "Floating vegetable beds on flooded land" },
    gist: { en: "Where a field stands under water for months, build rafts of water hyacinth and grow vegetables on them. The bed rots into compost for the next season." },
    origin: { where: { en: "Bangladesh (baira or dhap: a UN-recognised heritage system since 2015)" } },
    hosts: [], forEmptyField: true,
    adds: { other: { en: "Water hyacinth beds; gourds, okra, amaranth, cucumber" } },
    timing: { kind: "window", windows: [{ season: "kharif", from: "06-15", to: "09-30" }] },
    needs: { drainage: ["waterlogs"], labour: "high", capital: "none" },
    layout: { kind: "canopy", note: { en: "Beds about 1–1.5 m wide, a metre thick at first, moored in the water." } },
    changes: { yield: 0, cost: 0, labour: -2, water: 0, risk: 0, extra: 2 },
    numbers: [{ en: "FAO lists 2,500 ha of floating gardens in south-central Bangladesh. We found no Andhra Pradesh trial; treat it as an idea to try on one bed." }],
    steps: [{ when: { en: "When the water comes" }, what: { en: "Stack hyacinth and weeds into a bed, let it settle two weeks, then sow in small balls of compost." } }],
    risks: [{ en: "Heavy work; beds must be anchored against currents." }],
    evidence: "traditional",
    sources: [{ title: "FAO GIAHS: Floating garden agricultural practices, Bangladesh", url: "https://www.fao.org/giahs/giahs-around-the-world/bangladesh-floating-garden-agricultural-practices/en", year: 2015 }],
  },
  {
    id: "ifs", kind: "system",
    title: { en: "Join crops, fish and poultry on one farm" },
    gist: { en: "An integrated farm turns one unit's waste into another's feed: poultry litter feeds the fish pond, pond silt feeds the crops, crop waste feeds the animals." },
    origin: { where: { en: "ICAR integrated farming system models; adopted by over 200 farmers in Krishna district" } },
    hosts: ["paddy", "maize", "sugarcane", "coconut"], forEmptyField: true,
    adds: { other: { en: "A small pond, a poultry or goat unit, compost pit" } },
    timing: { kind: "window", windows: [{ season: "summer", from: "02-15", to: "05-31", note: { en: "Ponds are dug in the dry months, before the rains" } }] },
    needs: { waterSure: ["assured"], minAcres: 1, animals: true, labour: "high", capital: "high", longTerm: true },
    layout: { kind: "none", note: { en: "Whole-farm plan: the pond takes about a tenth of the land; poultry sheds sit on the pond bund." } },
    changes: { yield: 0, cost: -1, labour: -2, water: 0, risk: 2, extra: 2 },
    numbers: [{ en: "One-hectare trial: crop + fish + poultry returned 1.97 per rupee spent against 1.64 for crops alone. Treat it as one study." }],
    steps: [{ when: { en: "Now, while planning" }, what: { en: "Visit a working IFS farm through your KVK; plan the pond with the Fisheries department." } }, { when: { en: "February–May" }, what: { en: "Dig the pond in the dry months; start poultry once the pond holds water." } }],
    risks: [{ en: "Needs daily care and markets for each product." }],
    legal: { en: "A pond on paddy land needs registration with the AP State Aquaculture Development Authority (Act of 2020)." },
    evidence: "india-trials",
    sources: [{ title: "ICAR bulletin: integrated farming systems", url: "https://icar.org.in/sites/default/files/Circulars/BulletinIFS.pdf" }],
  },
  // ------------------------------------------------------------ ideas changed for Andhra Pradesh
  {
    id: "rice-crab-adapted", kind: "adapted",
    title: { en: "Rice with crab or crayfish" },
    gist: { en: "China's rice-crab (Panjin) and rice-crayfish (Hubei) systems are famous, but both animals are foreign to India." },
    origin: { where: { en: "China (Liaoning and Hubei)" } },
    hosts: ["paddy"],
    adds: { other: { en: "Chinese mitten crab or red swamp crayfish" } },
    timing: { kind: "any" },
    needs: { capital: "high" },
    layout: { kind: "none", note: { en: "" } },
    changes: { yield: 0, cost: 0, labour: 0, water: 0, risk: -2, extra: 0 },
    numbers: [
      { en: "China had about 1.39 lakh ha of rice-crab co-culture in 2019. Optimal crab stocking in one trial: 0.4 crabs per square metre." },
    ],
    steps: [],
    risks: [
      { en: "Red swamp crayfish is one of the world's worst invaders of paddies and canals; bringing a new aquatic species into India needs national approval." },
    ],
    evidence: "abroad-proven",
    adaptedFrom: {
      idea: { en: "Crab or crayfish raised in the paddy water." },
      why: { en: "Both species are non-native. India already bans the farming of one invasive fish, the African catfish, for harming native waters. Native carp and freshwater prawn (Macrobrachium rosenbergii, already farmed in Andhra Pradesh) do the same work in the field." },
      use: "rice-fish",
    },
    sources: [
      { title: "Rice-crab co-culture in Panjin (Frontiers in Plant Science)", url: "https://www.frontiersin.org/articles/10.3389/fpls.2025.1607596/full", year: 2025 },
      { title: "The Fish Site: Indian fish farmers warned against culturing African catfish", url: "https://thefishsite.com/articles/indian-fish-farmers-warned-against-culturing-african-catfish" },
      { title: "Mongabay India: India needs to step up its fight against invasive fishes", url: "https://india.mongabay.com/2024/02/commentary-india-needs-to-step-up-its-fight-against-invasive-fishes/", year: 2024 },
    ],
  },
];

/** the core set plus the second research pass (practices-more.ts) */
export const PRACTICES: Practice[] = [...CORE, ...MORE_PRACTICES];

export const PRACTICE_BY_ID: Record<string, Practice> = Object.fromEntries(PRACTICES.map((p) => [p.id, p]));
