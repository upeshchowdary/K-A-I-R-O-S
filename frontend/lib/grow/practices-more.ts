/**
 * More of the Grow knowledge base: rice establishment methods, a second crop after rice, dryland
 * intercrops, a chilli barrier and solar sharing. Same rules as practices.ts:
 * - every number has the place it was measured in the same sentence, and a source link below it;
 * - where studies disagree, both results are given (e.g. SRI: +15% in an ICAR multi-location trial,
 *   but no gain over best practice in a 43 site-year review);
 * - no rupee figures: costs and prices differ by village and year.
 * Researched 2026-12-23. Review once a year, or when a scheme or a ban changes.
 */
import type { Practice } from "./types";

export const MORE_PRACTICES: Practice[] = [
  // ------------------------------------------------------------ paddy: how the crop goes in
  {
    id: "sri", kind: "method",
    title: { en: "System of Rice Intensification (SRI)" },
    gist: { en: "Plant one young seedling per hill, 15 days old, in a wide square grid. Keep the soil moist instead of flooded, and run a weeder between the rows. Less seed and water; often more grain, but more care." },
    origin: { where: { en: "Madagascar (1980s); tried across Andhra Pradesh by ANGRAU and the Department of Agriculture from 2003" } },
    hosts: ["paddy"],
    adds: { other: { en: "A mat nursery, a row marker and a cono or rotary weeder" } },
    timing: { kind: "days-after-planting", from: -15, to: 0 },
    needs: { soils: ["clay", "loam", "black"], drainage: ["normal"], waterSure: ["assured", "limited"], labour: "high", capital: "low" },
    layout: { kind: "rows", unit: ["main", "main", "main", "main"], note: { en: "Square planting at 25 × 25 cm, one seedling per hill (TNAU), so the weeder can run both ways." } },
    changes: { yield: 1, cost: 1, labour: -1, water: 1, risk: -1, extra: 0 },
    numbers: [
      { en: "ICAR-IIRR trial at 8 locations in 7 states including Andhra Pradesh (2008–2013): SRI gave about 15% more grain than normal transplanting, 4,662 vs 4,070 kg/ha for hybrids and 4,076 vs 3,554 kg/ha for varieties." },
      { en: "Same trial: stem borer and planthoppers were lower under SRI; leaf folder, whorl maggot and thrips were higher." },
      { en: "A review by SRI supporters (78 studies, 27 countries, 2023): SRI averaged 6.2 t/ha against 5.5 t/ha for recommended practice and 3.9 t/ha for farmers' practice, with water savings from 22% to over 60%." },
      { en: "A Cornell review of 43 site-years in 11 countries (2006) disagrees: outside one set of Madagascar trials, no SRI result beat best management by more than 22%, and 27 of 38 site-years yielded less (on average 11% less)." },
      { en: "Andhra Pradesh experience (CSA and WASSAN report, 2009): about as many farmers were dropping SRI as taking it up; it suits fields where you control the water." },
    ],
    steps: [
      { when: { en: "15 days before planting" }, what: { en: "Raise a mat nursery: about 100 m² for one hectare, 7–8 kg seed per hectare for one seedling per hill (TNAU)." } },
      { when: { en: "At 14–15 days" }, what: { en: "Lift the mats and plant one seedling per hill, shallow, at 25 × 25 cm, the same day." } },
      { when: { en: "First 10 days" }, what: { en: "Only keep the soil moist. After hairline cracks appear, irrigate to no more than 2.5 cm until panicle initiation, then 5 cm." } },
      { when: { en: "From 10–15 days, every 7–10 days" }, what: { en: "Run the weeder both ways between the rows; pull weeds close to the plants by hand." } },
    ],
    risks: [
      { en: "Young seedlings die in standing water: the field must drain, and heavy rain right after planting is a risk." },
      { en: "Weeds grow more when the field is not flooded; the weeding rounds are the main extra labour." },
      { en: "On canal water you can only follow it where you control when water comes." },
    ],
    conflictsWith: ["rice-fish", "rice-duck", "azolla", "drum-seeder"],
    evidence: "mixed",
    sources: [
      { title: "Chintalapati et al., Insect pest incidence with SRI: multi-location study and meta-analysis (Agronomy)", url: "https://www.mdpi.com/2073-4395/13/4/1100", year: 2023 },
      { title: "Thakur et al., Do SRI practices produce plants superior to conventional practice? (Agronomy)", url: "https://www.mdpi.com/2073-4395/13/4/1098/htm", year: 2023 },
      { title: "McDonald, Hobbs and Riha, Productivity, promotion and SRI: a case for caution (World Congress of Soil Science)", url: "https://scisoc.confex.com/crops/wc2006/techprogram/P18687.HTM", year: 2006 },
      { title: "CSA and WASSAN: Taking roots, experiences of SRI in Andhra Pradesh (India Water Portal)", url: "https://www.indiawaterportal.org/agriculture/farm/taking-roots-experiences-system-rice-intensification-andhra-pradesh-report-centre", year: 2009 },
      { title: "TNAU Agritech: SRI cultivation", url: "https://agritech.tnau.ac.in/ta/Agriculture/agri_cropproduction_rice_sri.html" },
    ],
  },
  {
    id: "drum-seeder", kind: "method",
    title: { en: "Sow sprouted paddy seed with a drum seeder" },
    gist: { en: "Skip the nursery and the transplanting gang. Pull a drum seeder over the puddled field and it drops sprouted seed in straight rows. One person sows a hectare in a morning; the crop is ready a week earlier." },
    origin: { where: { en: "Andhra Pradesh KVKs and ANGRAU (Chittoor from 2006, Visakhapatnam, West Godavari tail-end villages); wet direct seeding is common across Asia" } },
    hosts: ["paddy"],
    adds: { other: { en: "A drum seeder (often hired with its operator) and pre-germinated (sprouted) seed" } },
    timing: { kind: "with-sowing" }, graceDays: 0,
    needs: { soils: ["clay", "loam", "black"], drainage: ["normal"], waterSure: ["assured", "limited"], labour: "low", capital: "low" },
    layout: { kind: "rows", unit: ["main", "main", "main", "main", "main", "main", "main", "main"], note: { en: "An 8-row drum sows rows 20 cm apart. Pull it the same way each time so a weeder can follow the rows." } },
    changes: { yield: 1, cost: 1, labour: 2, water: 1, risk: -1, extra: 0 },
    numbers: [
      { en: "KVK Chittoor: grew from 0.2 ha in one mandal (rabi 2006) to 4,621 ha in 46 mandals (rabi 2012). Yield 6,469 kg/ha against 5,784 kg/ha transplanted, with 37.5 kg of seed per hectare against 75 kg." },
      { en: "Same KVK: one person sows a hectare in 5–6 hours; for planting, its table lists 3 workers per hectare against 50 for transplanting. The crop matures 7–10 days earlier." },
      { en: "Visakhapatnam on-farm demonstrations (kharif 2018 and 2019): 12.49% more grain than transplanting, 12 man-days and 25 woman-days less work per hectare." },
      { en: "A NICRA demonstration in Andhra Pradesh: the drum-seeded crop needed four irrigations, two fewer than transplanted paddy. In Matsyapuri (West Godavari) tail-end farmers took it up because canal water came too late to transplant on time." },
    ],
    steps: [
      { when: { en: "1–2 months before sowing" }, what: { en: "Plough early if you can: the Chittoor KVK found fewer weeds than in fields ploughed just before sowing." } },
      { when: { en: "Sowing day" }, what: { en: "Puddle and level the field well, so it is wet but has no standing water, and sow the sprouted seed." } },
      { when: { en: "1–2 days after sowing" }, what: { en: "Spray a pre-emergence rice herbicide your KVK names. If you miss it, a post-emergence one at 15–30 days (the KVK names cyhalofop-butyl or bispyribac-sodium); check the label." } },
      { when: { en: "Until panicle initiation" }, what: { en: "Keep the soil moist, irrigating every 2–3 days, with no standing water. Then keep 2–3 cm until 10 days before harvest." } },
    ],
    risks: [
      { en: "Weeds are the main reason it fails: there is no standing water to hold them back in the first weeks." },
      { en: "Heavy rain right after sowing washes seed out of the rows or buries it too deep." },
      { en: "An unlevelled field leaves dry patches and drowned patches." },
    ],
    conflictsWith: ["sri", "rice-fish", "rice-duck"],
    evidence: "ap-recommended",
    sources: [
      { title: "AESA: Direct seeding in rice using drum seeder (KVK Chittoor)", url: "https://aesanetwork.org/direct-seeding-in-rice-using-drum-seeder/" },
      { title: "Tejeswara Rao et al., Direct seeding rice with drum seeder in North Coastal Andhra Pradesh (J. Pharmacognosy and Phytochemistry)", url: "https://phytojournal.com/archives/2020.v9.i6.13121/direct-seeding-rice-with-drum-seeder-is-made-easy-to-rice-cultivation-in-north-coastal-andhra-pradesh", year: 2020 },
      { title: "Vikaspedia: Drum seeding of rice for water saving and timeliness in planting", url: "https://en.vikaspedia.in/viewcontent/agriculture/crop-production/crop-management-for-aberrant-weather-conditions/smart-practices-technologies/drum-seeding-of-rice-for-water-saving-and-timeliness-in-planting" },
      { title: "Outlook: Andhra Pradesh rice farmers vs El Niño, is DSR the new normal?", url: "https://www.outlookindia.com/national/andhra-pradesh-rice-farmers-vs-el-niño-is-dsr-the-new-normal", year: 2026 },
    ],
  },
  // ------------------------------------------------------------ paddy: the crop after it
  {
    id: "rice-fallow-maize", kind: "relay",
    title: { en: "Zero-till maize or sorghum after the paddy harvest" },
    gist: { en: "Right after cutting the kharif paddy, dibble maize or sorghum seed into the stubble without ploughing. You save the ploughing, sow weeks earlier, and harvest before the worst summer heat." },
    origin: { where: { en: "Andhra Pradesh's own: the Krishna–Godavari delta (Guntur, Krishna, Prakasam) and north coastal rice fallows" } },
    hosts: ["paddy"],
    adds: { crops: ["maize", "sorghum"] },
    timing: { kind: "stage", stages: ["mature", "harvested"] }, companionSeasons: ["rabi"],
    needs: { zones: ["krishna", "godavari", "north-coastal"], soils: ["clay", "black", "loam"], drainage: ["normal"], waterSure: ["assured", "limited"], labour: "low", capital: "low" },
    layout: { kind: "rows", unit: ["main", "main", "main", "main"], note: { en: "Rows dibbled into the stubble; the Guntur sorghum trial used 40 × 20 cm with 2–3 seeds per hole. Maize where irrigation is sure, sorghum where it is not." } },
    changes: { yield: 0, cost: 1, labour: 1, water: 0, risk: 0, extra: 2 },
    numbers: [
      { en: "Directorate of Sorghum Research, Guntur (rabi 2008–09): pulses after rice have declined in the Krishna–Godavari zone because rice is planted late and because of yellow mosaic and dodder; farmers grow maize where irrigation is sure and sorghum where it is not." },
      { en: "Same paper: in 2005–06 zero-till sorghum covered over 2,000 ha of Guntur rice fallows at about 6.5 t/ha. In its on-farm trial the best hybrids gave 7.1–8.4 t/ha against 5.9 t/ha for the local check, with two irrigations, at 30 and 60 days." },
      { en: "ANGRAU RARS Anakapalle, Vizianagaram rice fallows (rabi 2007–2010): zero-till maize gave 75.35 q/ha against 76.49 q/ha for ridge sowing, at the lowest cost and the best benefit-cost ratio (2.5) of the methods tried." },
      { en: "ARS Kampasagar, Nalgonda (2007–08, then Andhra Pradesh, now Telangana): no ploughing, and the season moved at least 20 days earlier, so the harvest missed peak summer." },
    ],
    steps: [
      { when: { en: "At paddy harvest" }, what: { en: "Cut the paddy; do not plough. Get a hybrid suited to rice fallows from your KVK (medium-tall sorghum hybrids did best in the Guntur trial)." } },
      { when: { en: "Within days of harvest" }, what: { en: "Dibble seed by hand along the stubble rows, or hire a zero-till drill or zero-till drum, while the soil is still moist." } },
      { when: { en: "Just after sowing" }, what: { en: "Control weeds with a pre-emergence herbicide your KVK names for the crop; check the label." } },
      { when: { en: "At about 30 and 60 days" }, what: { en: "Irrigate and top-dress nitrogen; no fertiliser was put in at sowing in the Guntur trial." } },
    ],
    risks: [
      { en: "Maize needs irrigation in this season; on residual moisture alone, sorghum is the safer choice." },
      { en: "Sowing late pushes the harvest into the summer heat." },
      { en: "Fall armyworm attacks maize; scout the young crop regularly." },
    ],
    conflictsWith: ["rice-fallow-pulse"],
    evidence: "ap-recommended",
    sources: [
      { title: "Mishra et al., Evaluation of sorghum cultivars in rice fallows under zero tillage, Guntur (Indian J. Agricultural Sciences)", url: "https://epubs.icar.org.in/index.php/IJAgS/article/download/4536/1813/9428", year: 2011 },
      { title: "Visalakshi and Sireesha, Influence of tillage methods on productivity of maize, Vizianagaram (Indian J. Agricultural Research)", url: "https://indianjournals.com/article/ijar2-49-5-012", year: 2015 },
      { title: "Rajendra Prasad and Goverdhan, Economic analysis of zero tillage technology in maize, ARS Kampasagar (J. Agricultural Extension Management)", url: "https://epubs.icar.org.in/index.php/JAEM/article/download/170930/62121/485606" },
    ],
  },
  // ------------------------------------------------------------ dryland crops
  {
    id: "cotton-pulse", kind: "intercrop",
    title: { en: "Green gram or black gram between cotton rows" },
    gist: { en: "Young cotton leaves the space between its rows open. A 60–70 day pulse in that space gives a harvest before the cotton closes in, and feeds the soil." },
    origin: { where: { en: "ICAR-Central Institute for Cotton Research and Indian state university trials" } },
    hosts: ["cotton"],
    adds: { crops: ["greengram", "blackgram", "cowpea"] },
    timing: { kind: "with-sowing" }, graceDays: 7,
    needs: { soils: ["black", "red-sandy", "loam"], drainage: ["normal", "drains-fast"], labour: "medium", capital: "low" },
    layout: { kind: "rows", unit: ["main", "with", "with", "main", "with", "with"], note: { en: "CICR lists 1 row of pulse to 1 row of cotton; a rainfed trial did best with 2 pulse rows between cotton rows 90 cm apart." } },
    changes: { yield: 0, cost: 0, labour: -1, water: 0, risk: 1, extra: 1 },
    numbers: [
      { en: "Rainfed trial (Indian J. Agricultural Sciences, 2004–06): land equivalent ratio above 1 for every intercrop except sesame; two rows of cowpea, green gram or black gram between cotton rows 90 cm apart gave the best cotton-equivalent yield, cowpea the highest LER (1.57)." },
      { en: "CICR Coimbatore, rainfed (2004–05 to 2006–07): black gram 1:1 added 311 kg/ha of grain, with an area-time equivalent ratio of 1.22." },
      { en: "The sources we read do not give how much cotton is lost; groundnut, soybean and sesame intercrops were less profitable than sole cotton in the same rainfed trial." },
    ],
    steps: [
      { when: { en: "At cotton sowing" }, what: { en: "Sow the pulse rows between the cotton rows the same week; choose a yellow-mosaic-resistant variety." } },
      { when: { en: "Weeding" }, what: { en: "Use a herbicide that is safe for both crops, or weed by hand; many cotton herbicides kill pulses." } },
      { when: { en: "At 60–70 days" }, what: { en: "Pick or pull the pulse before the cotton canopy closes." } },
    ],
    risks: [
      { en: "Whitefly breeds on both cotton and green gram, and spreads yellow mosaic to the pulse; scout both crops." },
      { en: "Sprays for cotton bollworms or sucking pests must be allowed on the pulse too, with its waiting period before harvest." },
    ],
    evidence: "india-trials",
    sources: [
      { title: "Raghu Rami Reddy and Shaik Mohammad, Evaluation of cotton-based intercropping under rainfed conditions (Indian J. Agricultural Sciences)", url: "https://epubs.icar.org.in/index.php/IJAgS/article/view/5281", year: 2009 },
      { title: "Sankaranarayanan et al., Grain legume as a doable remunerative intercrop in rainfed cotton (J. Food Legumes)", url: "https://agris.fao.org/search/en/records/65df226463b8185d9caaea29", year: 2011 },
      { title: "ICAR-CICR technical bulletin: intercropping in cotton", url: "https://cicr.org.in/wp-content/uploads/2026/05/Tech-Bulletin-Intercropping.pdf", year: 2026 },
    ],
  },
  {
    id: "sorghum-redgram-strip", kind: "intercrop",
    title: { en: "Sorghum and red gram in strips of 4 rows" },
    gist: { en: "Instead of the usual 2 rows of sorghum to 1 of red gram, sow 4 rows of each side by side. Each crop gets more light and less competition, and a planter can sow both in one pass." },
    origin: { where: { en: "ICAR-Central Research Institute for Dryland Agriculture (CRIDA), Hyderabad, on red (Alfisol) soils" } },
    hosts: ["sorghum"],
    adds: { crops: ["redgram"], other: { en: "Horse gram after the sorghum harvest, as an option" } },
    timing: { kind: "with-sowing" }, graceDays: 7,
    needs: { soils: ["red-sandy", "loam"], drainage: ["normal", "drains-fast"], labour: "low", capital: "low" },
    layout: { kind: "rows", unit: ["main", "main", "main", "main", "with", "with", "with", "with"], note: { en: "4 rows of sorghum : 4 rows of red gram, repeated. The old standard is 2 rows of sorghum : 1 row of red gram." } },
    changes: { yield: 1, cost: 0, labour: 1, water: 0, risk: 1, extra: 1 },
    numbers: [
      { en: "CRIDA trial on semi-arid Alfisols: in the high-rainfall year (2013) 4:4 strips gave 31% more grain than 2:1 intercropping, and water productivity rose from 10.1 to 16.5 kg per hectare per mm." },
      { en: "Same trial: in the deficit-rainfall year (2014) the strips gave no advantage. Expect the gain in good years only." },
      { en: "CRIDA (Indian Farming, 2026): up to 22–43% higher total system yield in high-rainfall years, with a customised planter sowing the strips in one pass." },
    ],
    steps: [
      { when: { en: "At kharif sowing" }, what: { en: "Mark 4-row strips; sow both crops the same day, with a strip planter if your KVK or custom hiring centre has one." } },
      { when: { en: "At sorghum harvest" }, what: { en: "Red gram keeps growing; you can relay or sow horse gram in the sorghum strips (it did equally well both ways). Ratoon sorghum did poorly." } },
    ],
    risks: [{ en: "Red gram pod borer at flowering; scout from 60 days." }],
    evidence: "india-trials",
    sources: [
      { title: "Maruthi, Reddy and Pankaj, Strip cropping as a climate adaptation strategy in semi-arid Alfisols (Indian J. Agricultural Sciences)", url: "https://epubs.icar.org.in/index.php/IJAgS/article/view/74211", year: 2017 },
      { title: "Maruthi et al., Strip cropping: a solution for declining intercropping in India (Indian Farming)", url: "https://epubs.icar.org.in/index.php/IndFarm/article/view/171680", year: 2026 },
    ],
  },
  // ------------------------------------------------------------ garden crops
  {
    id: "chilli-barrier", kind: "border",
    title: { en: "A wall of maize or sorghum around chilli" },
    gist: { en: "Sow 2–3 thick rows of maize or sorghum around the chilli field. The tall wall slows thrips and mites drifting in, and shelters the insects that eat them." },
    origin: { where: { en: "Government of India advisory after the 2021–22 invasive thrips outbreak in Andhra Pradesh, Telangana and Karnataka chilli; trials at UAS Dharwad and in Bangladesh" } },
    hosts: ["chilli"],
    adds: { crops: ["maize", "sorghum", "cowpea"] },
    timing: { kind: "with-sowing" }, graceDays: 7,
    needs: { labour: "low", capital: "low" },
    layout: { kind: "border", note: { en: "2–3 rows of maize or sorghum sown thickly all round. The advisory also gives an intercrop of chilli : maize or sorghum : cowpea at 10:3:1 rows." } },
    changes: { yield: 1, cost: 1, labour: 0, water: 0, risk: 1, extra: 1 },
    numbers: [
      { en: "Government of India (DPPQS) advisory, 2022: border of 2–3 rows of tall crops sown thickly; blue sticky traps at 25–30 per acre. ANGRAU Guntur was on the expert team." },
      { en: "UAS Dharwad (kharif 2010–2012): chilli with tall maize as border and barrier gave 3.95 q/ha of dry chilli against 1.83 q/ha alone, with the fewest thrips and mites. These were small plots with no pest sprays, so expect a much smaller gain on a sprayed field." },
      { en: "Bangladesh (BARI, Bogura, rabi 2021–22): two maize border rows plus two targeted sprays gave the highest yield, 11.90 t/ha, and the least leaf curl." },
    ],
    steps: [
      { when: { en: "At chilli transplanting, or a little before" }, what: { en: "Sow the maize or sorghum border thickly so it is tall when thrips arrive." } },
      { when: { en: "Through the crop" }, what: { en: "Keep bunds free of weeds that host thrips (parthenium, Cleome, wild Solanum); hang blue sticky traps." } },
      { when: { en: "If you must spray" }, what: { en: "Use only a CIB&RC label-claim insecticide for chilli thrips, one product at a time, not a mixture." } },
    ],
    risks: [
      { en: "The border takes water and nutrients from the edge chilli rows." },
      { en: "Maize borders draw fall armyworm; check them too." },
    ],
    evidence: "india-trials",
    sources: [
      { title: "DPPQS: Management strategies for invasive thrips (Thrips parvispinus) in chilli", url: "https://ppqs.gov.in/sites/default/files/adhoc_management_strategies_on_thrips_parvispinus.pdf", year: 2022 },
      { title: "Sujay, Giraddi and Basavana Goud, Border and barrier crops for chilli pests (Madras Agricultural Journal)", url: "https://masujournal.org/store_file/archive/102-7-9-244-247.pdf", year: 2015 },
      { title: "Hossain et al., Border crops in managing the thrips-mite complex in chilli (Bull. Inst. Tropical Agriculture, Kyushu University)", url: "https://www.jstage.jst.go.jp/article/bita/47/0/47_57/_article/-char/en", year: 2024 },
    ],
  },
  // ------------------------------------------------------------ empty fields
  {
    id: "agrivoltaics", kind: "system",
    title: { en: "Solar panels on high frames, crops underneath" },
    gist: { en: "Raise solar panels 2–4 m above the field, sell the power to the grid, and keep growing shade-tolerant crops below. A large, long-term investment, so treat it as a 25-year decision." },
    origin: { where: { en: "Japan (solar sharing, Akira Nagashima, first pilot in Chiba in 2004); pilots in India in Madhya Pradesh and Rajasthan" } },
    hosts: [], forEmptyField: true,
    adds: { other: { en: "A stilt-mounted grid-connected solar plant; leafy vegetables, turmeric or other shade-tolerant crops below" } },
    timing: { kind: "any" },
    needs: { labour: "medium", capital: "high", minAcres: 2, longTerm: true },
    layout: { kind: "canopy", note: { en: "Rows of raised panels with gaps for light and for a tractor; Indian pilots raise them about 10–13 feet." } },
    changes: { yield: -1, cost: -2, labour: 0, water: 1, risk: -1, extra: 2 },
    numbers: [
      { en: "Japan: 3,474 projects permitted by 2020. The rules require panels at least 2 m high and crop yield no more than 20% below the regional average, with a permit renewed every few years." },
      { en: "India: a 2025 Rajya Sabha answer says PM-KUSUM Component A allows ground-mounted grid plants on stilts (agrivoltaics) on farmers' land." },
      { en: "India pilots: a 4.5 MW plant on a 16-acre farm in Sagar, Madhya Pradesh, panels 11–13 ft high; a 600 kW plant near Jaipur retrofitted to about 10 ft. Neither report gives measured crop yields." },
      { en: "An IISD phone survey of 162 solar-pump users (2024): 70 grew some crop under panels; 40% said yields were much higher, 35% a little higher, 25% no change. These are farmers' own reports, not measurements." },
      { en: "Andhra Pradesh: the state's PM-KUSUM work so far is feeder solarisation under Component C (1,162.8 MW in 228 plants, 2026). We found no Component A agrivoltaic plant in the state." },
    ],
    steps: [
      { when: { en: "Before anything else" }, what: { en: "Ask NREDCAP and your DISCOM whether Component A is open in your district and what plant size and tariff apply." } },
      { when: { en: "Before signing" }, what: { en: "Get the power purchase agreement, the bank loan and the panel height written down; plan the crops and tractor gaps first, as the Rajasthan pilot did." } },
    ],
    risks: [
      { en: "Shade lowers the yield of sun-loving crops such as paddy, cotton and chilli; Indian pilots have tested only a few crops." },
      { en: "High cost and slow, complicated installation; the Rajasthan pilot lost power income while it was being rebuilt." },
    ],
    legal: { en: "Selling power needs a long-term agreement with the DISCOM through the state nodal agency. Check with the Revenue department whether the land stays agricultural land once panels go up." },
    evidence: "mixed",
    sources: [
      { title: "Doedt, Tajima and Iida, The socio-technical dynamics of agrivoltaics in Japan (AgriVoltaics World Conference)", url: "https://www.tib-op.org/ojs/index.php/agripv/article/download/990/1157", year: 2024 },
      { title: "Rajya Sabha question on PM-KUSUM Component A (March 2025)", url: "https://rsdebate.nic.in/bitstream/123456789/759253/1/PQ_267_18032025_U2064_p438_p438.pdf", year: 2025 },
      { title: "NITI Aayog Frontier Tech: agrivoltaics farm in Madhya Pradesh", url: "https://frontiertech.niti.gov.in/story/anand-jain-madhya-pradesh-agrivoltaics-farm-powering-indias-farms-without-taking-away-farmland/" },
      { title: "NextBillion: lessons from Rajasthan's first farmer-owned agri-PV pilot (ICRIER)", url: "https://nextbillion.net/can-india-transition-to-solar-without-leaving-farmers-behind-lessons-from-rajasthans-first-farmer-owned-agri-pv-pilot/", year: 2026 },
      { title: "IISD: Micro-agrivoltaics, hiding in plain sight", url: "https://www.iisd.org/articles/insight/micro-agrivoltaics-hiding-plain-sight" },
      { title: "The Hans India: State speeds up PM-KUSUM solarisation", url: "https://www.thehansindia.com/news/cities/vijayawada/state-speeds-up-pm-kusum-solarisation-1119342", year: 2026 },
    ],
  },
];
