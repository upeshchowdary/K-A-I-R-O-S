# F06 practice library: review sheet (December 2026)

For the owner or an agronomist. 30 practices and 90 sources, collected on 24 December 2026 by an AI agent. A second AI agent compared the lines with the saved texts the same day and corrected them. **No agronomist has checked anything here.** The site says so on every page.

How to use it: read each line, open the source if in doubt, and write **yes**, **no** or a correction in the last column. A "no" on an answer or a "not when" line should take the card off the site until it is corrected (`frontend/data/knowledge/*.json`).

What the agent could and could not do:

- 49 sources were opened in full and 41 only as a summary (abstract). Numbers come from the text that was read. "Opened in full" means the text was available and searched for the facts used, not that every page was studied.
- 227 of 487 lines are marked "general farm practice, no source". They carry no figures. They are common advice written by the agent. **Please look at these most closely.**
- The five steps of proof: many trials together, field trials, compared on farms, expert advice only, farmers' reports. The written criteria are on the Knowledge page under "How we judge the proof".
- Pesticide names and amounts are left out on purpose. Fertiliser amounts appear on three cards only (zinc, groundnut gypsum, gypsum for alkali soil), with their place. The pulse spray card names the strengths the trials used (2% DAP, 1 to 2% urea) and sends the farmer to the extension office for the mixing.

## Look here first

| Point | Why |
|---|---|
| Wetting and drying (`kn-awd-irrigation`) | The AP guide says let the water fall to 15 cm. The Telangana trial lost 13 to 21% of the yield at that depth, so the card says 5 to 10 cm. The Grow page still says 15 cm. |
| Nano urea (`kn-nano-urea`) | The AP trial at Maruteru found half the nitrogen plus nano urea not clearly below the full amount, but half the nitrogen without it did as well. Its text and its table give different yields. The Punjab result was read in a news report only. |
| Spray on pulses (`kn-pulse-foliar`) | In the AP trial at Naira, DAP helped and urea did not clearly. One season, two repeats, read in the authors' manuscript. |
| Soil testing (`kn-soil-test`) | The one large trial has several drafts that disagree. The card follows the 2019 report and the September 2022 draft. |
| Dhaincha (`kn-green-manure`) | Three trials disagree on how much urea it replaces. None is from AP. |
| Natural farming (`kn-natural-farming`) | The trials were run with the state body that promotes the method, and lasted three seasons. |
| Zinc (`kn-zinc-paddy`) | The AP field trials were run by a fertiliser company and give no yield figures. The pooled study was read in its authors' magazine account, not in the paper. |
| Pink bollworm (`kn-pink-bollworm`) | The pheromone rope demonstration used ropes from the company that sells them. |
| Blight-resistant Samba Mahsuri | The farm result is a report by the breeders. No count of fields was given. |
| Groundnut and banana | Four steps were tested together in Anantapur. Banana trials are from Bihar and Chhattisgarh. |

## Let the paddy field dry a little between irrigations

`kn-awd-irrigation` · works · proof: Many trials together · tested: in AP

