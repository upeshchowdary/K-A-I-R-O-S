/** Words for the part of Today a farmer reads first: the work, the weather, the price. */
export const stage = {
  parts: { sell: "Sell", money: "Money", crop: "Crop and stock" },
  units: { name: "Price for", bag: "75 kg bag", q: "Quintal", perBag: "a bag", perQ: "a quintal" },
  brief: {
    next: "Next job", when: "{day} at {time}.", none: "Nothing is due today", noneNote: "A good day to walk your fields.", done: "Done", undo: "Undo", listen: "Listen", stop: "Stop",
    spray: "Good to spray {day}, {from} to {to}", noSpray: "No good hours to spray in the next two days", dry: "Dry until {day}, then {rain}", dryAll: "No rain for the next {n} days", wetNow: "{rain} today",
    offer: "Best offer {price} {unit}, {who}", rains: { drops: "a little rain", light: "light rain", rain: "rain", heavy: "heavy rain" }, plant: "Your four fields in their true shapes. Each plant is 10 square metres, bending in the wind of this hour.",
  },
  hours: { title: "Now to tomorrow evening", now: "Now", good: "Good to spray", rain: "Rain likely", source: "Live forecast, Open-Meteo, Vijayawada" },
  days: { title: "Ten days ahead", harvest: "If the grain is ready, cut the north field before then.", harvestAll: "Good days to cut and dry the north field.", band: "Dry enough to cut and dry", rain: "Rain", dry: "Dry", today: "Today", mm: "{n} mm", high: "Highest", low: "Lowest" },
  offers: { title: "Sell the north field", lead: "{a} leaves you {n} more than {b}.", though: "{a} leaves you {n} more than {b}, though it pays {x} less {unit}.", guess: "About {n} bags", govt: "Government centre", names: { mill: "The mill", tenali: "Tenali yard", store: "storing for a month", guntur: "Guntur yard", govt: "the government centre" } as Record<string, string>, row: "{price} {unit}, {day}", dryTo: "Grain must be at {n}% water or less", line: "Each line is one 75 kg bag", eaten: "Eaten by costs", keep: "You keep", bags: "{a} of {b} bags", yours: "{a} of {b} bags are yours.", basis: "The price is the government's for 2026-27. Transport and drying are sample figures.", lossDry: "{n}% of the weight goes when the grain is dried to {m}% water." },
  board: { title: "Today's prices", all: "Every yard pays less than the government price.", some: "{n} of {m} yards pay less than the government price.", none: "Every yard pays more than the government price.", govt: "Government {price}", low: "Lowest in five weeks", today: "Today", week: "{by} this week", source: "Government price for 2026-27, common paddy. Grade A gets {more} more {unit}. Yard prices are sample data.", history: "Last five weeks" },
  moist: { title: "Water in the grain", now: "{n}% now", limit: "{n}% or less", limitNote: "for the government centre" },
  look: { title: "Is the crop sick?", note: "Walk in and look at a few plants. If a leaf looks like one of these, take a photo.", photo: "Take a photo", signs: [{ id: "blast", name: "Blast", see: "Pointed spots, grey in the middle" }, { id: "brown", name: "Brown spot", see: "Small round brown spots" }, { id: "blight", name: "Leaf blight", see: "Yellow stripes from the tip or edge" }, { id: "sheath", name: "Sheath blight", see: "Big oval patches low on the stem" }] },
  green: { up: "Greener", down: "Paler", same: "The same", one: "One picture so far" },
  cost: "Growing a bag cost you {a}. It sells for about {b}.",
};