| Part | Claim | Source | Correct? (yes / no) |
|---|---|---|---|
| Answer | It saves about a fifth of the water. The yield holds if you irrigate again before the field gets too dry and keep it wet at flowering. Dried too far, the crop loses yield. | [carrijo-2017](https://doi.org/10.1016/j.fcr.2016.12.002), [awd-telangana](https://epubs.icar.org.in/index.php/IndFarm/article/download/105779/41453/274019), [awd-ap-brief](https://www.nibio.no/en/projects/climaadapt/technical-briefs/_/attachment/inline/89cf553b-6cd4-4235-871d-1fa499f41129:a1f11777f5dfe8add4e297b5197576918002f05b/IWMI%20Book%20Final_AWD.PDF) |  |
| Why this strength | One study pooled 528 side-by-side comparisons from 56 trials, and field measurements in Guntur point the same way. | [carrijo-2017](https://doi.org/10.1016/j.fcr.2016.12.002), [deelstra-2018](https://doi.org/10.1017/S0021859618000655) |  |
| Tested | Measured in Guntur and Nalgonda, and tried in 367 farmers' fields across 11 districts of Telangana. | [deelstra-2018](https://doi.org/10.1017/S0021859618000655), [awd-telangana](https://epubs.icar.org.in/index.php/IndFarm/article/download/105779/41453/274019) |  |
| Found | Mild drying (water no deeper than 15 cm below the surface) used 23.4% less water, and in most conditions the yield was not clearly lower. Hard drying cut yield by 22.6%. With mild and hard drying counted together, yield was 5.4% lower. [56 studies, 528 comparisons; World; Published 2017] | [carrijo-2017](https://doi.org/10.1016/j.fcr.2016.12.002) |  |
| Found | With 5 cm of water each time, irrigating again when the water was 5 to 10 cm down saved 26.6 to 35.0% of the water and gave 7.1 to 7.2 tonnes a hectare, against 7.6 with water always standing. Waiting until it was 15 cm down gave only 6.0 to 6.6 tonnes. [State university trial; the method was then tried in 367 farmers' fields; Telangana; Published 2020] | [awd-telangana](https://epubs.icar.org.in/index.php/IndFarm/article/download/105779/41453/274019) |  |
| Found | Three water-saving methods, this one among them, gave 5.72 to 6.11 tonnes a hectare against 4.71 in ordinary paddy, with 991 to 1,494 mm of water against 2,242 mm. [Farm measurements, methods compared; Guntur (AP) and Nalgonda (Telangana); Published 2018] | [deelstra-2018](https://doi.org/10.1017/S0021859618000655) |  |
| Step | Before planting: Level the field and mend the bunds. Push a tube with holes into the soil so you can see the water below the surface. | [awd-ap-brief](https://www.nibio.no/en/projects/climaadapt/technical-briefs/_/attachment/inline/89cf553b-6cd4-4235-871d-1fa499f41129:a1f11777f5dfe8add4e297b5197576918002f05b/IWMI%20Book%20Final_AWD.PDF), [awd-telangana](https://epubs.icar.org.in/index.php/IndFarm/article/download/105779/41453/274019) |  |
| Step | First weeks after transplanting: Keep water standing for the first 10 days, or 2 to 3 weeks if there are many weeds. | [awd-ap-brief](https://www.nibio.no/en/projects/climaadapt/technical-briefs/_/attachment/inline/89cf553b-6cd4-4235-871d-1fa499f41129:a1f11777f5dfe8add4e297b5197576918002f05b/IWMI%20Book%20Final_AWD.PDF) |  |
| Step | Then: Irrigate to about 5 cm. Irrigate again when the water in the tube is 5 to 10 cm below the soil. The AP guide allows 15 cm, but in the Telangana trial that cost 13 to 21% of the yield. | [awd-ap-brief](https://www.nibio.no/en/projects/climaadapt/technical-briefs/_/attachment/inline/89cf553b-6cd4-4235-871d-1fa499f41129:a1f11777f5dfe8add4e297b5197576918002f05b/IWMI%20Book%20Final_AWD.PDF), [awd-telangana](https://epubs.icar.org.in/index.php/IndFarm/article/download/105779/41453/274019) |  |
| Step | One week before to one week after flowering: Keep 5 cm of water standing. Do not let the field dry now. | [awd-ap-brief](https://www.nibio.no/en/projects/climaadapt/technical-briefs/_/attachment/inline/89cf553b-6cd4-4235-871d-1fa499f41129:a1f11777f5dfe8add4e297b5197576918002f05b/IWMI%20Book%20Final_AWD.PDF) |  |
| Step | Grain filling: Go back to drying between irrigations. | [awd-ap-brief](https://www.nibio.no/en/projects/climaadapt/technical-briefs/_/attachment/inline/89cf553b-6cd4-4235-871d-1fa499f41129:a1f11777f5dfe8add4e297b5197576918002f05b/IWMI%20Book%20Final_AWD.PDF) |  |
| Not when | Do not dry the field at flowering. The yield loss can be severe. | [awd-ap-brief](https://www.nibio.no/en/projects/climaadapt/technical-briefs/_/attachment/inline/89cf553b-6cd4-4235-871d-1fa499f41129:a1f11777f5dfe8add4e297b5197576918002f05b/IWMI%20Book%20Final_AWD.PDF) |  |
| Not when | Do not start it if you cannot get water when the tube says so. The Telangana guide advises against it at the tail end of a canal and on rain-fed fields. | [awd-telangana](https://epubs.icar.org.in/index.php/IndFarm/article/download/105779/41453/274019) |  |
| Not when | The same guide advises against it on light, sandy soil and in fields with a history of blast disease. | [awd-telangana](https://epubs.icar.org.in/index.php/IndFarm/article/download/105779/41453/274019) |  |
| Risk | Losses were largest on soils with a pH of 7 or more, on soils low in organic matter, and when the field was dried all season long. | [carrijo-2017](https://doi.org/10.1016/j.fcr.2016.12.002) |  |
| Risk | Weeds grow faster when no water stands on the field. | [awd-telangana](https://epubs.icar.org.in/index.php/IndFarm/article/download/105779/41453/274019) |  |
| Sign | You irrigate fewer times, and the leaves do not roll at midday. | general farm practice, no source |  |
| Cost | One plastic tube and your time to look at it. On a flat-rate electricity or canal charge the saving is water, not money. | general farm practice, no source |  |
| Not known | The Guntur figure is for three methods together, not for this one alone. What it gives on an ordinary canal turn was not measured in what we read. | [deelstra-2018](https://doi.org/10.1017/S0021859618000655) |  |

## Sow paddy directly instead of transplanting

`kn-direct-seeding` · works in some conditions · proof: Many trials together · tested: in AP

| Part | Claim | Source | Correct? (yes / no) |
|---|---|---|---|
| Answer | It saves labour and water, but the yield matches transplanting only where weeds and water are well managed. | [xu-2019](https://doi.org/10.3390/agronomy9110767), [chaudhary-2022](https://doi.org/10.1007/s43615-022-00173-x) |  |
| Why this strength | Two studies that each pooled many trials disagree on the yield: one found 12% less on average, the other 1.3 to 4.7% more for sowing on wet puddled soil. | [xu-2019](https://doi.org/10.3390/agronomy9110767), [chakraborty-2017](https://doi.org/10.1038/s41598-017-09742-9) |  |
| Tested | Compared in Guntur district under the Nagarjuna Sagar canal. | [aerr-nsp](https://epubs.icar.org.in/index.php/AERR/article/view/140984), [deelstra-2018](https://doi.org/10.1017/S0021859618000655) |  |
| Found | Direct-seeded paddy yielded 12% less on average. The gap ranged from 2 to 42% and depended mostly on weeds, water and weather. [Many trials pooled; World; Published 2019] | [xu-2019](https://doi.org/10.3390/agronomy9110767) |  |
| Found | Sowing on wet, puddled soil yielded 1.3 to 4.7% more, used 15% less water and cost 2.4 to 8.8% less. [323 research-station and 9 farm studies; World; Published 2017] | [chakraborty-2017](https://doi.org/10.1038/s41598-017-09742-9) |  |
| Found | Direct seeding cut the cost of cultivation by about ₹11,000 a hectare (about ₹4,500 an acre). [Farmer survey; Guntur (AP) and Nalgonda (Telangana); Published 2019] | [aerr-nsp](https://epubs.icar.org.in/index.php/AERR/article/view/140984) |  |
| Step | Before sowing: Choose a level field with few weeds. Let the first weeds sprout and destroy them before you sow. | [chaudhary-2022](https://doi.org/10.1007/s43615-022-00173-x) |  |
| Step | Sowing: Use tested seed. On puddled soil, sow sprouted seed in lines with a drum seeder so that a weeder can pass. | general farm practice, no source |  |
| Step | First month: Weed early and more than once. Weeds and water made the biggest difference to the yield. | [xu-2019](https://doi.org/10.3390/agronomy9110767) |  |
| Not when | Do not try it first on a field full of weedy rice. | general farm practice, no source |  |
| Not when | Do not sow just before heavy rain is forecast: the seed floats or rots. | general farm practice, no source |  |
| Risk | More weeds, weedy rice, lodging, and shortages of nitrogen and micronutrients are the known problems. | [chaudhary-2022](https://doi.org/10.1007/s43615-022-00173-x) |  |
| Sign | Even lines with few gaps two weeks after sowing, and rows you can still see at one month. | general farm practice, no source |  |
| Cost | You save the nursery and transplanting labour, and spend part of it on weeding. | general farm practice, no source |  |
| Not known | We found no long comparison from the Krishna or Godavari delta on heavy clay. | general farm practice, no source |  |

## Give urea in parts, by the colour of the leaf

`kn-split-nitrogen` · works · proof: Field trials · tested: in similar places

| Part | Claim | Source | Correct? (yes / no) |
|---|---|---|---|
| Answer | Yes. Urea given in parts, when the leaves turn pale, gave the same or a little more grain in the trials, often from less urea. | [lcc-nadia-2004](https://pmc.ncbi.nlm.nih.gov/articles/PMC5956355/), [lcc-bangladesh-2005](https://doi.org/10.2134/agronj2004.0206), [lcc-assam-2026](https://doi.org/10.5958/2349-4433.2026.00015.4) |  |
| Why this strength | Trials in farmers' fields in West Bengal, Bangladesh and Assam tested the leaf colour chart. A larger study pooled 61 papers, but it tested fertiliser fitted to the whole field, not the chart alone. | [lcc-nadia-2004](https://pmc.ncbi.nlm.nih.gov/articles/PMC5956355/), [lcc-bangladesh-2005](https://doi.org/10.2134/agronj2004.0206), [lcc-assam-2026](https://doi.org/10.5958/2349-4433.2026.00015.4), [ssnm-2021](https://pmc.ncbi.nlm.nih.gov/articles/PMC8429639/) |  |
| Tested | Farmers' fields in eastern India and Bangladesh. We did not find a published trial from Andhra Pradesh. | [lcc-nadia-2004](https://pmc.ncbi.nlm.nih.gov/articles/PMC5956355/), [lcc-assam-2026](https://doi.org/10.5958/2349-4433.2026.00015.4), [lcc-bangladesh-2005](https://doi.org/10.2134/agronj2004.0206) |  |
| Found | With the chart, 20 to 42.5 kg less nitrogen a hectare gave the same yield as 150 kg given in three fixed parts. [One trial in a farmer's field, 2 seasons; Nadia, West Bengal; Kharif 2001-02 and 2002-03] | [lcc-nadia-2004](https://pmc.ncbi.nlm.nih.gov/articles/PMC5956355/) |  |
| Found | Using the chart and changing nothing else raised yield by 0.1 to 0.7 tonnes a hectare. [8 to 36 farmers a season, 6 seasons; South-western Bangladesh; Published 2005] | [lcc-bangladesh-2005](https://doi.org/10.2134/agronj2004.0206) |  |
| Found | Urea given by the chart yielded 10.16% more with 11.25% less nitrogen. Those plots also got biofertiliser and rock phosphate, so not all of the gain is from the chart. [One trial in a farmer's field; Nalbari, Assam; Kharif 2021] | [lcc-assam-2026](https://doi.org/10.5958/2349-4433.2026.00015.4) |  |
| Found | Fertiliser matched to the field gave 0.6 tonnes a hectare more grain (rice, wheat and maize together) with 10% less nitrogen. [61 papers, 11 countries; Asia and Africa; Published 2021] | [ssnm-2021](https://pmc.ncbi.nlm.nih.gov/articles/PMC8429639/) |  |
| Step | Before planting: Take the total amount from your soil test or the local extension office, and plan to give it in three or more parts. | general farm practice, no source |  |
| Step | Tillering to panicle start: About once a week, hold the leaf colour chart beside the youngest fully open leaf of several plants, in shade. | general farm practice, no source |  |
| Step | If most leaves are paler than the chart line for your variety: Give the next part of the urea. If they are as dark as the line, wait and look again. | general farm practice, no source |  |
| Step | On the day: Spread it when no water stands on the field, just before you irrigate. | [awd-ap-brief](https://www.nibio.no/en/projects/climaadapt/technical-briefs/_/attachment/inline/89cf553b-6cd4-4235-871d-1fa499f41129:a1f11777f5dfe8add4e297b5197576918002f05b/IWMI%20Book%20Final_AWD.PDF) |  |
| Not when | Do not spread urea just before heavy rain. The water carries it away. | general farm practice, no source |  |
| Not when | Do not give more urea because a neighbour's field looks greener. Dark, soft leaves invite pests and lodging. | general farm practice, no source |  |
| Not when | Do not read yellow leaves as hunger for urea before you rule out zinc shortage, disease or standing water. | general farm practice, no source |  |
| Risk | The right colour line differs by variety. Ask the extension office which line is used for yours. | general farm practice, no source |  |
| Sign | Leaves stay an even mid-green, neither pale nor very dark. | general farm practice, no source |  |
| Cost | The chart is a cheap plastic strip. The work is walking the field each week. | general farm practice, no source |  |
| Not known | How much it saves on a small tenant field, where urea is often spread in one go to save labour. | general farm practice, no source |  |

## Give zinc where the soil is short of it

`kn-zinc-paddy` · works · proof: Many trials together · tested: in AP

| Part | Claim | Source | Correct? (yes / no) |
|---|---|---|---|
| Answer | Yes, on soils short of zinc. A fertiliser company's tests found many paddy soils in Andhra Pradesh short of it, but only a soil test tells you about yours. | [zn-irri-2026](https://ricetoday.irri.org/better-genes-better-fertilizer-closing-the-gap-on-rices-hidden-hunger-problem/), [zn-ap-2011](https://www.fertilizer.org/wp-content/uploads/2023/01/2011_zinccrops2011_nagendra_rao.pdf) |  |
| Why this strength | A 2026 study pooled 245 studies from 34 countries. We read its authors' own account in a magazine, not the paper. Trials in farmers' fields in AP also gained, but a fertiliser company ran them. | [zn-irri-2026](https://ricetoday.irri.org/better-genes-better-fertilizer-closing-the-gap-on-rices-hidden-hunger-problem/), [zn-ap-2011](https://www.fertilizer.org/wp-content/uploads/2023/01/2011_zinccrops2011_nagendra_rao.pdf) |  |
| Tested | Farmers' fields in three regions of Andhra Pradesh in 2008-09, and a trial at Bapatla in kharif 2023. | [zn-ap-2011](https://www.fertilizer.org/wp-content/uploads/2023/01/2011_zinccrops2011_nagendra_rao.pdf), [zn-bapatla-2023](https://epubs.icar.org.in/index.php/TJRA/article/view/178924) |  |
| Found | Zinc with the usual fertiliser raised grain yield by 17% on average, most on soils already known to be short of zinc. [245 studies, 34 countries; World; Published 2026] | [zn-irri-2026](https://ricetoday.irri.org/better-genes-better-fertilizer-closing-the-gap-on-rices-hidden-hunger-problem/) |  |
| Found | Yields rose at all locations when zinc was added. The authors worked for a fertiliser company, and the short paper gives no yield figures. [Plots with and without zinc in farmers' fields; Three regions of Andhra Pradesh; 2008-09] | [zn-ap-2011](https://www.fertilizer.org/wp-content/uploads/2023/01/2011_zinccrops2011_nagendra_rao.pdf) |  |
| Found | Coloured rice sprayed with zinc two or three times did better than rice given none. [One trial, 3 repeats; Agricultural College, Bapatla; Kharif 2023] | [zn-bapatla-2023](https://epubs.icar.org.in/index.php/TJRA/article/view/178924) |  |
| Step | Before planting: Test the soil. High pH and paddy after paddy for years make zinc shortage more likely. | [zn-iiwm-2023](https://epubs.icar.org.in/index.php/IndFarm/article/download/134181/50124/361727) |  |
| Step | Last puddling: If the test shows a shortage, put zinc sulphate in the soil. | [zn-iiwm-2023](https://epubs.icar.org.in/index.php/IndFarm/article/download/134181/50124/361727) |  |
| Step | 2 to 3 weeks after transplanting: Look at the second or third leaf from the top for brown blotches and streaks. | [zn-iiwm-2023](https://epubs.icar.org.in/index.php/IndFarm/article/download/134181/50124/361727) |  |
| Step | If you see them: Show the leaves to the extension office. They can tell you if a zinc spray will help the standing crop. | [zn-iiwm-2023](https://epubs.icar.org.in/index.php/IndFarm/article/download/134181/50124/361727) |  |
| Amount | For soils short of zinc the institute lists 12.5 to 25 kg of zinc sulphate heptahydrate a hectare (about 5 to 10 kg an acre) in the soil. The higher amount is for soils that are very short. ICAR-Indian Institute of Water Management, Bhubaneswar, 2023. Not an AP figure: use the amount on your own soil test. | [zn-iiwm-2023](https://epubs.icar.org.in/index.php/IndFarm/article/download/134181/50124/361727) |  |
| Not when | Do not add zinc every season without a soil test. The larger soil dose leaves zinc behind for the next crop. | [zn-iiwm-2023](https://epubs.icar.org.in/index.php/IndFarm/article/download/134181/50124/361727) |  |
| Not when | Do not mix zinc sulphate with phosphate fertiliser. They bind each other. Give them on different days. | general farm practice, no source |  |
| Risk | Very high phosphate use lowers the zinc the crop takes up. | [zn-irri-2026](https://ricetoday.irri.org/better-genes-better-fertilizer-closing-the-gap-on-rices-hidden-hunger-problem/) |  |
| Sign | New leaves come out clean and green, and stunted patches catch up. | general farm practice, no source |  |
| Cost | The amount per acre is small, and you may not need it every season. | general farm practice, no source |  |
| Not known | How much more grain AP farmers got: the company trials give no figures. | [zn-ap-2011](https://www.fertilizer.org/wp-content/uploads/2023/01/2011_zinccrops2011_nagendra_rao.pdf) |  |

## Claim: spray paddy early to keep insects away

`kn-early-spray` · claim the proof does not support · proof: Field trials · tested: far away

| Part | Claim | Source | Correct? (yes / no) |
|---|---|---|---|
| Answer | The proof goes the other way. Sprays against leaf damage in the first 40 days rarely save yield, and they can bring more hoppers later. This does not cover a bad attack of stem borer, gall midge or hoppers. | [heong-irri](https://ricetoday.irri.org/fear-and-loathing-drive-needless-insecticide-use/), [settle-1996](https://doi.org/10.2307/2265694) |  |
| Why this strength | Field experiments in Indonesia and Bangladesh agree with a farmer campaign in Vietnam, told by the scientist who ran it. None was in Andhra Pradesh. | [settle-1996](https://doi.org/10.2307/2265694), [ali-2017](https://doi.org/10.3389/fenvs.2017.00016), [heong-irri](https://ricetoday.irri.org/fear-and-loathing-drive-needless-insecticide-use/) |  |
| Tested | Java, Bangladesh, Vietnam and the Philippines, in warm, wet paddy. | [settle-1996](https://doi.org/10.2307/2265694), [ali-2017](https://doi.org/10.3389/fenvs.2017.00016), [heong-irri](https://ricetoday.irri.org/fear-and-loathing-drive-needless-insecticide-use/) |  |
| Found | Young paddy can lose 40% of its leaves without losing grain, more than leaf-eating worms usually take. [Review by a rice insect scientist; Asia; Published 2004] | [heong-irri](https://ricetoday.irri.org/fear-and-loathing-drive-needless-insecticide-use/) |  |
| Found | Plots sprayed only when pests crossed the limit yielded as much as plots sprayed by calendar, with about 75% less insecticide. Pests stayed below the limit in nearly every season, so this does not show what happens in a bad pest year. [Two places, 3 rice seasons a year, 2 years; Rangpur and Barisal, Bangladesh; 2014-2015] | [ali-2017](https://doi.org/10.3389/fenvs.2017.00016) |  |
| Found | Early sprays killed spiders and other hunters, and pests came back in larger numbers later in the season. [Field experiments; Java, Indonesia; Published 1996] | [settle-1996](https://doi.org/10.2307/2265694) |  |
| Step | First 40 days: Do not spray for leaf damage alone. The plant grows new leaves. | [heong-irri](https://ricetoday.irri.org/fear-and-loathing-drive-needless-insecticide-use/) |  |
| Step | Every week: Walk across the field and stop in many places: part the plants and check the base for hoppers, dead hearts and spiders. | general farm practice, no source |  |
| Step | 30 to 50 days after transplanting: Watch most closely for dead hearts from stem borer, and again for white ears at 80 to 100 days. | [ysb-mandya](https://doi.org/10.56093/ijas.v94i9.147332) |  |
| Step | If numbers are high: Show the plants to the extension officer, who knows the current limit for spraying and which product is allowed. | general farm practice, no source |  |
| Not when | This is not a reason to ignore stem borer, gall midge or brown planthopper. If you see many dead hearts, silver shoots, or hoppers at the base of the plants, get advice the same day. | general farm practice, no source |  |
| Risk | In a screenhouse test, spraying two or more times took away the extra protection of a hopper-resistant variety, and one product left more hoppers on it. | [horgan-2022](https://pmc.ncbi.nlm.nih.gov/articles/PMC8880585/) |  |
| Sign | Spiders and dragonflies in the field, and fewer sprays by harvest with the same yield as before. | general farm practice, no source |  |
| Cost | It costs less than spraying. You spend an hour a week looking. | general farm practice, no source |  |
| Not known | We found no published trial of leaving out early sprays in the Krishna or Godavari delta. | general farm practice, no source |  |

## Grow a blight-resistant Samba Mahsuri

`kn-blight-resistant` · works · proof: Expert advice only · tested: in AP

| Part | Claim | Source | Correct? (yes / no) |
|---|---|---|---|
| Answer | Improved Samba Mahsuri was bred from BPT 5204 to stand up to bacterial blight and keep the same fine grain. Its breeders say no spray controls this disease well. | [ism-ccmb](https://blog.mygov.in/csir-ccmbs-development-and-commercialization-of-improved-samba-mahsuri-rice/) |  |
| Why this strength | The institutes that bred it vouch for it. Their report on farmers' fields gives no count, and we read no trial that set its yield beside BPT 5204 on farms. | [ism-ccmb](https://blog.mygov.in/csir-ccmbs-development-and-commercialization-of-improved-samba-mahsuri-rice/) |  |
| Tested | Grown by farmers in East Godavari and tested at the rice institute in Hyderabad. | [ism-ccmb](https://blog.mygov.in/csir-ccmbs-development-and-commercialization-of-improved-samba-mahsuri-rice/) |  |
| Found | After Cyclone Hudhud, fields of Improved Samba Mahsuri came through a severe blight outbreak while ordinary Samba Mahsuri was badly hit. [Report by the breeders; fields not counted; East Godavari, AP; November 2014] | [ism-ccmb](https://blog.mygov.in/csir-ccmbs-development-and-commercialization-of-improved-samba-mahsuri-rice/) |  |
| Found | Bacterial blight can take up to 50% of the yield of Samba Mahsuri. [Statement by the breeders; South India; Published 2017] | [ism-ccmb](https://blog.mygov.in/csir-ccmbs-development-and-commercialization-of-improved-samba-mahsuri-rice/) |  |
| Found | DRR Dhan 58, a sister variety that stands salt as a seedling, yielded 24% more than Improved Samba Mahsuri on salty coastal land. [Trials at several places, by the breeders; Coastal salty sites in India; 2019 and 2020] | [ism-saltol](https://doi.org/10.1186/s12284-022-00591-3) |  |
| Step | Before the season: Ask for certified seed of Improved Samba Mahsuri from a government or university outlet, with a bill. | general farm practice, no source |  |
| Step | On coastal salty land: Ask about DRR Dhan 58, nearly the same variety but able to stand salt as a seedling. | [ism-saltol](https://doi.org/10.1186/s12284-022-00591-3) |  |
| Step | In the season: Do not push the crop with extra urea, and do not let water flow from a sick field into a healthy one. | general farm practice, no source |  |
| Step | If leaf tips dry in wavy yellow-white stripes: Show them to the extension officer before you buy any spray. | general farm practice, no source |  |
| Not when | Do not pay for a spray that promises to cure blight without asking the extension officer. | general farm practice, no source |  |
| Risk | The blight germ changes over time and can overcome resistance genes, so breeders keep adding new ones. | [ism-xa38](https://doi.org/10.1371/journal.pone.0198260) |  |
| Risk | Ordinary Improved Samba Mahsuri is very sensitive to salt as a seedling. | [ism-saltol](https://doi.org/10.1186/s12284-022-00591-3) |  |
| Sign | Your field stays green after wind and rain when BPT 5204 around it dries from the tips. | general farm practice, no source |  |
| Cost | You pay for seed once. Fine-grain seed can be saved for the next season. | general farm practice, no source |  |
| Not known | We found no independent farm trial from AP that measured its yield against BPT 5204, with and without blight. | general farm practice, no source |  |

## Keep the paddy straw instead of burning it

`kn-straw` · works in some conditions · proof: Field trials · tested: in similar places

| Part | Claim | Source | Correct? (yes / no) |
|---|---|---|---|
| Answer | Burning throws away plant food and dirties the air. Ploughed-in straw does not raise the yield quickly, and the yield may fall if you cut fertiliser too far. | [straw-five-sites](https://doi.org/10.3389/fsoil.2025.1649105), [straw-nw-2020](https://doi.org/10.3389/fsufs.2020.532704) |  |
| Why this strength | One trial ran at five places in India for two years and another since 2010 in the north-west. Yields were mostly equal, not higher. | [straw-five-sites](https://doi.org/10.3389/fsoil.2025.1649105), [straw-nw-2020](https://doi.org/10.3389/fsufs.2020.532704) |  |
| Tested | Karaikal, on the Tamil Nadu coast, is the nearest test place to Andhra Pradesh. | [straw-five-sites](https://doi.org/10.3389/fsoil.2025.1649105) |  |
| Found | Replacing a quarter of the fertiliser with straw and a decomposer gave about the same yield as full fertiliser. Replacing half cut yield by 10 to 28% at most places. At Karaikal, on the Tamil Nadu coast, replacing half made no clear difference. [One trial, 5 places, 2 years; Five regions of India; 2023-2024] | [straw-five-sites](https://doi.org/10.3389/fsoil.2025.1649105) |  |
| Found | Straw put into the soil did not raise yield by itself, but it built up soil carbon. [One long trial, from 2010; North-western India; Published 2020] | [straw-nw-2020](https://doi.org/10.3389/fsufs.2020.532704) |  |
| Found | Burning a tonne of straw loses about 90% of its nitrogen and 20 to 25% of its potassium. [Figure quoted in the trial paper; India; Published 2025] | [straw-five-sites](https://doi.org/10.3389/fsoil.2025.1649105) |  |
| Step | At harvest: Ask the combine driver to spread the straw evenly, not leave it in rows. | general farm practice, no source |  |
| Step | Best use first: Feed it, sell it, or use it as mulch in vegetables, chilli or turmeric. | general farm practice, no source |  |
| Step | If you plough it in: Do it early on moist soil, several weeks before the next crop, so it rots first. | general farm practice, no source |  |
| Step | Next crop: Keep giving the usual fertiliser for the first seasons. Cut only what a soil test allows. | general farm practice, no source |  |
| Not when | Do not plough in fresh straw just before transplanting. It ties up nitrogen while it rots, and the young crop goes short. | [straw-nw-2020](https://doi.org/10.3389/fsufs.2020.532704) |  |
| Not when | Do not return straw from a field with heavy disease. Take it off the field. | general farm practice, no source |  |
| Risk | It needs labour or a machine at the busiest time. | [straw-irri-2019](https://doi.org/10.1007/978-3-030-32373-8_8) |  |
| Sign | Darker, softer soil after a few years. Do not expect a jump in the first season. | general farm practice, no source |  |
| Cost | Machine hire or labour to spread and plough it in, unless it is sold or fed. | general farm practice, no source |  |
| Not known | How fast straw rots in the short gap between kharif and rabi in the delta was not measured in what we read. | general farm practice, no source |  |

## Grow dhaincha before paddy and plough it in

`kn-green-manure` · works · proof: Field trials · tested: in similar places

| Part | Claim | Source | Correct? (yes / no) |
|---|---|---|---|
| Answer | Yes. Paddy after dhaincha needs less urea for the same yield. How much less depends on your field, so cut a little at a time. | [gm-cuttack-1994](https://doi.org/10.1017/S0021859600067289), [gm-lateritic](https://agris.fao.org/search/es/records/6472418453aa8c8963037810) |  |
| Why this strength | Three field trials in India agree that it feeds the paddy. They differ on how much urea it replaces. We did not find a study that pools many trials. | [gm-cuttack-1994](https://doi.org/10.1017/S0021859600067289), [gm-lateritic](https://agris.fao.org/search/es/records/6472418453aa8c8963037810), [gm-legumes-2025](https://doi.org/10.3389/fsufs.2025.1535162) |  |
| Tested | Cuttack, near the Odisha coast, is the nearest place. We found no trial from Andhra Pradesh with yields we could read. | [gm-cuttack-1994](https://doi.org/10.1017/S0021859600067289) |  |
| Found | Ploughing in dhaincha did as much for the paddy yield as 40 kg of nitrogen a hectare from urea. [One trial, 2 seasons; Cuttack, Odisha, in fields with up to 50 cm of water; 1990 and 1991] | [gm-cuttack-1994](https://doi.org/10.1017/S0021859600067289) |  |
| Found | Dhaincha with 50 to 75% of the usual fertiliser yielded the same as full fertiliser, and saved 50 to 57 kg of nitrogen a hectare. [One trial, two crop cycles; Acid red soil; the summary does not name the place; Published 1997] | [gm-lateritic](https://agris.fao.org/search/es/records/6472418453aa8c8963037810) |  |
| Found | The team put the saving in fertiliser at 20 to 25%, but it did not measure the saving exactly. The plot that matched full fertiliser had also been given farmyard manure. [One trial, 2 years, 3 repeats; Navsari, Gujarat; 2021-2022] | [gm-legumes-2025](https://doi.org/10.3389/fsufs.2025.1535162) |  |
| Step | With the first summer rain or spare canal water: Broadcast the seed on lightly ploughed soil. | general farm practice, no source |  |
| Step | At 7 to 8 weeks, as it starts to flower: Flatten it and plough it in with standing water, while the stems are still soft. | [gm-cuttack-1994](https://doi.org/10.1017/S0021859600067289), [gm-legumes-2025](https://doi.org/10.3389/fsufs.2025.1535162) |  |
| Step | Then: Let it rot before you transplant. The Gujarat trial gave it a month. Cut the first urea only a little and watch the leaf colour. | [gm-legumes-2025](https://doi.org/10.3389/fsufs.2025.1535162) |  |
| Not when | Do not grow it if there is no water to rot it in the soil, or if it delays the paddy past its planting time. | general farm practice, no source |  |
| Not when | Do not let it get woody. Old stems rot slowly and block the plough. | general farm practice, no source |  |
| Risk | The seed can be hard to find just before the season. Book it early. | general farm practice, no source |  |
| Sign | The paddy is as green as usual with less urea. | general farm practice, no source |  |
| Cost | Seed and one extra ploughing. | general farm practice, no source |  |
| Not known | The saving on heavy delta clay, where the gap before kharif is short. | general farm practice, no source |  |

## Before and after a cyclone or heavy rain

`kn-cyclone-care` · works · proof: Expert advice only · tested: in AP

| Part | Claim | Source | Correct? (yes / no) |
|---|---|---|---|
| Answer | Harvest what is ripe before the rain and open the drains. This is the official advice. No trial has measured how much it saves. | [imd-montha](https://mausam.imd.gov.in/imd_latest/contents/agromet/states/Andhra_Pradesh/Chapter3.pdf) |  |
| Why this strength | It rests on weather-service advice and one farmer's account. We found no trial with a comparison. | [imd-montha](https://mausam.imd.gov.in/imd_latest/contents/agromet/states/Andhra_Pradesh/Chapter3.pdf) |  |
| Tested | Used in Andhra Pradesh during Cyclone Montha. | [imd-montha](https://mausam.imd.gov.in/imd_latest/contents/agromet/states/Andhra_Pradesh/Chapter3.pdf) |  |
| Found | A paddy farmer who harvested before the rain, on the district advisory, got his crop in safely. He drained his other crops and kept out of the field during the cyclone. [One farmer's report; Alluri Sitharama Raju district, AP; Cyclone Montha, 2025] | [imd-montha](https://mausam.imd.gov.in/imd_latest/contents/agromet/states/Andhra_Pradesh/Chapter3.pdf) |  |
| Found | Cyclone Michaung hit when about half of the paddy in the coastal districts was still not harvested. An early guess put the loss at 2 to 2.5 million tonnes. [Estimate by an ANGRAU scientist in the days after; Coastal Andhra Pradesh; December 2023] | [dte-michaung](https://www.downtoearth.org.in/agriculture/standing-crop-in-half-a-million-hectares-of-andhra-s-rice-bowl-may-have-been-affected-by-michaung-expert-93213) |  |
| Step | When a warning is issued: Harvest ripe paddy first. Pick open cotton and bring in drying chilli. Move bags and heaps to a raised, covered place. | general farm practice, no source |  |
| Step | The same day: Clear the field drains. Do not irrigate, give fertiliser or spray until the rain has passed. | [imd-montha](https://mausam.imd.gov.in/imd_latest/contents/agromet/states/Andhra_Pradesh/Chapter3.pdf) |  |
| Step | After heavy rain: Let the extra water out of the field as soon as you can. | [imd-montha](https://mausam.imd.gov.in/imd_latest/contents/agromet/states/Andhra_Pradesh/Chapter3.pdf) |  |
| Step | Where paddy has fallen over: If the grain is close to ripe, lift it off the wet ground and tie it in small bunches, or cut it as soon as you can. | general farm practice, no source |  |
| Step | Wet grain: Spread it thin under cover and turn it often. Do not leave it in heaps, where it heats and sprouts. | general farm practice, no source |  |
| Step | At once: If the crop is insured, report the loss the same day. Take dated photos before you clear the field. | general farm practice, no source |  |
| Not when | Do not go to the field during the storm. Keep away from fallen electric wires and running canals. No crop is worth it. | general farm practice, no source |  |
| Not when | Do not take machines or cattle onto waterlogged soil. It packs the soil and hurts the roots. | general farm practice, no source |  |
| Risk | Harvesting too green gives light, broken grain. Take the ripest fields first. | general farm practice, no source |  |
| Sign | No water standing between the rows a day later, and fresh green leaves in the days after. | general farm practice, no source |  |
| Cost | Harvest labour and machines cost more when everyone needs them on the same day. | general farm practice, no source |  |
| Not known | Sprays often suggested to stop lodged grain from sprouting: we could not read a source for them, so they are not here. | general farm practice, no source |  |

## Dry paddy to 17% before you take it to sell

`kn-dry-before-sale` · works · proof: Expert advice only · tested: in AP

| Part | Claim | Source | Correct? (yes / no) |
|---|---|---|---|
| Answer | Yes. The government limit for paddy is 17% moisture, so a buying centre can refuse wetter grain. | [kms-2026](https://www.foododisha.in/Download/uniform-specification-of-paddy-rice-and-coarse-grains.pdf) |  |
| Why this strength | The limit is a government rule, not a trial result. We did not find a trial from AP on how much more dry paddy earns. | general farm practice, no source |  |
| Tested | The rule is for all states that buy paddy for the central pool, Andhra Pradesh included. | [kms-2026](https://www.foododisha.in/Download/uniform-specification-of-paddy-rice-and-coarse-grains.pdf) |  |
| Found | Paddy must have no more than 17% moisture, 5% damaged, discoloured or sprouted grain, and 3% immature or shrivelled grain. [Government specification; India; Kharif marketing season 2026-27] | [kms-2026](https://www.foododisha.in/Download/uniform-specification-of-paddy-rice-and-coarse-grains.pdf) |  |
| Step | After threshing: Spread the grain thin on a tarpaulin or a clean floor, never on a road or bare soil. | general farm practice, no source |  |
| Step | While drying: Turn it often, and cover it at night and when rain is near. | general farm practice, no source |  |
| Step | Before loading: Have the moisture read with a meter at the Rythu Seva Kendra or the buying centre. Biting the grain is a guess. | general farm practice, no source |  |
| Step | At the scale: Watch the reading and ask for it on the slip. If someone cuts weight for moisture, ask for the measured figure. | general farm practice, no source |  |
| Not when | Do not heap or bag warm, damp grain, even for one night. | general farm practice, no source |  |
| Risk | Drying fast in very hot sun, or wetting dry grain again, cracks it, and the mill gets more broken rice. | general farm practice, no source |  |
| Sign | The meter shows 17% or less in several places of the heap, not only on top. | [kms-2026](https://www.foododisha.in/Download/uniform-specification-of-paddy-rice-and-coarse-grains.pdf) |  |
| Cost | A tarpaulin and labour. Dry grain weighs less, because the water has gone. | general farm practice, no source |  |
| Not known | Private traders set their own rules. Ask before you load. | general farm practice, no source |  |

## Keep thrips and leaf curl off chilli without a spray every week

`kn-chilli-thrips` · works in some conditions · proof: Field trials · tested: in similar places

| Part | Claim | Source | Correct? (yes / no) |
|---|---|---|---|
| Answer | Clean seedlings raised under net, traps and border rows lower the attack. No single step stops it, and the proof against black thrips is still thin. | [clcv-bengal](https://indianentomology.org/index.php/ije/article/download/63/501/2174), [traps-raichur](https://doi.org/10.51470/plantarchives.2025.v25.no.1.313) |  |
| Why this strength | One trial each in Karnataka, West Bengal and Sri Lanka, each on a different part of the problem, plus official advice written after the 2021-22 outbreak in AP. | [traps-raichur](https://doi.org/10.51470/plantarchives.2025.v25.no.1.313), [clcv-bengal](https://indianentomology.org/index.php/ije/article/download/63/501/2174), [clcv-lanka](https://doi.org/10.4038/sljae.v5i2.131), [thrips-dppqs](https://ppqs.gov.in/sites/default/files/adhoc_management_strategies_on_thrips_parvispinus.pdf) |  |
| Tested | Raichur in Karnataka is the nearest test place. The government advice came after a survey of fields in AP, Telangana and Karnataka. | [traps-raichur](https://doi.org/10.51470/plantarchives.2025.v25.no.1.313), [thrips-dppqs](https://ppqs.gov.in/sites/default/files/adhoc_management_strategies_on_thrips_parvispinus.pdf) |  |
| Found | Blue sticky traps caught the most black thrips, and plots with traps yielded more than plots without. The team suggests traps mainly for counting, to decide in time. Yellow traps also caught useful ladybird beetles. [One trial, 8 treatments, 3 repeats; Raichur, Karnataka; Late kharif 2023-24] | [traps-raichur](https://doi.org/10.51470/plantarchives.2025.v25.no.1.313) |  |
| Found | Treated seed, net-raised seedlings, a net border, yellow traps and spot sprays together cut leaf curl virus by 98.56%. The thrips in this trial was the older chilli thrips, not black thrips. [One trial, 2 seasons; Arapanch, West Bengal; 2017 and 2018] | [clcv-bengal](https://indianentomology.org/index.php/ije/article/download/63/501/2174) |  |
| Found | A net 1 m high with a maize border had the least leaf curl, but thrips and yield did not change. [One trial, 3 repeats; Sri Lanka; Published 2024] | [clcv-lanka](https://doi.org/10.4038/sljae.v5i2.131) |  |
| Step | Before planting: Plough deep in summer. Remove weeds from the bunds, where thrips live between crops. Plant at the same time as your neighbours. | [thrips-dppqs](https://ppqs.gov.in/sites/default/files/adhoc_management_strategies_on_thrips_parvispinus.pdf) |  |
| Step | Nursery: Raise seedlings under insect-proof net and plant only clean ones. | [clcv-bengal](https://indianentomology.org/index.php/ije/article/download/63/501/2174) |  |
| Step | Planting: Sow 2 to 3 thick rows of maize, sorghum or bajra around the field first. Silver-coloured mulch keeps thrips from resting in the soil. | [thrips-dppqs](https://ppqs.gov.in/sites/default/files/adhoc_management_strategies_on_thrips_parvispinus.pdf) |  |
| Step | From the first weeks: Hang blue sticky traps at the height of the plants, 25 to 30 an acre. | [thrips-dppqs](https://ppqs.gov.in/sites/default/files/adhoc_management_strategies_on_thrips_parvispinus.pdf) |  |
| Step | Every week: Look for thrips in the flowers and under the leaves. Pull out badly hit plants and bury them. | [thrips-dppqs](https://ppqs.gov.in/sites/default/files/adhoc_management_strategies_on_thrips_parvispinus.pdf) |  |
| Step | If thrips keep rising: Ask the extension officer which registered product to use. Use one at a time, not a mixture. | [thrips-dppqs](https://ppqs.gov.in/sites/default/files/adhoc_management_strategies_on_thrips_parvispinus.pdf) |  |
| Not when | Do not spray mixtures of insecticides. The government advice warns that they burn the plants and drop flowers and fruit. | [thrips-dppqs](https://ppqs.gov.in/sites/default/files/adhoc_management_strategies_on_thrips_parvispinus.pdf) |  |
| Not when | Do not expect a sick plant to recover from leaf curl virus. No spray cures it. | general farm practice, no source |  |
| Risk | Yellow traps kill helpful beetles too. Use blue for thrips. | [traps-raichur](https://doi.org/10.51470/plantarchives.2025.v25.no.1.313) |  |
| Sign | Fewer thrips in each flower week after week, and new leaves that open flat. | general farm practice, no source |  |
| Cost | Nets, traps and mulch cost money at the start. They may save some sprays later. | general farm practice, no source |  |
| Not known | We found no published trial from Guntur or Palnadu that measured these steps against black thrips. | general farm practice, no source |  |

## Grow chilli on plastic mulch with drip

`kn-chilli-mulch-drip` · works · proof: Field trials · tested: in similar places

| Part | Claim | Source | Correct? (yes / no) |
|---|---|---|---|
| Answer | Yes. Chilli on plastic mulch gave more fruit than chilli on bare soil in two trials. All the plots had drip, so the gain shown is from the mulch, not from the drip. | [mulch-pjtsau](https://epubs.icar.org.in/index.php/TJRP/article/download/181907/67299/541429), [mulch-jabalpur](https://www.phytojournal.com/archives/2020/vol9issue5/PartAK/9-5-405-915.pdf) |  |
| Why this strength | Two trials, in Hyderabad over 2 seasons and in Jabalpur for one, point the same way. | [mulch-pjtsau](https://epubs.icar.org.in/index.php/TJRP/article/download/181907/67299/541429), [mulch-jabalpur](https://www.phytojournal.com/archives/2020/vol9issue5/PartAK/9-5-405-915.pdf) |  |
| Tested | Hyderabad, in Telangana, is the nearest test place. | [mulch-pjtsau](https://epubs.icar.org.in/index.php/TJRP/article/download/181907/67299/541429) |  |
| Found | On drip, mulched chilli gave 37.56 tonnes a hectare of fresh fruit, against 19.19 without mulch. This was a research farm. Expect less on yours. [One trial, 12 treatments, 2 seasons; Rajendranagar, Hyderabad; Rabi 2020-21 and 2021-22] | [mulch-pjtsau](https://epubs.icar.org.in/index.php/TJRP/article/download/181907/67299/541429) |  |
| Found | Silver-black mulch gave the most fruit per plant and the earliest flowers. Bare soil had the most weeds. [One trial, one season; Jabalpur, Madhya Pradesh; Rabi 2017-18] | [mulch-jabalpur](https://www.phytojournal.com/archives/2020/vol9issue5/PartAK/9-5-405-915.pdf) |  |
| Step | Before planting: Make raised beds, lay the drip line, then stretch the sheet tight with the silver side up. | [mulch-jabalpur](https://www.phytojournal.com/archives/2020/vol9issue5/PartAK/9-5-405-915.pdf) |  |
| Step | Planting: Cut small holes and plant in the cool of the evening. | general farm practice, no source |  |
| Step | Through the season: Give water little and often. Put your fingers under the sheet: the soil should be moist, not muddy. | general farm practice, no source |  |
| Step | After the last picking: Lift the whole sheet and sell or hand it over. Do not plough it in or burn it. | general farm practice, no source |  |
| Not when | Do not lay it on a field that stays waterlogged. Roots rot faster under the sheet. | general farm practice, no source |  |
| Not when | On rented land, do not buy the drip system before you know you have the land for several seasons. | general farm practice, no source |  |
| Risk | Soil under the sheets was 2 to 4 °C warmer than bare soil, and hottest under plain black. | [mulch-jabalpur](https://www.phytojournal.com/archives/2020/vol9issue5/PartAK/9-5-405-915.pdf) |  |
| Sign | Few weeds, and even plants along the row. | general farm practice, no source |  |
| Cost | Sheet every season and a drip system once. Ask about the micro-irrigation subsidy before you buy. | general farm practice, no source |  |
| Not known | Yields on a research farm are higher than on farms. We found no trial from Guntur fields. | general farm practice, no source |  |

## Dry chilli fast and off the ground

`kn-chilli-drying` · works · proof: Field trials · tested: in similar places

| Part | Claim | Source | Correct? (yes / no) |
|---|---|---|---|
| Answer | Yes. Fast, clean drying to about 10% moisture means less fruit rot and leaves moulds less time to grow. | [dryer-haveri](https://agris.fao.org/search/en/records/65deb90763b8185d9ca9460a), [dryer-angrau](https://angrau.ac.in/downloads/8.PHTC__Bapatla_Notable_Achievements.pdf) |  |
| Why this strength | One drying trial in Karnataka and a technology note from the Bapatla centre. We could read no trial that measured aflatoxin in Guntur chilli. | [dryer-haveri](https://agris.fao.org/search/en/records/65deb90763b8185d9ca9460a), [dryer-angrau](https://angrau.ac.in/downloads/8.PHTC__Bapatla_Notable_Achievements.pdf) |  |
| Tested | The rot trial was in Haveri, Karnataka. The covered dryer was developed and timed at Bapatla. | [dryer-haveri](https://agris.fao.org/search/en/records/65deb90763b8185d9ca9460a), [dryer-angrau](https://angrau.ac.in/downloads/8.PHTC__Bapatla_Notable_Achievements.pdf) |  |
| Found | A covered polyhouse dryer took 7 to 9 days, against 15 to 18 days in an open yard. [University technology note; Bapatla, AP; Read December 2026] | [dryer-angrau](https://angrau.ac.in/downloads/8.PHTC__Bapatla_Notable_Achievements.pdf) |  |
| Found | Drying in a solar tunnel for more than a day meant clearly less fruit rot than open sun, shade or heaps. Colour was best after one day in the tunnel, and longer drying lost some of it. [One drying trial; Haveri, Karnataka; Published 2013] | [dryer-haveri](https://agris.fao.org/search/en/records/65deb90763b8185d9ca9460a) |  |
| Found | Of chilli samples taken from shops, about two thirds (66.7%) had more than 10 micrograms in a kilogram of aflatoxin, a poison made by mould. [42 samples in all, from farm to shop; Tamil Nadu; Published 2021] | [aflatoxin-chilli-tn](https://doi.org/10.1111/ijfs.15103) |  |
| Step | Picking: Pick fully red pods on a dry day. Keep rotten and broken pods apart from the start. | general farm practice, no source |  |
| Step | First two days: Spread in a thin layer on a clean tarpaulin, net or raised platform. Do not heap fresh pods. | general farm practice, no source |  |
| Step | Every day: Turn them. Cover before dew falls and before rain. | general farm practice, no source |  |
| Step | Before bagging: Dry until pods are crisp and the seeds rattle, about 10% moisture. Use a meter if the centre has one. | [dryer-angrau](https://angrau.ac.in/downloads/8.PHTC__Bapatla_Notable_Achievements.pdf) |  |
| Step | Storing: Use clean, dry bags on wooden planks, away from the wall. | general farm practice, no source |  |
| Not when | Do not sprinkle water on dry pods to stop them breaking or to add weight. Damp pods grow mould. | general farm practice, no source |  |
| Not when | Do not mix wet pods from a late picking into a dry heap. | general farm practice, no source |  |
| Risk | Aflatoxin cannot be seen or smelled. Good colour does not prove the lot is safe. | general farm practice, no source |  |
| Sign | Bright, even red pods, few pale ones, and no musty smell when you open a bag after a month. | general farm practice, no source |  |
| Cost | Tarpaulins are cheap. A polyhouse dryer costs much more, so ask whether your group can share one. | general farm practice, no source |  |
| Not known | How much more buyers pay for tested, low-aflatoxin chilli in Guntur. | general farm practice, no source |  |

## Stop pink bollworm: traps, and end the cotton crop on time

`kn-pink-bollworm` · works · proof: Field trials · tested: in similar places

| Part | Claim | Source | Correct? (yes / no) |
|---|---|---|---|
| Answer | Yes, as a full set. Pheromone traps and paste, sprays only when needed, and ending the crop by December gave more cotton with about half the sprays. | [ipm-khandwa](https://epubs.icar.org.in/index.php/IJAgS/article/download/168748/64966/516104) |  |
| Why this strength | One trial with farmers over three seasons compared the full set with usual practice. A 300-acre demonstration used pheromone only. | [ipm-khandwa](https://epubs.icar.org.in/index.php/IJAgS/article/download/168748/64966/516104), [pbw-bandhan](https://epubs.icar.org.in/index.php/IJPP/article/view/135084) |  |
| Tested | Khandwa in Madhya Pradesh and Nagpur in Maharashtra. We found no published trial from Andhra Pradesh. | [ipm-khandwa](https://epubs.icar.org.in/index.php/IJAgS/article/download/168748/64966/516104), [pbw-bandhan](https://epubs.icar.org.in/index.php/IJPP/article/view/135084) |  |
| Found | The full set gave 25.38% more seed cotton with 46.55% fewer sprays than farmers' usual practice. It also had border rows and cowpea between the cotton, so nobody knows how much each step adds. [One trial with farmers, 3 seasons; Khandwa, Madhya Pradesh; Kharif 2022 to 2024] | [ipm-khandwa](https://epubs.icar.org.in/index.php/IJAgS/article/download/168748/64966/516104) |  |
| Found | Pheromone ropes that confuse the male moths cut boll damage by 58.3%. The ropes came from the company that sells them. [Demonstration on 300 acres; Nagpur district, Maharashtra; 2021-22] | [pbw-bandhan](https://epubs.icar.org.in/index.php/IJPP/article/view/135084) |  |
| Found | Bt cotton no longer stops this pest: 36 to 91.20% of green bolls were attacked in the fields surveyed. [Field populations from several states; India; Published 2021] | [pbw-resistance](https://doi.org/10.1186/s41938-021-00393-7) |  |
| Step | From 45 days after sowing: Hang 2 pheromone traps an acre and count the moths every few days. | [pbw-cicr-2026](https://epubs.icar.org.in/index.php/IndFarm/article/download/176474/68096/556143), [ipm-khandwa](https://epubs.icar.org.in/index.php/IJAgS/article/download/168748/64966/516104) |  |
| Step | At flowering: Look for flowers that stay closed like a rose. Pick and destroy them, with fallen squares and bolls. | general farm practice, no source |  |
| Step | Green bolls: Cut open some green bolls each week and look for pink worms. Show the result to the extension officer before spraying. | general farm practice, no source |  |
| Step | By the last week of December: End the crop. Do not keep it for a late flush with extra water. | [ipm-khandwa](https://epubs.icar.org.in/index.php/IJAgS/article/download/168748/64966/516104) |  |
| Step | Straight after: Shred or plough in the stalks and unopened bolls. Do not stack them by the field: the worm rests in them until the next season. | [ipm-khandwa](https://epubs.icar.org.in/index.php/IJAgS/article/download/168748/64966/516104), [pbw-cicr-2026](https://epubs.icar.org.in/index.php/IndFarm/article/download/176474/68096/556143) |  |
| Not when | Do not carry the crop into the new year for one more picking. That feeds next season's worms in the whole village. | general farm practice, no source |  |
| Not when | Do not rely on Bt seed alone. | general farm practice, no source |  |
| Risk | One field alone gains little if the neighbours keep their stalks. Agree on it as a village. | general farm practice, no source |  |
| Sign | Few moths in the traps, few rose-shaped flowers, and clean white lint at picking. | general farm practice, no source |  |
| Cost | Traps and lures are cheap. Pheromone ropes or paste cost more, and were tested over whole blocks of fields, not one plot. | [pbw-bandhan](https://epubs.icar.org.in/index.php/IJPP/article/view/135084) |  |
| Not known | How well traps and an early end work without the pheromone paste. | general farm practice, no source |  |

## Gypsum at flowering and drying on tarpaulins for groundnut

`kn-groundnut-aflatoxin` · works · proof: Compared on farms · tested: in AP

| Part | Claim | Source | Correct? (yes / no) |
|---|---|---|---|
| Answer | Yes, as a full set. Manure, gypsum, one saving irrigation and clean drying together cut aflatoxin by 62 to 94% on farms in Anantapur and gave more pods. | [gap-anantapur](https://doi.org/10.3390/agronomy8020010) |  |
| Why this strength | Pairs of one-acre plots side by side on 89 farms over 3 years. The four steps were tested together, so nobody knows how much each one adds. | [gap-anantapur](https://doi.org/10.3390/agronomy8020010) |  |
| Tested | Eleven villages in Anantapur district. | [gap-anantapur](https://doi.org/10.3390/agronomy8020010) |  |
| Found | Aflatoxin was 62 to 94% lower than in the neighbour plot under usual practice. [89 farms, 3 seasons; Anantapur, AP; Kharif 2013 to 2015] | [gap-anantapur](https://doi.org/10.3390/agronomy8020010) |  |
| Found | Pod yield was 6.2 to 6.7 quintals an acre, against 4.3 to 5.5 under usual practice. [The same 89 farms; Anantapur, AP; Kharif 2013 to 2015] | [gap-anantapur](https://doi.org/10.3390/agronomy8020010) |  |
| Found | Gypsum by itself raised pod yield by about 5 to 44% over plots without it, with different amounts on different soils. [Results of several studies gathered in one article; India and other countries; Published 2024] | [gypsum-icar-2024](https://epubs.icar.org.in/index.php/IndFarm/article/view/110893) |  |
| Step | Before sowing: Mix in well-rotted farmyard manure at the last ploughing. | [gap-anantapur](https://doi.org/10.3390/agronomy8020010) |  |
| Step | 30 to 35 days after sowing, at flowering: Spread gypsum along the rows and mix it into the soil near the plants, then earth up. | [gap-anantapur](https://doi.org/10.3390/agronomy8020010) |  |
| Step | About 90 days after sowing: If it has not rained, give one saving irrigation. Drought at this time lets the mould into the pods. | [gap-anantapur](https://doi.org/10.3390/agronomy8020010) |  |
| Step | Harvest: Dig when most pods are dark inside. Do not wait for rain to soften the soil. | general farm practice, no source |  |
| Step | Drying: Dry the pods on a tarpaulin, not on bare soil, until the seeds rattle. Throw out damaged and mouldy pods. | [gap-anantapur](https://doi.org/10.3390/agronomy8020010) |  |
| Amount | ICAR and ICRISAT advise 500 kg of gypsum a hectare (about 200 kg an acre) when calcium in the soil is below 1,000 ppm. Indian Farming (ICAR), 2024. The Anantapur farms used the same amount. Let your soil test decide. | [gypsum-icar-2024](https://epubs.icar.org.in/index.php/IndFarm/article/view/110893), [gap-anantapur](https://doi.org/10.3390/agronomy8020010) |  |
| Not when | Do not disturb the soil once the pegs have gone in. | general farm practice, no source |  |
| Not when | Do not eat, sell as food or feed mouldy or shrivelled nuts. | general farm practice, no source |  |
| Risk | The package cost more: about 74 US dollars an acre extra at that time. The net gain was about 23 dollars. | [gap-anantapur](https://doi.org/10.3390/agronomy8020010) |  |
| Sign | Fewer empty pods, heavy kernels and no grey-green mould when you shell a handful. | general farm practice, no source |  |
| Cost | Manure is the largest part of the cost, gypsum and a tarpaulin the smaller part. | general farm practice, no source |  |
| Not known | How it does under irrigation in rabi on sandy coastal soil. | general farm practice, no source |  |

## Treat groundnut seed before sowing

`kn-groundnut-seed` · works · proof: Compared on farms · tested: in AP

| Part | Claim | Source | Correct? (yes / no) |
|---|---|---|---|
| Answer | Yes. It saves seedlings from root and collar rot for little money. The gain in yield can be small. | [seed-kurnool](https://epubs.icar.org.in/index.php/JAEM/article/download/170770/62024/484974), [seed-iior](https://doi.org/10.56739/jor.v40ispecialissue.145593) |  |
| Why this strength | Farmers' trials in Kurnool compared treated and untreated seed, and one research trial in Hyderabad tested a biological treatment for two years. | [seed-kurnool](https://epubs.icar.org.in/index.php/JAEM/article/download/170770/62024/484974), [seed-iior](https://doi.org/10.56739/jor.v40ispecialissue.145593) |  |
| Tested | Farmers' fields in Kurnool district. | [seed-kurnool](https://epubs.icar.org.in/index.php/JAEM/article/download/170770/62024/484974) |  |
| Found | Seedling root rot fell from 24% to 4% and germination rose from 80% to 93 or 94%. Pod yield rose by 5.5%. [Farmers' trials; number of farms not given; Kurnool, AP; Published 2008] | [seed-kurnool](https://epubs.icar.org.in/index.php/JAEM/article/download/170770/62024/484974) |  |
| Found | Seed coated with the helpful fungus Trichoderma had 67.7% less collar rot than untreated seed. Seed given a chemical treatment had 45.1% less. [One trial, 2 years; Indian Institute of Oilseeds Research, Hyderabad; 2020 and 2021] | [seed-iior](https://doi.org/10.56739/jor.v40ispecialissue.145593) |  |
| Step | Before the season: Test germination first. Treating dead seed is wasted money. | general farm practice, no source |  |
| Step | Buying: Ask the extension office which seed treatment, chemical or biological, is approved for groundnut. Follow its label. | general farm practice, no source |  |
| Step | Treating: Use a closed drum or a lidded pot so that every seed is coated and none touches your hands. Wear gloves and a mask. | general farm practice, no source |  |
| Step | After: Dry the seed in shade and sow the same day or as the label says. Add rhizobium last, just before sowing. | general farm practice, no source |  |
| Not when | Never eat, sell or feed treated seed. Keep what is left over away from children and animals, and get rid of it as the label says. | general farm practice, no source |  |
| Not when | Do not mix a biological treatment with a chemical one unless the label allows it. | general farm practice, no source |  |
| Risk | Mixing by bare hand left more disease (11%) than the drum (4%) and puts the chemical on your skin. | [seed-kurnool](https://epubs.icar.org.in/index.php/JAEM/article/download/170770/62024/484974) |  |
| Sign | An even stand with few gaps and few wilting seedlings in the first month. | general farm practice, no source |  |
| Cost | A small cost per acre next to the price of the seed. | general farm practice, no source |  |
| Not known | How much it helps when the seed is already certified and treated by the seller. | general farm practice, no source |  |

## Cover mangoes with paper bags against fruit fly

`kn-mango-bagging` · works · proof: Field trials · tested: in AP

| Part | Claim | Source | Correct? (yes / no) |
|---|---|---|---|
| Answer | Yes. Bagged fruit had no fruit fly damage at Nuzvid, where 42.33% of uncovered fruit was hit. | [bag-nuzvid](https://doi.org/10.23910/2/2026.6753a) |  |
| Why this strength | A research trial at Nuzvid over several seasons and one season of an on-farm trial with Benishan agree. | [bag-nuzvid](https://doi.org/10.23910/2/2026.6753a), [bag-benishan](https://epubs.icar.org.in/index.php/IJPP/article/view/153288) |  |
| Tested | Mango Research Station, Nuzvid, and an on-farm trial by the Kalikiri farm science centre. | [bag-nuzvid](https://doi.org/10.23910/2/2026.6753a), [bag-benishan](https://epubs.icar.org.in/index.php/IJPP/article/view/153288) |  |
| Found | Fruit fly damage was nil in bagged fruit and 42.33% in fruit without bags. Reddish-brown bags did best. [One trial, 7 treatments, 3 repeats; Nuzvid, AP; March to June, 2021 to 2024] | [bag-nuzvid](https://doi.org/10.23910/2/2026.6753a) |  |
| Found | Bagged Benishan trees gave 9 tonnes a hectare, against 7.5 with regular spraying. The bags cost more, and the better price paid for them. [On-farm trial, one season; By the farm science centre at Kalikiri, Annamayya district, AP; Summer 2022] | [bag-benishan](https://epubs.icar.org.in/index.php/IJPP/article/view/153288) |  |
| Found | Collecting fallen fruit weekly, raking under the trees and three sprays cut fruit fly by 77 to 100%, but did not pay in years with few flies. [Field assessments over several years; Near Bengaluru; 1985 to 1996] | [fly-verghese](https://doi.org/10.1016/S0261-2194(03)00087-5) |  |
| Step | When fruit weighs about 100 g: Choose clean, well-placed fruit. Slip a paper bag over it on a dry day and tie it on the stalk. | [bag-nuzvid](https://doi.org/10.23910/2/2026.6753a) |  |
| Step | Every week: Pick up fallen fruit and bury it deep. Maggots inside become the next flies. | general farm practice, no source |  |
| Step | Harvest: Pick with the bag on, about 65 days after bagging, and take it off after picking. | [bag-nuzvid](https://doi.org/10.23910/2/2026.6753a) |  |
| Not when | Do not bag fruit that is already stung, spotted or wet. | general farm practice, no source |  |
| Not when | Do not try to bag every fruit of tall old trees. Bag what you can reach safely from a firm ladder. | general farm practice, no source |  |
| Risk | The on-farm trial noted less sweet fruit and hard work on old trees. | [bag-benishan](https://epubs.icar.org.in/index.php/IJPP/article/view/153288) |  |
| Sign | Clean skin without sting marks, and no worms when you cut a sample. | general farm practice, no source |  |
| Cost | Bags and labour for each fruit. It suits fruit sold at a good price more than fruit for pulp. | general farm practice, no source |  |
| Not known | Whether local buyers pay enough extra in a year of low prices. | general farm practice, no source |  |

## Count before you spray for fall armyworm in maize

`kn-fall-armyworm` · works in some conditions · proof: Expert advice only · tested: far away

| Part | Claim | Source | Correct? (yes / no) |
|---|---|---|---|
| Answer | Damage often looks worse than the loss it causes. Officials advise spraying only when enough plants are hit for the age of the crop, but we found no test of those limits here. | [faw-zimbabwe](https://doi.org/10.1016/j.cropro.2019.01.028), [faw-kvk-raigarh](https://epubs.icar.org.in/index.php/IndFarm/article/download/116540/45263/304404) |  |
| Why this strength | The limits are advice from a farm science centre. One study in Africa measured the real loss. We found no trial that tested the limits in India. | [faw-kvk-raigarh](https://epubs.icar.org.in/index.php/IndFarm/article/download/116540/45263/304404), [faw-zimbabwe](https://doi.org/10.1016/j.cropro.2019.01.028) |  |
| Tested | The loss was measured in Zimbabwe. The limits are used by a farm science centre in Chhattisgarh. | [faw-zimbabwe](https://doi.org/10.1016/j.cropro.2019.01.028), [faw-kvk-raigarh](https://epubs.icar.org.in/index.php/IndFarm/article/download/116540/45263/304404) |  |
| Found | About a third to half of the plants showed damage, yet the yield loss was put at 11.57%, much less than farmers and earlier reports said. [791 farm plots checked, yield measured in about 20% of them; Eastern Zimbabwe; Published 2019] | [faw-zimbabwe](https://doi.org/10.1016/j.cropro.2019.01.028) |  |
| Found | Weeding often went with less damage. Pumpkin between the rows went with more. [The same 791 plots; Eastern Zimbabwe; Published 2019] | [faw-zimbabwe](https://doi.org/10.1016/j.cropro.2019.01.028) |  |
| Step | Sowing: Sow at the same time as your neighbours. Late fields get the worst attack. | general farm practice, no source |  |
| Step | Every week: Walk the field in a W and look at plants at each stop. Count those with fresh holes or wet droppings in the whorl, the rolled leaves at the top. | general farm practice, no source |  |
| Step | Up to about 4 weeks old: Act if 5% of the plants are damaged. | [faw-kvk-raigarh](https://epubs.icar.org.in/index.php/IndFarm/article/download/116540/45263/304404) |  |
| Step | 5 to 7 weeks old: Act if 10% of the whorls are freshly damaged, or 20% when the whorl is late. | [faw-kvk-raigarh](https://epubs.icar.org.in/index.php/IndFarm/article/download/116540/45263/304404) |  |
| Step | Small field: Crush egg masses and small worms by hand. Drop dry sand into the whorl of attacked plants. | [faw-kvk-raigarh](https://epubs.icar.org.in/index.php/IndFarm/article/download/116540/45263/304404) |  |
| Step | If you must spray: Ask the extension officer for a registered product, spray into the whorl in the evening, and follow the label. | general farm practice, no source |  |
| Not when | Do not spray after tassels come out. If about one cob in ten is damaged then, show it to the extension officer. | [faw-kvk-raigarh](https://epubs.icar.org.in/index.php/IndFarm/article/download/116540/45263/304404) |  |
| Risk | A spray that kills many kinds of insects also kills the helpful ones that eat the eggs and worms. | general farm practice, no source |  |
| Sign | New leaves come out of the whorl without fresh holes. | general farm practice, no source |  |
| Cost | An hour a week of walking the field. | general farm practice, no source |  |
| Not known | The limits have not been tested in Andhra Pradesh in anything we read. | general farm practice, no source |  |

## Coat pulse seed with rhizobium

`kn-pulse-rhizobium` · works · proof: Field trials · tested: in similar places

| Part | Claim | Source | Correct? (yes / no) |
|---|---|---|---|
| Answer | Yes. It raised yield by about a fifth to a quarter in trials, for the price of a small packet, but the gain differs a lot from farm to farm. | [rhizobium-ethiopia](https://doi.org/10.1016/j.agee.2018.01.035), [blackgram-aduthurai](https://doi.org/10.56093/ijas.v93i4.101263) |  |
| Why this strength | Trials on many small farms in Ethiopia and a three-season trial in Tamil Nadu agree. | [rhizobium-ethiopia](https://doi.org/10.1016/j.agee.2018.01.035), [blackgram-aduthurai](https://doi.org/10.56093/ijas.v93i4.101263) |  |
| Tested | The Tamil Nadu trial had black gram sown after paddy, as in the Krishna and Godavari deltas. | [blackgram-aduthurai](https://doi.org/10.56093/ijas.v93i4.101263) |  |
| Found | Black gram from seed primed with rhizobium yielded 25.0% more than from unprimed seed. Soaking the seed may explain part of the gain. [One trial, 3 seasons; Aduthurai, Tamil Nadu; 2015-16 to 2017-18] | [blackgram-aduthurai](https://doi.org/10.56093/ijas.v93i4.101263) |  |
| Found | Chickpea gained 21% from rhizobium, and 38% from rhizobium with phosphate. Single farms gained from 3 to 138% from the treatments. [Small farms in 4 regions; Ethiopia; Published 2018] | [rhizobium-ethiopia](https://doi.org/10.1016/j.agee.2018.01.035) |  |
| Step | Buying: Ask for the culture made for your pulse, and read the expiry date. Keep the packet in the shade. | general farm practice, no source |  |
| Step | Just before sowing: Wet the seed lightly with a little sugar or jaggery water, add the culture and turn until every seed is coated. Dry it in shade. | [rhizobium-ethiopia](https://doi.org/10.1016/j.agee.2018.01.035) |  |
| Step | The same day: Sow in moist soil, with phosphate as your soil test says. | general farm practice, no source |  |
| Step | A month later: Dig up a few plants. Nodules that are pink inside are working. | general farm practice, no source |  |
| Not when | Do not leave coated seed in the sun or in a hot vehicle. The bacteria die. | general farm practice, no source |  |
| Not when | Do not mix it with a chemical seed treatment. Some chemicals kill the bacteria, so read both labels. Treat with the chemical first, let it dry, and add rhizobium last. | general farm practice, no source |  |
| Risk | Old or badly stored packets contain few living bacteria, and you cannot see that. | general farm practice, no source |  |
| Sign | Many pink nodules and dark green plants without urea. | general farm practice, no source |  |
| Cost | The packet is cheap next to the seed. | general farm practice, no source |  |
| Not known | How often packets sold in village shops still work, and how much they add in fields where pulses grow every year. We found no check from AP. | general farm practice, no source |  |

## Spray a weak DAP or urea solution on pulses at flowering

`kn-pulse-foliar` · works in some conditions · proof: Field trials · tested: in AP

| Part | Claim | Source | Correct? (yes / no) |
|---|---|---|---|
| Answer | A weak DAP spray gave more black gram after paddy in two trials, one of them in AP. A urea spray helped in three trials, but not clearly in the AP one. | [foliar-naira](https://doi.org/10.9734/ijecc/2024/v14i114580), [foliar-coimbatore](https://masujournal.org/store_file/archive/96-1-6-163-166.pdf), [foliar-blackgram-meerut](https://epubs.icar.org.in/index.php/IJAgS/article/download/10063/4542/20979), [foliar-chickpea](https://agris.fao.org/search/en/records/647369812c1d629bc980a3d0) |  |
| Why this strength | Four small trials in India set sprayed plots beside unsprayed ones. Each was at one place, and the AP trial ran for one season. | [foliar-naira](https://doi.org/10.9734/ijecc/2024/v14i114580), [foliar-coimbatore](https://masujournal.org/store_file/archive/96-1-6-163-166.pdf), [foliar-blackgram-meerut](https://epubs.icar.org.in/index.php/IJAgS/article/download/10063/4542/20979), [foliar-chickpea](https://agris.fao.org/search/en/records/647369812c1d629bc980a3d0) |  |
| Tested | Agricultural College farm at Naira, on the north coast of AP, on black gram after paddy. | [foliar-naira](https://doi.org/10.9734/ijecc/2024/v14i114580) |  |
| Found | Two sprays of 2% DAP gave 904 kg a hectare, against 655 with plain water. Two sprays of 2% urea gave 731, which is too close to plain water to be sure of. [One trial, one season, 2 repeats; Naira, north coastal AP; Rabi 2023-24] | [foliar-naira](https://doi.org/10.9734/ijecc/2024/v14i114580) |  |
| Found | Two sprays of 2% DAP gave 914 kg a hectare and 1% urea gave 788, against 674 with no spray. [One trial, one season, 3 repeats, on black gram after paddy; Coimbatore, Tamil Nadu; 2002-03] | [foliar-coimbatore](https://masujournal.org/store_file/archive/96-1-6-163-166.pdf) |  |
| Found | Black gram sprayed once with 2% urea at 40 days yielded 27.4 to 31.0% more. [One trial, one season, 3 varieties; Meerut, Uttar Pradesh; Kharif 2007-08] | [foliar-blackgram-meerut](https://epubs.icar.org.in/index.php/IJAgS/article/download/10063/4542/20979) |  |
| Found | Rain-fed chickpea sprayed with 2% urea at 75 days had 23.7% more pods than unsprayed plants. DAP spray came close. [One trial; the summary does not name the place; India; Published 2012] | [foliar-chickpea](https://agris.fao.org/search/en/records/647369812c1d629bc980a3d0) |  |
| Step | At first flowers: Spray once. Spray again about two weeks later, when the pods are filling. | [foliar-naira](https://doi.org/10.9734/ijecc/2024/v14i114580), [foliar-coimbatore](https://masujournal.org/store_file/archive/96-1-6-163-166.pdf) |  |
| Step | Mixing: The trials used 2% DAP, or 1 to 2% urea. Ask the extension office to show you how to mix it for your sprayer. A stronger mix burns the leaves. | [foliar-naira](https://doi.org/10.9734/ijecc/2024/v14i114580), [foliar-coimbatore](https://masujournal.org/store_file/archive/96-1-6-163-166.pdf), [foliar-blackgram-meerut](https://epubs.icar.org.in/index.php/IJAgS/article/download/10063/4542/20979) |  |
| Step | Spraying: Use a clean sprayer that never held weedkiller. Spray in the evening until the leaves are just wet. | general farm practice, no source |  |
| Step | Beside it: Leave one strip unsprayed, and weigh both at harvest. | general farm practice, no source |  |
| Not when | Do not spray in hot sun or on wilted plants. Leaves burn. | general farm practice, no source |  |
| Not when | Do not mix it with a pesticide to save a round unless both labels allow it. | general farm practice, no source |  |
| Risk | On fertile or well-watered fields the crop may only grow more leaf. | general farm practice, no source |  |
| Sign | No burnt leaf edges after two days, and more filled pods per plant than in a strip you left unsprayed. | general farm practice, no source |  |
| Cost | A little DAP or urea and two rounds of spraying. | general farm practice, no source |  |
| Not known | Whether the AP result holds in other seasons and on delta soils. It was one season with two repeats. | [foliar-naira](https://doi.org/10.9734/ijecc/2024/v14i114580) |  |

## Store gram and seed in airtight bags

`kn-hermetic-bags` · works · proof: Many trials together · tested: in AP

| Part | Claim | Source | Correct? (yes / no) |
|---|---|---|---|
| Answer | Yes. The insects run out of air and die, so the grain stays whole without any chemical. | [hermetic-meta](https://doi.org/10.1002/jsfa.12934), [hermetic-bapatla](https://doi.org/10.58537/jorangrau.2023.51.4.02) |  |
| Why this strength | One study pooled trials that compared airtight and ordinary bags, and a six-month test at Bapatla found the same for chickpea. | [hermetic-meta](https://doi.org/10.1002/jsfa.12934), [hermetic-bapatla](https://doi.org/10.58537/jorangrau.2023.51.4.02) |  |
| Tested | Agricultural College, Bapatla, in a laboratory store. | [hermetic-bapatla](https://doi.org/10.58537/jorangrau.2023.51.4.02) |  |
| Found | Ordinary bags lost 23 times more grain weight, had 42 times more insects and lost 3.6 times more seed life than airtight bags. Mould poisons were measured too seldom to be sure. [Many experiments pooled; World; written for small farms in Africa; Published 2023] | [hermetic-meta](https://doi.org/10.1002/jsfa.12934) |  |
| Found | Chickpea in super bags had no beetles and no damage after 6 months, and over 90% of the seed was alive. [One laboratory test, 4 kinds of bag; Bapatla, AP; 2021-22] | [hermetic-bapatla](https://doi.org/10.58537/jorangrau.2023.51.4.02) |  |
| Step | Before filling: Dry the grain well. Have the moisture read with a meter if you can. Sieve out broken grain and insects. | general farm practice, no source |  |
| Step | Filling: Put the plastic liner inside a strong woven bag. Fill, press out the air, twist the neck, fold it and tie it tight. Tie each layer separately. | general farm practice, no source |  |
| Step | Keeping: Stand the bags on wood, away from walls and rats, in the shade. | general farm practice, no source |  |
| Step | Using: Keep it closed as long as you can. Each opening lets in air. Open one bag at a time and close it again at once. | general farm practice, no source |  |
| Not when | Do not store damp grain in it. Without air it still rots or grows mould. | general farm practice, no source |  |
| Not when | Do not use a liner with even a small hole. Test it with air first, like a cycle tube. | general farm practice, no source |  |
| Not when | Do not eat, sell or feed seed that has been treated with a chemical. | general farm practice, no source |  |
| Risk | Rats and sharp stalks make holes. One hole lets the insects live. | general farm practice, no source |  |
| Sign | When you open it there is no powder at the bottom, no new holes in the grain and no living beetle. | general farm practice, no source |  |
| Cost | It costs more than a gunny bag and can be used again if it has no holes. | general farm practice, no source |  |
| Not known | The Bapatla test was in a laboratory, not in farm houses with rats. | general farm practice, no source |  |

## Boil turmeric only until it is soft

`kn-turmeric-curing` · works · proof: Field trials · tested: in similar places

| Part | Claim | Source | Correct? (yes / no) |
|---|---|---|---|
| Answer | Yes. In one careful test, 40 minutes in boiling water kept the most curcumin and oil, and longer boiling lost both. Thin fingers may need less time. | [turmeric-iisr-2016](https://doi.org/10.56093/ijas.v86i5.58358), [turmeric-indhort](https://epubs.icar.org.in/index.php/IndHort/article/download/144777/52894/472702) |  |
| Why this strength | The national spices institute compared eight ways of curing in one test. An ICAR article lists other studies, with the best times from 15 to 60 minutes. | [turmeric-iisr-2016](https://doi.org/10.56093/ijas.v86i5.58358), [turmeric-indhort](https://epubs.icar.org.in/index.php/IndHort/article/download/144777/52894/472702) |  |
| Tested | One variety, Prathiba, at the spices institute in Kerala. Other varieties may need a little more or less. | [turmeric-iisr-2016](https://doi.org/10.56093/ijas.v86i5.58358) |  |
| Found | Boiling for 40 minutes kept 5.91% curcumin and 3.6% oil, the most of the water-boiled lots. All of them dried in 11 days. [One test of 8 methods; ICAR-Indian Institute of Spices Research; Published 2016] | [turmeric-iisr-2016](https://doi.org/10.56093/ijas.v86i5.58358) |  |
| Found | Steaming for 30 minutes kept 6% curcumin but needed 24 days to dry. Sliced turmeric dried in 9 days. [The same test; ICAR-Indian Institute of Spices Research; Published 2016] | [turmeric-iisr-2016](https://doi.org/10.56093/ijas.v86i5.58358) |  |
| Step | Within a few days of digging: Wash the rhizomes. Keep mother rhizomes and fingers apart, because they cook at different speeds. | general farm practice, no source |  |
| Step | Boiling: Cover with clean water and boil evenly. Test a finger after about 15 minutes, then every few minutes. Mother rhizomes took about 45 minutes. | [turmeric-indhort](https://epubs.icar.org.in/index.php/IndHort/article/download/144777/52894/472702) |  |
| Step | To know it is done: A thin stick should go through easily, and a broken piece should be yellow, not red, all the way in. | general farm practice, no source |  |
| Step | Drying: Spread it the same day in a thin layer on a clean floor or tarpaulin. Cover it at night. | general farm practice, no source |  |
| Not when | Do not add lead chromate or any other colour. It is a poison and it is illegal. | general farm practice, no source |  |
| Not when | Do not heap boiled turmeric while it is wet. | general farm practice, no source |  |
| Risk | Too little boiling leaves brittle, dull fingers. Too much makes them soft and pale. | [turmeric-indhort](https://epubs.icar.org.in/index.php/IndHort/article/download/144777/52894/472702) |  |
| Sign | Dry fingers break with a clean metallic sound and are the same deep yellow inside. | general farm practice, no source |  |
| Cost | Fuel and labour. Ask whether your group can share a boiler. | general farm practice, no source |  |
| Not known | We found no published test with the varieties and boilers used at Duggirala. | general farm practice, no source |  |

## Plant grafted tomato where bacterial wilt kills the crop

`kn-tomato-grafting` · works · proof: Field trials · tested: in similar places

| Part | Claim | Source | Correct? (yes / no) |
|---|---|---|---|
| Answer | Yes, on sick soil. Tomato grafted on a resistant brinjal root wilted about half as much and yielded far more. | [graft-tanzania](https://doi.org/10.3390/horticulturae10040338) |  |
| Why this strength | Trials at three places in Tanzania over 2 seasons, and field trials in Tamil Nadu against root-knot worms with the same rootstock. | [graft-tanzania](https://doi.org/10.3390/horticulturae10040338), [graft-tamilnadu](https://doi.org/10.3389/fpls.2025.1623444) |  |
| Tested | Farmers' fields in Tamil Nadu are the nearest test, but against root-knot worms, not wilt. | [graft-tamilnadu](https://doi.org/10.3389/fpls.2025.1623444) |  |
| Found | Tomato on the brinjal root EG 203 wilted 49.8% less and yielded 57.2% more on average. [Trials at 3 places, 2 seasons; Tanzania; Published 2024] | [graft-tanzania](https://doi.org/10.3390/horticulturae10040338) |  |
| Found | The same root, with helpful microbes and neem cake, cut root-knot worms in the soil by about 77%. [Two field trials; Tamil Nadu; Published 2025] | [graft-tamilnadu](https://doi.org/10.3389/fpls.2025.1623444) |  |
| Found | Without grafting, a full package of soil care, marigold and treatments kept wilt at 2.67 to 4.47%. [One trial, 3 years; Coimbatore, Tamil Nadu; 2020 to 2023] | [wilt-coimbatore](https://hdl.handle.net/10568/181096) |  |
| Step | First make sure it is wilt: Cut the stem of a freshly wilted plant and hold it in clear water. White threads flowing out mean bacterial wilt. | general farm practice, no source |  |
| Step | Before the season: Order grafted seedlings from a nursery that names the rootstock. Rotate with paddy or maize. | general farm practice, no source |  |
| Step | Planting: Keep the graft joint well above the soil. If tomato roots grow from above the joint, the protection is gone. | general farm practice, no source |  |
| Step | In the crop: Remove shoots below the joint. Pull out wilted plants with the soil around the roots, and do not let water run from there to the next row. | general farm practice, no source |  |
| Not when | Do not pay for grafted plants if wilt has never been a problem in the field. There is nothing for the root to protect against. | general farm practice, no source |  |
| Risk | The result changed from place to place: wilt ranged from 8 to 100% with the season and the strain of the germ. | [graft-tanzania](https://doi.org/10.3390/horticulturae10040338) |  |
| Sign | Plants stay firm through the hot afternoons after the first fruit sets, when ungrafted ones fall. | general farm practice, no source |  |
| Cost | Each plant costs several times more than an ordinary seedling. Try a few rows first. | general farm practice, no source |  |
| Not known | How the rootstock holds up against the wilt strains of Madanapalle and Kurnool. | general farm practice, no source |  |

## Cover the banana bunch with a sleeve

`kn-banana-cover` · works · proof: Field trials · tested: in similar places

| Part | Claim | Source | Correct? (yes / no) |
|---|---|---|---|
| Answer | Yes. Covered bunches were cleaner and heavier in trials. It pays if your buyer pays more for clean skin. | [cover-khagaria](https://doi.org/10.46852/0424-2513.3.2026.6), [cover-raipur](https://doi.org/10.33545/26174693.2024.v8.i5b.1060) |  |
| Why this strength | One research trial and one trial on ten farms agree that covered bunches did better. They disagree on the best material. | [cover-raipur](https://doi.org/10.33545/26174693.2024.v8.i5b.1060), [cover-khagaria](https://doi.org/10.46852/0424-2513.3.2026.6) |  |
| Tested | Chhattisgarh and Bihar. We found no trial from Andhra Pradesh. | [cover-raipur](https://doi.org/10.33545/26174693.2024.v8.i5b.1060), [cover-khagaria](https://doi.org/10.46852/0424-2513.3.2026.6) |  |
| Found | White cloth-like (non-woven) covers gave the highest yield, and only 1.36% of the fruit had beetle scars. [Ten farmers' fields, 3 treatments; Khagaria, Bihar; 2025] | [cover-khagaria](https://doi.org/10.46852/0424-2513.3.2026.6) |  |
| Found | Blue polythene covers gave the highest yield and quality, and uncovered bunches the lowest. [One trial, 8 treatments, 3 repeats; Raipur, Chhattisgarh; 2022-23] | [cover-raipur](https://doi.org/10.33545/26174693.2024.v8.i5b.1060) |  |
| Step | When the last hand has opened and the fingers start to curl: Remove the male bud on a dry day. | general farm practice, no source |  |
| Step | The same day: Pull the sleeve over the whole bunch from below. Tie it on the stalk above the first hand. Leave the bottom open for air. | general farm practice, no source |  |
| Step | Until harvest: Prop the plant and keep dry leaves from rubbing the bunch. | general farm practice, no source |  |
| Step | After harvest: Collect every sleeve. Do not leave plastic in the field. | general farm practice, no source |  |
| Not when | Do not close the bottom, and do not use dark or thick plastic in summer. The fruit cooks. | general farm practice, no source |  |
| Risk | Sleeves tear in the monsoon, and wet bunches under plastic can lose quality. | [cover-indhort](https://epubs.icar.org.in/index.php/IndHort/article/download/105328/41202/272724) |  |
| Sign | Even green fingers without brown scars. | general farm practice, no source |  |
| Cost | One sleeve and a few minutes for each plant. | general farm practice, no source |  |
| Not known | Whether local mandis in AP pay more for clean fruit. Ask your buyer before you start. | general farm practice, no source |  |

## Test the soil, and act on the result

`kn-soil-test` · works in some conditions · proof: Field trials · tested: far away

| Part | Claim | Source | Correct? (yes / no) |
|---|---|---|---|
| Answer | The test is useful only if someone explains it and you change what you buy. In the one large trial, the card by itself changed little. | [shc-igc-2019](https://www.theigc.org/wp-content/uploads/2019/11/Fishman-et-al-Policy-Brief-2019.pdf) |  |
| Why this strength | One large trial in Bihar gave cards by lot. It is known only from a report and drafts, not yet from a journal. The first report and the newest draft both found little change in what farmers used. One draft in between read the same numbers more kindly. | [shc-igc-2019](https://www.theigc.org/wp-content/uploads/2019/11/Fishman-et-al-Policy-Brief-2019.pdf), [shc-gars](https://jaredgars.github.io/papers/Confidence_draft.pdf) |  |
| Tested | Three districts of Bihar, in rice and wheat. | [shc-igc-2019](https://www.theigc.org/wp-content/uploads/2019/11/Fishman-et-al-Policy-Brief-2019.pdf) |  |
| Found | Getting a card did not change how much fertiliser farmers used. 67 to 68% of farmers whose soil had enough of a nutrient thought the card told them to add it. [Trial by lot, 864 households in 48 villages; Bihar; 2014-2015, reported 2019] | [shc-igc-2019](https://www.theigc.org/wp-content/uploads/2019/11/Fishman-et-al-Policy-Brief-2019.pdf), [shc-gars](https://jaredgars.github.io/papers/Confidence_draft.pdf) |  |
| Found | The newest paper on the same trial again found no strong change in how much fertiliser was used, but some farmers gave it at a better time. Farmers who were sure they already knew changed least. [The same trial; Bihar; Draft of September 2022] | [shc-gars](https://jaredgars.github.io/papers/Confidence_draft.pdf) |  |
| Found | Fertiliser fitted to the field raised grain yield by 0.6 tonnes a hectare, with 10% less nitrogen. [61 papers, 11 countries; Asia and Africa; Published 2021] | [ssnm-2021](https://pmc.ncbi.nlm.nih.gov/articles/PMC8429639/) |  |
| Step | After harvest, before manure: Take small samples from many spots in a zigzag, to plough depth. Leave out bunds, tree shade and old manure heaps. | general farm practice, no source |  |
| Step | Mixing: Mix them in a clean plastic bucket, keep about half a kilogram, and dry it in shade. Write your name, survey number and last crop on the bag. | general farm practice, no source |  |
| Step | When the result comes: Ask the Rythu Seva Kendra to turn it into bags of fertiliser for your crop and your acres. Ask three things: what to stop, what to add, and when. | general farm practice, no source |  |
| Step | At the shop: Buy by that list, not by the usual habit. Test again after two or three years. | general farm practice, no source |  |
| Not when | Do not use a card from another field, or from before the last owner. Tenants: ask the owner for the card, or test again. | general farm practice, no source |  |
| Not when | Do not take "medium" to mean "add more". | general farm practice, no source |  |
| Risk | A bad sample gives a wrong answer that looks exact. If the result surprises you, sample again. | general farm practice, no source |  |
| Sign | You stop buying at least one thing you did not need. | general farm practice, no source |  |
| Cost | The test is free or cheap at government labs. The effort is in the sampling. | general farm practice, no source |  |
| Not known | We found no such trial from Andhra Pradesh. | general farm practice, no source |  |

## Test your seed on wet newspaper before sowing

`kn-germination-test` · works · proof: Field trials · tested: in similar places

| Part | Claim | Source | Correct? (yes / no) |
|---|---|---|---|
| Answer | Yes. Newspaper or a wet gunny bag tells you nearly the same as laboratory paper for most crops. | [germ-nisst-2025](https://epubs.icar.org.in/index.php/SR/article/view/174715) |  |
| Why this strength | The national seed institute compared the three ways on ten crops, among them paddy, green gram and chickpea. It is one study. | [germ-nisst-2025](https://epubs.icar.org.in/index.php/SR/article/view/174715) |  |
| Tested | Done in Uttar Pradesh. Groundnut, black gram and maize were not among the ten crops tested. | [germ-nisst-2025](https://epubs.icar.org.in/index.php/SR/article/view/174715) |  |
| Found | Germination on newspaper and gunny bag was the same as on laboratory paper for most of the 10 crops tested. [One study, 10 crops; ICAR-NISST, Mau, Uttar Pradesh; Published 2025] | [germ-nisst-2025](https://epubs.icar.org.in/index.php/SR/article/view/174715) |  |
| Found | Certified seed must germinate at least 80% for paddy, 70% for groundnut, 75% for black gram and 85% for Bengal gram. [Government standard; India; 2013 standards] | [imscs-2013](https://agriculture.hp.gov.in/wp-content/uploads/2022/03/INDIAN_MINIMUM_SEED_CERTIFICATION_STANDARDS.pdf) |  |
| Step | Two weeks before sowing: Take handfuls from different parts of the bag, mix them, and count out 100 seeds without choosing (50 for large seed such as groundnut). | [ragdoll-ucd](https://epakag.ucdavis.edu/vocational_training/factsheets/fs-seed-germination-test-ragdoll.pdf) |  |
| Step | Then: Lay them in rows on wet newspaper or a wet gunny bag, roll it up loosely, and keep it moist, not dripping, in a warm, shaded place. | [germ-nisst-2025](https://epubs.icar.org.in/index.php/SR/article/view/174715), [ragdoll-ucd](https://epakag.ucdavis.edu/vocational_training/factsheets/fs-seed-germination-test-ragdoll.pdf) |  |
| Step | After 4 to 7 days, by crop: Open the roll and count only seeds with a healthy root and shoot. Count again a few days later. | [ragdoll-ucd](https://epakag.ucdavis.edu/vocational_training/factsheets/fs-seed-germination-test-ragdoll.pdf) |  |
| Step | Decide: Near the standard: sow as usual. A little below: sow more seed. Far below: do not sow it, get other seed. | general farm practice, no source |  |
| Not when | If the seed has been treated with a chemical, wear gloves, and never eat it or feed it afterwards. | general farm practice, no source |  |
| Risk | Freshly harvested seed of some varieties sleeps for weeks. A low result right after harvest can be wrong. | general farm practice, no source |  |
| Sign | The stand in the field matches the count in the roll. | general farm practice, no source |  |
| Cost | An old newspaper and ten minutes. | general farm practice, no source |  |
| Not known | It shows that seed is alive, not that it is the variety you paid for. Keep the bill and the bag. | general farm practice, no source |  |

## Mix and spray without poisoning yourself

`kn-pesticide-safety` · works · proof: Compared on farms · tested: in similar places

| Part | Claim | Source | Correct? (yes / no) |
|---|---|---|---|
| Answer | Yes. Covering your skin, face and hands cuts how much poison reaches you, and mixing is as dangerous as spraying. | [ppe-telangana](https://doi.org/10.3389/fpubh.2023.1232149), [mancini-2005](https://doi.org/10.1179/oeh.2005.11.3.221) |  |
| Why this strength | A 2024 study pooled nine surveys that asked farm workers about clothing and poisoning. Two studies near here followed farm workers. None was a trial by lot. | [ppe-meta-2024](https://doi.org/10.3390/ijerph21030257), [ppe-telangana](https://doi.org/10.3389/fpubh.2023.1232149), [mancini-2005](https://doi.org/10.1179/oeh.2005.11.3.221) |  |
| Tested | Rangareddy, and villages in Warangal and Mahabubnagar districts, now in Telangana. | [ppe-telangana](https://doi.org/10.3389/fpubh.2023.1232149), [mancini-thesis](https://edepot.wur.nl/121783) |  |
| Found | Of 323 spraying events reported by cotton farmers, 83.6% were followed by signs of mild to severe poisoning. Mixing and refilling, mostly done by women, was as dangerous as spraying. Nobody went to a doctor, even in the worst cases. [3 villages, 50 women and 47 men, one season; Warangal and Mahabubnagar; Published 2005] | [mancini-2005](https://doi.org/10.1179/oeh.2005.11.3.221), [mancini-thesis](https://edepot.wur.nl/121783) |  |
| Found | Residues on the skin fell clearly when workers were given protective clothing. [120 farm workers in 4 villages; Rangareddy district, Telangana; Published 2023] | [ppe-telangana](https://doi.org/10.3389/fpubh.2023.1232149) |  |
| Found | In the surveys, poisoning was 1.57 times as likely without proper protection, and 1.92 times with the face uncovered. Counting only general clothing, the difference was not certain. [Nine surveys pooled; World; Published 2024] | [ppe-meta-2024](https://doi.org/10.3390/ijerph21030257) |  |
| Found | Farmers who learned to watch pests and their enemies used 78% less pesticide and lost no yield. [5 villages, before and after, with a comparison group; Warangal and Mahabubnagar; Published 2006] | [mancini-thesis](https://edepot.wur.nl/121783) |  |
| Step | Before opening the pack: Read the label: crop, amount, waiting days before harvest. If you cannot read it, ask at the Rythu Seva Kendra. | general farm practice, no source |  |
| Step | Clothing: Long sleeves and trousers, rubber gloves, a mask, glasses, a cap and closed shoes. In the heat, spray early or late rather than leave them off. | general farm practice, no source |  |
| Step | Mixing: Mix outdoors with a long stick and the wind at your back, away from the well, children and cattle. Never by hand, and never two products together unless both labels say so. | general farm practice, no source |  |
| Step | Spraying: Walk with the wind at your back. Do not eat, chew or smoke. Do not blow a blocked nozzle with your mouth. | general farm practice, no source |  |
| Step | After: Bathe with soap, wash the clothes apart from the family's, and keep everyone out of the field for as long as the label says. | general farm practice, no source |  |
| Step | If anyone feels giddy, sweats, vomits or cannot see clearly: Stop at once. Take off the clothes, wash the skin with soap and the eyes with plenty of clean water, and go to hospital with the pack. Do not wait for it to pass. Call 108 for the ambulance. | general farm practice, no source |  |
| Not when | Children, pregnant women and anyone who is ill or has a wound should not mix, spray or refill. | general farm practice, no source |  |
| Not when | Do not reuse empty bottles for anything. Rinse, puncture and give them back or bury them as the label says. | general farm practice, no source |  |
| Risk | Wet cloth over the face and torn gloves hold the poison against the skin. Change them. | general farm practice, no source |  |
| Sign | No headache, itching or giddiness that evening, for you or for the person who mixed. | general farm practice, no source |  |
| Cost | Gloves, a mask and glasses cost little next to a day in hospital. | general farm practice, no source |  |
| Not known | This card gives no product names or amounts. Those come only from the label and the extension officer. | general farm practice, no source |  |

## Claim: gypsum cures any salty field

`kn-salty-soil` · claim the proof does not support · proof: Expert advice only · tested: in similar places

| Part | Claim | Source | Correct? (yes / no) |
|---|---|---|---|
| Answer | Not any salty field. Gypsum repairs sodic (alkali) soil. Plain saline soil needs sweet water and a drain, and gypsum alone will not fix it. | [salt-fao-39](https://www.fao.org/4/X5871E/x5871e04.htm), [salt-cssri](https://cssri.res.in/technology/) |  |
| Why this strength | This is how FAO and the national salinity institute separate the two soils. The institute's own test shows the gain on sodic soil. | [salt-fao-39](https://www.fao.org/4/X5871E/x5871e04.htm), [salt-cssri](https://cssri.res.in/technology/), [salt-fgd](https://www.fao.org/fileadmin/user_upload/GSP/GSAS21/048.pdf) |  |
| Tested | Karnal in Haryana for gypsum on sodic soil. The institute says its drainage method for saline land is also used in Andhra Pradesh. | [salt-fgd](https://www.fao.org/fileadmin/user_upload/GSP/GSAS21/048.pdf), [salt-cssri](https://cssri.res.in/technology/) |  |
| Found | On sodic soil, paddy gave 0.33 kg a square metre with mined gypsum and 0.23 without. [One test in soil tanks; Karnal, Haryana; Published 2021] | [salt-fgd](https://www.fao.org/fileadmin/user_upload/GSP/GSAS21/048.pdf) |  |
| Found | Saline soils came right with enough water and drainage alone. Gypsum could speed it up on heavy clay washed with very pure water, such as rain or canal water. [FAO review of field studies; Several countries; Published 1988] | [salt-fao-39](https://www.fao.org/4/X5871E/x5871e04.htm) |  |
| Found | About 2.07 million hectares of sodic land in India have been repaired with gypsum. [Institute's figure; India; Read December 2026] | [salt-cssri](https://cssri.res.in/technology/) |  |
| Step | First: Test the soil and the irrigation water for pH and for EC, which shows how much salt there is. Your eye cannot tell the two soils apart for certain. | general farm practice, no source |  |
| Step | High pH (sodic): water stands, soil is hard when dry: Ask the lab for the gypsum need of your field. Level, bund, spread and mix it in the top soil, then keep water standing so the sodium washes down. | [salt-cssri](https://cssri.res.in/technology/) |  |
| Step | High EC but normal pH (saline): white crust, plants wilt in wet soil: Open a drain first. Then flood with rain or canal water several times and let it drain away. | [salt-fao-39](https://www.fao.org/4/X5871E/x5871e04.htm) |  |
| Step | While it improves: Grow a salt-tolerant paddy variety and dhaincha. Do not leave the field bare in summer. | general farm practice, no source |  |
| Amount | The institute lists 10 to 15 tonnes of gypsum a hectare (about 4 to 6 an acre) for repairing sodic land. ICAR-CSSRI, Karnal, for the alkali soils of north India. Your field needs its own gypsum test. | [salt-cssri](https://cssri.res.in/technology/) |  |
| Not when | Do not buy gypsum before the test. | general farm practice, no source |  |
| Not when | Do not flood without a drain. The salt comes back up as the field dries. | general farm practice, no source |  |
| Not when | Do not mix this up with gypsum for groundnut. That is a much smaller amount, given to fill the pods. | [gypsum-icar-2024](https://epubs.icar.org.in/index.php/IndFarm/article/view/110893) |  |
| Risk | If the borewell water itself is salty or sodic, the problem returns every season. | general farm practice, no source |  |
| Risk | Some fields are both salty and sodic. On heavy clay they may need water, a drain and gypsum, so let the lab decide. | [salt-fao-39](https://www.fao.org/4/X5871E/x5871e04.htm) |  |
| Sign | Water soaks in faster, the crust gets thinner, and the next test shows a lower pH or EC. | general farm practice, no source |  |
| Cost | Drains and tonnes of gypsum are costly. Ask about government help, and talk to the owner first if you rent. | general farm practice, no source |  |
| Not known | How long improvement lasts in fields near the sea, where storms and tides bring salt back. | general farm practice, no source |  |

## Claim: one bottle of nano urea replaces a bag of urea

`kn-nano-urea` · claim the proof does not support · proof: Field trials · tested: in AP

| Part | Claim | Source | Correct? (yes / no) |
|---|---|---|---|
| Answer | The proof does not support a full swap. Paddy held its yield when nano urea replaced a quarter to a third of the urea. When half was replaced it lost yield at most places tested. | [nano-cgiar-2026](https://hdl.handle.net/10568/183733), [nano-karnal](https://doi.org/10.25174/2582-2675/2026/183461), [nano-pau](https://www.downtoearth.org.in/agriculture/dip-in-yield-low-protein-content-pau-field-experiment-finds-several-problems-with-nano-urea-93668) |  |
| Why this strength | Field trials at five paddy places, one of them in AP, set nano urea beside ordinary urea. One of them, in Punjab, we could read only in a news report. | [nano-cgiar-2026](https://hdl.handle.net/10568/183733), [nano-maruteru](https://epubs.icar.org.in/index.php/TJRA/article/view/178958), [nano-karnal](https://doi.org/10.25174/2582-2675/2026/183461), [nano-pau](https://www.downtoearth.org.in/agriculture/dip-in-yield-low-protein-content-pau-field-experiment-finds-several-problems-with-nano-urea-93668) |  |
| Tested | Maruteru in the Godavari zone. Also Varanasi, Guwahati, Karnal and Ludhiana. | [nano-maruteru](https://epubs.icar.org.in/index.php/TJRA/article/view/178958), [nano-cgiar-2026](https://hdl.handle.net/10568/183733), [nano-karnal](https://doi.org/10.25174/2582-2675/2026/183461), [nano-pau](https://www.downtoearth.org.in/agriculture/dip-in-yield-low-protein-content-pau-field-experiment-finds-several-problems-with-nano-urea-93668) |  |
| Found | With two sprays of nano urea, paddy on 66 to 75% of the usual nitrogen yielded as much as on the full amount. On 50% it lost 16 to 19% at Varanasi and 17% at Guwahati. [Trials at 2 places, 2 years each for the loss figures; Varanasi, Uttar Pradesh, and Guwahati, Assam; 2022 to 2024] | [nano-cgiar-2026](https://hdl.handle.net/10568/183733) |  |
| Found | Half the nitrogen with two sprays of nano urea was not clearly below the full amount. But half the nitrogen with no spray did about as well, so the bottle itself added nothing clear. The paper's text and table give different yields. [One trial, 2 seasons, 11 treatments, 3 repeats; Maruteru, Godavari zone, AP; Kharif and rabi 2023-24] | [nano-maruteru](https://epubs.icar.org.in/index.php/TJRA/article/view/178958) |  |
| Found | Replacing 33% of the urea with nano nitrogen kept the yield of basmati paddy. Replacing more lowered it step by step. Wheat held up to 50%. [One trial, 2 years, 8 treatments; Karnal, Haryana; 2021 to 2023] | [nano-karnal](https://doi.org/10.25174/2582-2675/2026/183461) |  |
| Found | Half the usual nitrogen in the soil plus two sprays of nano urea gave 13% less paddy and 21.6% less wheat. [One trial, 2 years; read in a news report on the study; Ludhiana, Punjab; 2020-21 and 2021-22] | [nano-pau](https://www.downtoearth.org.in/agriculture/dip-in-yield-low-protein-content-pau-field-experiment-finds-several-problems-with-nano-urea-93668) |  |
| Found | On top of the full amount of urea, nano urea gave wheat no clear gain over the same urea given at the right time. [One trial, 2 years; Karnal, Haryana; 2020-21 and 2021-22] | [nano-wheat-2023](https://pmc.ncbi.nlm.nih.gov/articles/PMC10593831/) |  |
| Found | The claim: one 500 ml bottle can take the place of a full 45 kg bag of urea. [The maker's claim, as reported in the news; India; Since 2021] | [nano-pau](https://www.downtoearth.org.in/agriculture/dip-in-yield-low-protein-content-pau-field-experiment-finds-several-problems-with-nano-urea-93668) |  |
| Step | If you want to try it: Use it on one small strip, and keep the rest as usual. | general farm practice, no source |  |
| Step | On that strip: Cut no more than about a quarter of the urea, and follow the label. | [nano-cgiar-2026](https://hdl.handle.net/10568/183733), [nano-karnal](https://doi.org/10.25174/2582-2675/2026/183461) |  |
| Step | At harvest: Weigh the strip and an equal strip beside it. Your own numbers are the best answer for your field. | general farm practice, no source |  |
| Step | At the shop: Buy the bottle only if you want to try it, not in place of the urea your crop needs. | general farm practice, no source |  |
| Not when | Do not skip the basal or tillering urea because you bought a bottle. | general farm practice, no source |  |
| Risk | The Punjab team, as the news reported it, saw a bigger drop in the second year and less protein in the grain. | [nano-pau](https://www.downtoearth.org.in/agriculture/dip-in-yield-low-protein-content-pau-field-experiment-finds-several-problems-with-nano-urea-93668) |  |
| Sign | The strip stays as green as the rest, and weighs the same. | general farm practice, no source |  |
| Cost | The bottle plus the labour of spraying. | general farm practice, no source |  |
| Not known | Whether the spray adds anything in delta paddy, or whether the Maruteru field simply needed less urea that year. | [nano-maruteru](https://epubs.icar.org.in/index.php/TJRA/article/view/178958) |  |

## Natural farming with jeevamrutham and mulch

`kn-natural-farming` · works in some conditions · proof: Field trials · tested: in AP

| Part | Claim | Source | Correct? (yes / no) |
|---|---|---|---|
| Answer | In small trial plots in AP it did not lose yield in the first seasons. Nobody has shown yet that this holds for years or on whole farms. | [nf-2022](https://doi.org/10.3390/su14031689), [nf-2023](https://doi.org/10.1007/s13593-023-00884-x) |  |
| Why this strength | One research team ran trials on 28 farms in six districts for three seasons. The first season's trials were managed by the state body that promotes natural farming. | [nf-2023](https://doi.org/10.1007/s13593-023-00884-x), [nf-2022](https://doi.org/10.3390/su14031689) |  |
| Tested | Six districts of Andhra Pradesh across different climates. | [nf-2023](https://doi.org/10.1007/s13593-023-00884-x) |  |
| Found | Yield was higher than with chemical or bought organic inputs when all farms were counted together. It differed by district and by crop. No plot was ploughed, so the chemical plots were not farmed the usual way. [28 farms, 3 seasons; Six districts of AP; Published 2023] | [nf-2023](https://doi.org/10.1007/s13593-023-00884-x) |  |
| Found | No loss of yield in the first season. [20 field experiments; Six districts of AP; Published 2022] | [nf-2022](https://doi.org/10.3390/su14031689) |  |
| Found | The authors think the gain came mainly from the mulch: cooler, moister soil and more earthworms. [The same 28 farms; Six districts of AP; Published 2023] | [nf-2023](https://doi.org/10.1007/s13593-023-00884-x) |  |
| Step | Start small: Try it on a part of the farm you can afford to lose, beside your usual method, with the same variety and sowing date. | general farm practice, no source |  |
| Step | Mulch first: Cover the soil with straw, leaves or a cover crop. The research team thinks this is the part that works. | [nf-2023](https://doi.org/10.1007/s13593-023-00884-x) |  |
| Step | Through the season: Follow the local natural farming resource person for the mixtures. Write down labour as well as yield. | general farm practice, no source |  |
| Step | Each year: Weigh both plots, and test the soil every two or three years to see that it is not running down. | general farm practice, no source |  |
| Not when | Do not change the whole farm in one season, above all if you have a crop loan to repay. | general farm practice, no source |  |
| Not when | Do not feed jeevamrutham to people or animals, and wash hands after handling dung mixtures. | general farm practice, no source |  |
| Risk | Heavy-feeding crops may run short of nitrogen over the years. The trials were too short to show this. | general farm practice, no source |  |
| Risk | It takes more labour, and mulch is hard to find when straw has other buyers. | general farm practice, no source |  |
| Sign | Soft, moist soil with worms under the mulch, and the same weight at harvest as the plot beside it. | general farm practice, no source |  |
| Cost | Little cash, more of the family's work. | general farm practice, no source |  |
| Not known | Results over many years, on whole farms, and checked by a team with no link to the programme. The authors themselves ask for this. | [nf-2023](https://doi.org/10.1007/s13593-023-00884-x) |  |

## Sources

| Id | Source | Read | Licence | Link checked |
|---|---|---|---|---|
| carrijo-2017 | [Rice yields and water use under alternate wetting and drying irrigation: A meta-analysis](https://doi.org/10.1016/j.fcr.2016.12.002). Carrijo, Lundy, Linquist. Field Crops Research, 2017 | abstract | CC BY-NC-ND 4.0; facts cited, text not copied | DOI registered, 2026-12-24 |
| deelstra-2018 | [Enhancing water productivity using alternative rice growing practices: a case study from Southern India](https://doi.org/10.1017/S0021859618000655). Deelstra, Nagothu, Kakumanu, Kaluvai, Kallam. The Journal of Agricultural Science, 2018 | abstract | Facts cited, text not copied | DOI registered, 2026-12-24 |
| awd-telangana | [Alternate wetting and drying irrigation technology in rice](https://epubs.icar.org.in/index.php/IndFarm/article/download/105779/41453/274019). Mote, Praveen Rao, Anitha (PJTSAU, Hyderabad). Indian Farming (ICAR), 2020 | full text | Facts cited, text not copied | 200, 2026-12-24 |
| awd-ap-brief | [Alternate wetting and drying in rice cultivation (AP Series 8)](https://www.nibio.no/en/projects/climaadapt/technical-briefs/_/attachment/inline/89cf553b-6cd4-4235-871d-1fa499f41129:a1f11777f5dfe8add4e297b5197576918002f05b/IWMI%20Book%20Final_AWD.PDF). ClimaAdapt programme, IWMI and WALAMTARI. ClimaAdapt technical briefs, 2014 | full text | Facts cited, text not copied | 200, 2026-12-24 |
| xu-2019 | [Comparing the Grain Yields of Direct-Seeded and Transplanted Rice: A Meta-Analysis](https://doi.org/10.3390/agronomy9110767). Xu, Li, Wang, Xiong. Agronomy, 2019 | abstract | CC BY 4.0 | DOI registered, 2026-12-24 |
| chakraborty-2017 | [A global analysis of alternative tillage and crop establishment practices for economically and environmentally efficient rice production](https://doi.org/10.1038/s41598-017-09742-9). Chakraborty, Ladha, Rana, Jat and others. Scientific Reports, 2017 | abstract | CC BY 4.0 | DOI registered, 2026-12-24 |
| aerr-nsp | [Adoption and impact of water-saving technologies in the Nagarjuna Sagar Project area of Andhra Pradesh](https://epubs.icar.org.in/index.php/AERR/article/view/140984). Balasubramanian, Anbukkani, Nithyashree and others. Agricultural Economics Research Review, 2019 | abstract | Facts cited, text not copied | 200, 2026-12-24 |
| chaudhary-2022 | [Agronomic and Environmental Determinants of Direct Seeded Rice in South Asia](https://doi.org/10.1007/s43615-022-00173-x). Chaudhary, Venkatramanan, Mishra, Sharma. Circular Economy and Sustainability, 2022 | abstract | Facts cited, text not copied | DOI registered, 2026-12-24 |
| ssnm-2021 | [Co-benefits of nutrient management tailored to smallholder agriculture](https://pmc.ncbi.nlm.nih.gov/articles/PMC8429639/). Chivenge, Saito, Bunquin, Sharma, Dobermann. Global Food Security, 2021 | full text | CC BY 4.0 | DOI registered, 2026-12-24 |
| lcc-assam-2026 | [Nitrogen Management in Sali Rice using Leaf Colour Chart](https://doi.org/10.5958/2349-4433.2026.00015.4). Chakravarty. Journal of Krishi Vigyan, 2026 | abstract | Facts cited, text not copied | DOI registered, 2026-12-24 |
| zn-irri-2026 | [Better genes, better fertilizer: closing the gap on rice's hidden hunger problem (the authors' own account of their 2026 study in npj Sustainable Agriculture, which we could not open)](https://ricetoday.irri.org/better-genes-better-fertilizer-closing-the-gap-on-rices-hidden-hunger-problem/). IRRI and AfricaRice (Senthilkumar and others). Rice Today, 2026 | abstract | Facts cited, text not copied | 200, 2026-12-24 |
| zn-ap-2011 | [Zinc response of rice, maize and cotton in farmers' fields of Andhra Pradesh (Zinc Crops Conference)](https://www.fertilizer.org/wp-content/uploads/2023/01/2011_zinccrops2011_nagendra_rao.pdf). Nagendra Rao, Uma Mahesh, Yadav, Rahman, Sekhawat (Nagarjuna Fertilisers). International Fertilizer Association, 2011 | full text | Facts cited, text not copied | 200, 2026-12-24 |
| zn-iiwm-2023 | [Zinc fertilisation in rice crop: Why, when and how](https://epubs.icar.org.in/index.php/IndFarm/article/download/134181/50124/361727). Rautaray, Sucharita (ICAR-Indian Institute of Water Management, Bhubaneswar). Indian Farming (ICAR), 2023 | full text | Facts cited, text not copied | 200, 2026-12-24 |
| zn-bapatla-2023 | [Response of coloured rice cultivars to zinc nutrition](https://epubs.icar.org.in/index.php/TJRA/article/view/178924). Himasri, Anny Mrudhula, Srinivas, Suvarna Latha (Agricultural College, Bapatla). The Journal of Research ANGRAU, 2025 | full text | Facts cited, text not copied | 200, 2026-12-24 |
| heong-irri | [Fear and loathing drive needless insecticide use](https://ricetoday.irri.org/fear-and-loathing-drive-needless-insecticide-use/). Heong (International Rice Research Institute). Rice Today, 2004 | full text | Facts cited, text not copied | 200, 2026-12-24 |
| ali-2017 | [Rice Production without Insecticide in Smallholder Farmer's Field](https://doi.org/10.3389/fenvs.2017.00016). Ali, Bari, Ahmed, Kabir and others. Frontiers in Environmental Science, 2017 | full text | CC BY 4.0 | DOI registered, 2026-12-24 |
| settle-1996 | [Managing Tropical Rice Pests Through Conservation of Generalist Natural Enemies and Alternative Prey](https://doi.org/10.2307/2265694). Settle, Ariawan, Astuti, Cahyana and others. Ecology, 1996 | abstract | Facts cited, text not copied | DOI registered, 2026-12-24 |
| horgan-2022 | [Compatibility of Insecticides with Rice Resistance to Planthoppers as Influenced by the Timing and Frequency of Applications](https://pmc.ncbi.nlm.nih.gov/articles/PMC8880585/). Horgan, Peñalver-Cruz. Insects, 2022 | full text | CC BY 4.0 | DOI registered, 2026-12-24 |
| ysb-mandya | [Influence of weather parameters on the seasonal occurrence of paddy yellow stem borer (Scirpophaga incertulas)](https://doi.org/10.56093/ijas.v94i9.147332). Balaji, Vijaykumar, Shivanna, Naik and others. The Indian Journal of Agricultural Sciences, 2024 | abstract | Facts cited, text not copied | DOI registered, 2026-12-24 |
| ism-ccmb | [CSIR-CCMB's Development and Commercialization of Improved Samba Mahsuri Rice](https://blog.mygov.in/csir-ccmbs-development-and-commercialization-of-improved-samba-mahsuri-rice/). CSIR-CCMB and ICAR-Indian Institute of Rice Research. MyGov India, 2017 | full text | Facts cited, text not copied | 200, 2026-12-24 |
| ism-xa38 | [Incorporation of the novel bacterial blight resistance gene Xa38 into the genetic background of elite rice variety Improved Samba Mahsuri](https://doi.org/10.1371/journal.pone.0198260). Yugander, Sundaram, Singh, Ladhalakshmi and others. PLOS ONE, 2018 | abstract | CC BY 4.0 | DOI registered, 2026-12-24 |
| ism-saltol | [DRR Dhan 58, a Seedling Stage Salinity Tolerant NIL of Improved Samba Mahsuri Shows Superior Performance in Multi-location Trials](https://doi.org/10.1186/s12284-022-00591-3). Rekha, Abhilash Kumar, Gokulan, Koushik and others. Rice, 2022 | abstract | CC BY 4.0 | DOI registered, 2026-12-24 |
| straw-five-sites | [Rice crop residue as fertiliser substitute for enhancing yield and soil health: Identifying the optimum level from multilocation trials in India](https://doi.org/10.3389/fsoil.2025.1649105). Rajendran, Shanmugam, Lakshminarayanan, Aabid Hussain and others. Frontiers in Soil Science, 2025 | full text | CC BY 4.0 | DOI registered, 2026-12-24 |
| straw-nw-2020 | [Responses of Soil Carbon Pools, Enzymatic Activity, and Crop Yields to Nitrogen and Straw Incorporation in a Rice-Wheat Cropping System in North-Western India](https://doi.org/10.3389/fsufs.2020.532704). Sharma, Singh, Kumar. Frontiers in Sustainable Food Systems, 2020 | abstract | CC BY 4.0 | DOI registered, 2026-12-24 |
| straw-irri-2019 | [Rice Straw Incorporation Influences Nutrient Cycling and Soil Organic Matter](https://doi.org/10.1007/978-3-030-32373-8_8). Chivenge, Rubianes, Van Chin, Van Thach and others (IRRI). Sustainable Rice Straw Management, Springer, 2019 | abstract | CC BY 4.0 | DOI registered, 2026-12-24 |
| gm-legumes-2025 | [Residual effect of summer legumes incorporation on soil nutrient status and nutrient use efficiency of kharif rice](https://doi.org/10.3389/fsufs.2025.1535162). Sunil Kumar, Virdia, Patel, Chowdhury and others. Frontiers in Sustainable Food Systems, 2025 | abstract | CC BY 4.0 | DOI registered, 2026-12-24 |
| gm-lateritic | [Complementary effects of green manures, grain legumes and mineral fertilizers in a rice-wheat cropping system in acid lateritic soil](https://agris.fao.org/search/es/records/6472418453aa8c8963037810). R. Ghosh, B.C. Ghosh, M.K. Jana. Thai Journal of Agricultural Science (FAO AGRIS record), 1997 | abstract | Facts cited, text not copied | 200, 2026-12-24 |
| imd-montha | [Agromet advice in Andhra Pradesh during Cyclone Montha](https://mausam.imd.gov.in/imd_latest/contents/agromet/states/Andhra_Pradesh/Chapter3.pdf). India Meteorological Department, agromet units of Andhra Pradesh. India Meteorological Department, 2025 | full text | Facts cited, text not copied | opened and saved earlier the same day; site not reachable at the recheck, 2026-12-24 |
| dte-michaung | [Standing crop in half a million hectares of Andhra's rice bowl may have been affected by Michaung: Expert](https://www.downtoearth.org.in/agriculture/standing-crop-in-half-a-million-hectares-of-andhra-s-rice-bowl-may-have-been-affected-by-michaung-expert-93213). Down To Earth, quoting P V Satyanarayana, ANGRAU. Down To Earth, 2023 | full text | Facts cited, text not copied | 200, 2026-12-24 |
| kms-2026 | [Uniform Specifications of Paddy, Rice and Coarse Grains, Kharif Marketing Season 2026-27](https://www.foododisha.in/Download/uniform-specification-of-paddy-rice-and-coarse-grains.pdf). Department of Food and Public Distribution, Government of India (copy sent by Government of Odisha). Government of India, 2026 | full text | Government document; facts cited | 200, 2026-12-24 |
| lcc-nadia-2004 | [Management of Nitrogen Through the Use of Leaf Color Chart (LCC) and Soil Plant Analysis Development (SPAD) or Chlorophyll Meter in Rice Under Irrigated Ecosystem](https://pmc.ncbi.nlm.nih.gov/articles/PMC5956355/). Maiti, Das, Karak, Banerjee. The Scientific World Journal, 2004 | abstract | CC BY; facts cited, text not copied | DOI registered, 2026-12-24 |
| lcc-bangladesh-2005 | [Leaf Color Chart for Managing Nitrogen Fertilizer in Lowland Rice in Bangladesh](https://doi.org/10.2134/agronj2004.0206). Alam, Ladha, Khan, Foyjunnessa and others. Agronomy Journal, 2005 | abstract | Facts cited, text not copied | DOI registered, 2026-12-24 |
| gm-cuttack-1994 | [Effect of green manuring with dhaincha (Sesbania aculeata) on growth and yield of direct-sown and transplanted rice under intermediate deepwater conditions (0-50 cm)](https://doi.org/10.1017/S0021859600067289). Sharma, Das (Central Rice Research Institute, Cuttack). The Journal of Agricultural Science, 1994 | abstract | Facts cited, text not copied | DOI registered, 2026-12-24 |
| thrips-dppqs | [Management strategies for invasive thrips (Thrips parvispinus) in Chilli (ad-hoc)](https://ppqs.gov.in/sites/default/files/adhoc_management_strategies_on_thrips_parvispinus.pdf). Directorate of Plant Protection, Quarantine and Storage, with ICAR. Government of India, 2022 | full text | Government document; facts cited | 200, 2026-12-24 |
| traps-raichur | [Evaluation of coloured sticky traps for Thrips parvispinus (Karny) management and its impact on chilli yield](https://doi.org/10.51470/plantarchives.2025.v25.no.1.313). Entomology trial, College of Agriculture, Raichur (authors not listed in the record). Plant Archives, 2025 | abstract | Facts cited, text not copied | DOI registered, 2026-12-24 |
| clcv-bengal | [Molecular characterization of whitefly Bemisia tabaci (Genn.) and development of IPM module against chili leaf curl complex](https://indianentomology.org/index.php/ije/article/download/63/501/2174). Ghosal, Das, Kundu. Indian Journal of Entomology, 2022 | abstract | Facts cited, text not copied | DOI registered, 2026-12-24 |
| clcv-lanka | [The Effect of Border Crops and Physical Barriers on Incidence of Chilli Leaf Curl Complex and Associated Insect Populations](https://doi.org/10.4038/sljae.v5i2.131). Sirisena, Devasinghe, Warnasooriya, Wickramasinghe and others. Sri Lankan Journal of Agriculture and Ecosystems, 2024 | abstract | Facts cited, text not copied | DOI registered, 2026-12-24 |
| mulch-pjtsau | [Influence of fertigation levels and drip irrigation levels on yield and quality of rabi chilli under mulch and no mulched conditions](https://epubs.icar.org.in/index.php/TJRP/article/download/181907/67299/541429). Rani, Uma Devi, Madhavi, Avil Kumar and others (PJTSAU, Hyderabad). The Journal of Research PJTSAU, 2023 | full text | Facts cited, text not copied | 200, 2026-12-24 |
| mulch-jabalpur | [Combination effect of mulch and irrigation schedule on performance of Chilli under drip irrigation condition](https://www.phytojournal.com/archives/2020/vol9issue5/PartAK/9-5-405-915.pdf). Maida, Umesh Kumar. Journal of Pharmacognosy and Phytochemistry, 2020 | full text | Facts cited, text not copied | 200, 2026-12-24 |
| aflatoxin-chilli-tn | [Prevalence of aflatoxin contamination in red chilli pepper (Capsicum annum L.) from India](https://doi.org/10.1111/ijfs.15103). Rajendran, Ganapathy, Mallikarjunan, Paranidharan. International Journal of Food Science and Technology, 2021 | abstract | Facts cited, text not copied | DOI registered, 2026-12-24 |
| dryer-haveri | [Postharvest management of fruit rot of chilli using solar tunnel dryer](https://agris.fao.org/search/en/records/65deb90763b8185d9ca9460a). Horticulture Research Station, Haveri, Karnataka. FAO AGRIS record, 2013 | abstract | Facts cited, text not copied | 200, 2026-12-24 |
| dryer-angrau | [Post Harvest Technology Centre, Bapatla: notable achievements (polyhouse solar dryer)](https://angrau.ac.in/downloads/8.PHTC__Bapatla_Notable_Achievements.pdf). Acharya N.G. Ranga Agricultural University. ANGRAU, 2022 | full text | Facts cited, text not copied | 200, 2026-12-24 |
| ipm-khandwa | [Field validation of integrated pest management strategy in Bt cotton (Gossypium hirsutum) under farmers' participatory mode in central India](https://epubs.icar.org.in/index.php/IJAgS/article/download/168748/64966/516104). Birah, Acharya, Khokhar, Anoop Kumar and others (ICAR-NRIIPM). The Indian Journal of Agricultural Sciences, 2026 | full text | Facts cited, text not copied | DOI registered, 2026-12-24 |
| pbw-bandhan | [Mega-field demonstration of management of pink bollworm, Pectinophora gossypiella in rain-fed cotton using mating disruption technology](https://epubs.icar.org.in/index.php/IJPP/article/view/135084). Mayee, Chaudhary, Panchbhai, Annepu, Kapur. Indian Journal of Plant Protection, 2023 | abstract | Facts cited, text not copied | 200, 2026-12-24 |
| pbw-cicr-2026 | [Holistic management strategies of pink bollworm in Bt cotton in north cotton growing zone of India](https://epubs.icar.org.in/index.php/IndFarm/article/download/176474/68096/556143). Satpal Singh, Rishi Kumar, Waghmare (ICAR-Central Institute for Cotton Research). Indian Farming (ICAR), 2026 | full text | Facts cited, text not copied | 200, 2026-12-24 |
| pbw-resistance | [Pink bollworm, Pectinophora gossypiella (Saunders) (Lepidoptera: Gelechiidae) survival on transgenic cotton in India](https://doi.org/10.1186/s41938-021-00393-7). Chinna Babu Naik, Subbireddy, Kranthi, Nagrare and others. Egyptian Journal of Biological Pest Control, 2021 | abstract | CC BY 4.0 | DOI registered, 2026-12-24 |
| gap-anantapur | [On-Farm Demonstrations with a Set of Good Agricultural Practices (GAPs) Proved Cost-Effective in Reducing Pre-Harvest Aflatoxin Contamination in Groundnut](https://doi.org/10.3390/agronomy8020010). Parimi, Kotamraju, Sudini (ICRISAT). Agronomy, 2018 | full text | CC BY 4.0 | DOI registered, 2026-12-24 |
| seed-kurnool | [Increased adoption of seed treatment for groundnut disease management through farmer participatory evaluation: A micro study in Kurnool District of Andhra Pradesh](https://epubs.icar.org.in/index.php/JAEM/article/download/170770/62024/484974). Ravinder Reddy, Gurava Reddy, Thirupathi Reddy, Wani (ICRISAT). MANAGE Extension Research Review, 2008 | full text | Facts cited, text not copied | 200, 2026-12-24 |
| seed-iior | [A Novel biopolymer-based T. harzianum, (Th4d) - a viable alternative to chemical seed treatment for management of collar rot of groundnut](https://doi.org/10.56739/jor.v40ispecialissue.145593). Lakshmi Prasanna, Prasad, Chandrika (ICAR-Indian Institute of Oilseeds Research, Hyderabad). Journal of Oilseeds Research, 2023 | abstract | Facts cited, text not copied | DOI registered, 2026-12-24 |
| bag-nuzvid | [Study on the Effect of Pre-harvest Fruit Bagging for Enhancing Fruit Quality in Mango cv. Baneshan](https://doi.org/10.23910/2/2026.6753a). Rani, Rajyalaksmi, Lakshmi, Sravanthi and others (Mango Research Station, Nuzvid, Dr YSR Horticultural University). International Journal of Economic Plants, 2026 | full text | Facts cited, text not copied | DOI registered, 2026-12-24 |
| bag-benishan | [Assessment of pre harvest fruit bagging to manage pests of mango (Mangifera indica L.) cv. Benishan](https://epubs.icar.org.in/index.php/IJPP/article/view/153288). Ravuri, Deva, Jyosthna, Nagamani, Raghavendra. Indian Journal of Plant Protection, 2024 | abstract | Facts cited, text not copied | 200, 2026-12-24 |
| fly-verghese | [Economic evaluation of the integrated management of the oriental fruit fly Bactrocera dorsalis (Diptera: Tephritidae) in mango in India](https://doi.org/10.1016/S0261-2194(03)00087-5). Verghese, Tandon, Stonehouse. Crop Protection, 2004 | abstract | Facts cited, text not copied | DOI registered, 2026-12-24 |
| gypsum-icar-2024 | [Soil ameliorant gypsum can improve pod yield of groundnut (Arachis hypogaea)](https://epubs.icar.org.in/index.php/IndFarm/article/view/110893). Kadirimangalam, Sawargaonkar, Choudhary (ICRISAT, Hyderabad). Indian Farming (ICAR), 2024 | full text | Facts cited, text not copied | 200, 2026-12-24 |
| faw-kvk-raigarh | [Fall armyworm management in maize](https://epubs.icar.org.in/index.php/IndFarm/article/download/116540/45263/304404). Singh, Patel, Paikra (Krishi Vigyan Kendra, Raigarh). Indian Farming (ICAR), 2021 | full text | Facts cited, text not copied | 200, 2026-12-24 |
| faw-zimbabwe | [Understanding the factors influencing fall armyworm (Spodoptera frugiperda J.E. Smith) damage in African smallholder maize fields and quantifying its impact on yield. A case study in Eastern Zimbabwe](https://doi.org/10.1016/j.cropro.2019.01.028). Baudron, Zaman-Allah, Chaipa, Chari and others (CIMMYT). Crop Protection, 2019 | abstract | CC BY-NC-ND 4.0; facts cited, text not copied | DOI registered, 2026-12-24 |
| rhizobium-ethiopia | [Additive yield response of chickpea (Cicer arietinum L.) to rhizobium inoculation and phosphorus fertilizer across smallholder farms in Ethiopia](https://doi.org/10.1016/j.agee.2018.01.035). Wolde-meskel, van Heerwaarden, Abdulkadir, Kassa and others. Agriculture, Ecosystems and Environment, 2018 | full text | CC BY 4.0 | DOI registered, 2026-12-24 |
| blackgram-aduthurai | [Impact of conservation tillage practices on the growth and yield of blackgram (Vigna mungo) in rice (Oryza sativa)-blackgram cropping system](https://doi.org/10.56093/ijas.v93i4.101263). Subrahmaniyan, Senthilkumar, Veeramani (Tamil Nadu Rice Research Institute). The Indian Journal of Agricultural Sciences, 2023 | full text | Facts cited, text not copied | DOI registered, 2026-12-24 |
| foliar-chickpea | [Foliar application of nitrogenous fertilizers for improved productivity of chickpea under rainfed conditions](https://agris.fao.org/search/en/records/647369812c1d629bc980a3d0). Study indexed by FAO AGRIS. FAO AGRIS record, 2012 | abstract | Facts cited, text not copied | 200, 2026-12-24 |
| foliar-blackgram-meerut | [Effect of seed rates and foliar spray of urea on performance of blackgram (Vigna mungo) varieties](https://epubs.icar.org.in/index.php/IJAgS/article/download/10063/4542/20979). Verma, Yadav, Dhyani, Tomar. The Indian Journal of Agricultural Sciences, 2011 | full text | Facts cited, text not copied | 200, 2026-12-24 |
| hermetic-meta | [Comparative utility of hermetic and conventional grain storage bags for smallholder farmers: a meta-analysis](https://doi.org/10.1002/jsfa.12934). Ngoma, Monjerezi, Leslie, Mvumi, Harvey, Matumba. Journal of the Science of Food and Agriculture, 2023 | abstract | CC BY-NC; facts cited, text not copied | DOI registered, 2026-12-24 |
| hermetic-bapatla | [Evaluation of hermetic storage bags for the management of pulse beetle, Callosobruchus maculatus (Fab.) in chickpea](https://doi.org/10.58537/jorangrau.2023.51.4.02). Chaithanya, Madhumathi, Chiranjeevi, Krishnam Raju and others (Agricultural College, Bapatla). The Journal of Research ANGRAU, 2024 | abstract | Facts cited, text not copied | DOI registered, 2026-12-24 |
| turmeric-iisr-2016 | [Processing of turmeric (Curcuma longa) by different curing methods and its effect on quality](https://doi.org/10.56093/ijas.v86i5.58358). Jayashree, John Zachariah (ICAR-Indian Institute of Spices Research). The Indian Journal of Agricultural Sciences, 2016 | abstract | Facts cited, text not copied | DOI registered, 2026-12-24 |
| turmeric-indhort | [Post-harvest processing in medicinal turmeric](https://epubs.icar.org.in/index.php/IndHort/article/download/144777/52894/472702). Thounaojam, Chaudhary, Patel, Solanki, Chavda. Indian Horticulture (ICAR), 2023 | full text | Facts cited, text not copied | 200, 2026-12-24 |
| graft-tanzania | [Boosting Tomato Resilience in Tanzania: Grafting to Combat Bacterial Wilt and Abiotic Stress](https://doi.org/10.3390/horticulturae10040338). Msabila, Nordey, Ernest, Mlowe and others. Horticulturae, 2024 | abstract | CC BY 4.0 | DOI registered, 2026-12-24 |
| graft-tamilnadu | [Integrating grafting and bio-inputs for sustainable management of root knot nematode, Meloidogyne incognita, in tomato cultivation](https://doi.org/10.3389/fpls.2025.1623444). Nagachandrabose, Shanthi, Shanmugam, Elaiyabharathi and others. Frontiers in Plant Science, 2025 | full text | CC BY 4.0 | DOI registered, 2026-12-24 |
| wilt-coimbatore | [Integrated disease management strategies for sustainable tomato cultivation in bacterial wilt-endemic region of Tamil Nadu](https://hdl.handle.net/10568/181096). Sheneka, Angappan, Karthikeyan, Thiribhuvanamala and others. Plant Science Today, 2025 | full text | CC BY 4.0 | 200, 2026-12-24 |
| cover-khagaria | [Effect of Banana Bunch Covering Technology on Fruit Production, Fruit Quality, and Damage by the Scarring Beetle](https://doi.org/10.46852/0424-2513.3.2026.6). Rani (Krishi Vigyan Kendra, Khagaria). Economic Affairs, 2026 | abstract | Facts cited, text not copied | DOI registered, 2026-12-24 |
| cover-raipur | [Effect of different bunch covering materials for improving fruit yield and quality of Banana (Musa paradisiaca)](https://doi.org/10.33545/26174693.2024.v8.i5b.1060). Ashutosh, Sahu, Prabhakar Singh, Maksudan. International Journal of Advanced Biochemistry Research, 2024 | abstract | Facts cited, text not copied | DOI registered, 2026-12-24 |
| cover-indhort | [Banana mulching, sleeving and nutrient pouch feeding technology](https://epubs.icar.org.in/index.php/IndHort/article/download/105328/41202/272724). Tushar Umedbhai Patel. Indian Horticulture (ICAR), 2020 | full text | Facts cited, text not copied | 200, 2026-12-24 |
| shc-igc-2019 | [Can information help reduce imbalanced application of fertilisers in India: Experimental evidence from Bihar](https://www.theigc.org/wp-content/uploads/2019/11/Fishman-et-al-Policy-Brief-2019.pdf). Fishman, Kishore, Rothler, Ward, Singh, Jha. International Growth Centre, policy brief 34104, 2019 | full text | Facts cited, text not copied | 200, 2026-12-24 |
| shc-gars | [Confidence and Information Usage: Evidence from Soil Testing in India (draft of 6 September 2022)](https://jaredgars.github.io/papers/Confidence_draft.pdf). Gars, Fishman, Kishore, Rothler, Ward. Author's website; not yet in a journal in the copy read, 2022 | full text | Facts cited, text not copied | 200, 2026-12-24 |
| germ-nisst-2025 | [Low-Cost, Farmer-Friendly Substrates for Seed Germination Testing: Evidence across Major Field Crops](https://epubs.icar.org.in/index.php/SR/article/view/174715). Kalyani Kumari, Kalyanrao, Vinesh, Anjani Kumar Singh and others (ICAR-NISST). Seed Research, 2025 | full text | Facts cited, text not copied | 200, 2026-12-24 |
| ragdoll-ucd | [Seed Germination Testing (Ragdoll)](https://epakag.ucdavis.edu/vocational_training/factsheets/fs-seed-germination-test-ragdoll.pdf). University of California, Davis. UC Davis fact sheet, 2015 | full text | Facts cited, text not copied | 200, 2026-12-24 |
| imscs-2013 | [Indian Minimum Seed Certification Standards](https://agriculture.hp.gov.in/wp-content/uploads/2022/03/INDIAN_MINIMUM_SEED_CERTIFICATION_STANDARDS.pdf). Central Seed Certification Board, Government of India. Government of India, 2013 | full text | Government document; facts cited | 200, 2026-12-24 |
| mancini-2005 | [Acute Pesticide Poisoning among Female and Male Cotton Growers in India](https://doi.org/10.1179/oeh.2005.11.3.221). Mancini, van Bruggen, Jiggins, Ambatipudi and others. International Journal of Occupational and Environmental Health, 2005 | abstract | Facts cited, text not copied | DOI registered, 2026-12-24 |
| mancini-thesis | [Impact of Integrated Pest Management Farmer Field Schools on health, farming systems, the environment, and livelihoods of cotton growers in Southern India](https://edepot.wur.nl/121783). Mancini (Wageningen University). Doctoral thesis, 2006 | full text | Facts cited, text not copied | 200, 2026-12-24 |
| ppe-meta-2024 | [Inadequate Personal Protective Equipment Factors and Odds Related to Acute Pesticide Poisoning: A Meta-Analysis Report](https://doi.org/10.3390/ijerph21030257). Nguyen, Tsai. International Journal of Environmental Research and Public Health, 2024 | full text | CC BY 4.0 | DOI registered, 2026-12-24 |
| ppe-telangana | [Mitigation of pesticide residue levels in the exposed dermal regions of occupationally exposed farmworkers by use of personal protective equipment](https://doi.org/10.3389/fpubh.2023.1232149). Lari, Vanka, Jee, Pandiyan and others. Frontiers in Public Health, 2023 | full text | CC BY 4.0 | DOI registered, 2026-12-24 |
| salt-fao-39 | [Salt-Affected Soils and their Management (FAO Soils Bulletin 39)](https://www.fao.org/4/X5871E/x5871e04.htm). Abrol, Yadav, Massoud (FAO). FAO, 1988 | full text | Facts cited, text not copied | 200, 2026-12-24 |
| salt-cssri | [Technologies: gypsum for sodic soil, and sub-surface drainage for waterlogged saline land](https://cssri.res.in/technology/). ICAR-Central Soil Salinity Research Institute, Karnal. ICAR-CSSRI website, 2026 | full text | Facts cited, text not copied | 200, 2026-12-24 |
| salt-fgd | [Utilization of Flue Gas Desulfurization (FGD) Gypsum in Reclamation of Sodic soil](https://www.fao.org/fileadmin/user_upload/GSP/GSAS21/048.pdf). Sundha, Basak, Rai, Mukhopadhyay and others (ICAR-CSSRI). FAO Global Symposium on Salt-affected Soils, 2021 | full text | Facts cited, text not copied | 200, 2026-12-24 |
| nano-pau | [Dip in yield, low protein content: PAU field experiment finds several problems with nano urea](https://www.downtoearth.org.in/agriculture/dip-in-yield-low-protein-content-pau-field-experiment-finds-several-problems-with-nano-urea-93668). Down To Earth, on work by Sikka and Kalia, Punjab Agricultural University. Down To Earth, 2024 | full text | Facts cited, text not copied | 200, 2026-12-24 |
| nano-karnal | [Effects of Nano-nitrogen Substitution and Precision Scheduling on Soil Available Macronutrients, Nitrate Leaching, and Yield Attributes in A Rice-Wheat Cropping System](https://doi.org/10.25174/2582-2675/2026/183461). Rani, Malik, Kumar, Bhardwaj (ICAR-CSSRI, Karnal). Journal of Cereal Research, 2026 | full text | Facts cited, text not copied | DOI registered, 2026-12-24 |
| nano-wheat-2023 | [Boosting wheat yield, profitability and NUE with prilled and nano urea in conservation tillage](https://pmc.ncbi.nlm.nih.gov/articles/PMC10593831/). Nitesh Kumar, Tripathi, Yadav, Samota and others (ICAR-IIWBR). Scientific Reports, 2023 | full text | CC BY 4.0 | 200, 2026-12-24 |
| nf-2023 | [Natural farming improves crop yield in SE India when compared to conventional or organic systems by enhancing soil quality](https://doi.org/10.1007/s13593-023-00884-x). Duddigan, Shaw, Sizmur, Gogu and others. Agronomy for Sustainable Development, 2023 | abstract | CC BY 4.0 | DOI registered, 2026-12-24 |
| nf-2022 | [Impact of Zero Budget Natural Farming on Crop Yields in Andhra Pradesh, SE India](https://doi.org/10.3390/su14031689). Duddigan, Collins, Hussain, Osbahr and others. Sustainability, 2022 | abstract | CC BY 4.0 | DOI registered, 2026-12-24 |
| foliar-coimbatore | [Refinement of Nutrient Management Techniques for Growth, Yield and Nutrient Uptake of Rice Fallow Blackgram](https://masujournal.org/store_file/archive/96-1-6-163-166.pdf). Geetha, Velayutham (Tamil Nadu Agricultural University). Madras Agricultural Journal, 2009 | full text | Facts cited, text not copied | 200, 2026-12-24 |
| foliar-naira | [Effect of Irrigation and Foliar Nutrition on Yield and Economics of Rice Fallow Blackgram (the authors' manuscript was read)](https://doi.org/10.9734/ijecc/2024/v14i114580). Ganesh, Amarajyothi, Rao, Naidu (Agricultural College, Naira, ANGRAU). International Journal of Environment and Climate Change, 2024 | full text | Facts cited, text not copied | DOI registered, 2026-12-24 |
| nano-maruteru | [Effect of nano fertilizer on growth, yield, nitrogen uptake and economics of rice in alluvial soils of Godavari zone of Andhra Pradesh](https://epubs.icar.org.in/index.php/TJRA/article/view/178958). Ramesh Babu, Srinivas, Dakshinamurthy, Sreenivas and others (RARS Maruteru, ANGRAU). The Journal of Research ANGRAU, 2025 | full text | Facts cited, text not copied | 200, 2026-12-24 |
| nano-cgiar-2026 | [Assessing the scope for nano-urea to reduce nitrogen inputs while maintaining rice yields in India](https://hdl.handle.net/10568/183733). Peramaiyan, Reddy, Kumar, Srivastava and others. Frontiers in Sustainable Food Systems, 2026 | abstract | Facts cited, text not copied | DOI registered, 2026-12-24 |

Reviewer (name and qualification): ____________________  Date: ____________
