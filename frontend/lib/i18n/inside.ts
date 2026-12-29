import { desk } from "./inside-desk";
import { stage } from "./inside-stage";
import { kit } from "./inside-kit";
import { farm } from "./inside-farm";
import { trade } from "./inside-trade";
import { supply } from "./inside-supply";
import { help } from "./inside-help";
import { maps } from "./inside-maps";
import { land } from "./inside-land";
import { tour } from "./inside-tour";

/** Words on the inside pages. Short, plain, the way a neighbour would say it. */
export const inside = {
  desk,
  stage,
  kit,
  farm,
  trade,
  supply,
  help,
  maps,
  land,
  tour,
  nav: {
    label: "Main pages",
    skip: "Skip to the page",
    home: "KAIROS, home",
    today: "Today", farm: "My farm", maps: "Maps", markets: "Markets", money: "Money", more: "More",
    inputs: "Inputs", eye: "Eye", plans: "Compare plans", schemes: "Schemes", knowledge: "Knowledge", actions: "Actions", data: "My data",
    ask: "Ask KAIROS",
  },
  today: {
    page: "Today",
    done: "Done", undo: "Undo", later: "Later",
    finished: "All done for now", finishedNote: "The next job will show here when it is time.",
    wind: "Wind {n} km/h",
    sky: ["Clear", "Some cloud", "Cloudy", "Rain"],
    weatherWait: "Reading the weather", weatherFail: "Weather did not load",
    slider: "Hours ahead. Slide to see the weather and when to spray",
    now: "Now",
    spray: { good: "Good to spray", rain: "Rain coming, do not spray", wind: "Too windy to spray", still: "Air too still to spray", dark: "Too dark to spray", hot: "Too hot to spray", unknown: "Not known for this hour", later: "No hourly forecast this far" },
    tabs: { sell: "Sell", prices: "Prices", costs: "Costs", ahead: "Week" }, tabsLabel: "The business behind it",
    soFar: "so far", planEnd: "{end} when the north field sells", reads: "Now {now}, aim for {aim}", open: "Open {field}", sampleFarm: "Sample farm",
    sprayUntil: "Good to spray until {time}", sprayFrom: "Good again {time}",
    didJob: "{job}: done", movedTo: "Moved to {when}", backToNow: "Back to now", late: "Late", windGust: "Wind {n}, gusts {g} km/h",
    week: "This week", allJobs: "All jobs", weekEmpty: "Nothing else this week",
    markDone: "Mark done: {job}",
    money: "Left this season", moneyNote: "from {sold} sold, {spent} spent",
    price: "Best paddy price", priceNote: "{place}, {km} km away", per: "a quintal", sample: "sample",
    chart: "Price at {place} over five weeks",
    asTable: "Table", asChart: "Chart",
    colDay: "Day", colWhat: "What", colLeft: "Profit so far", colWay: "Way to sell", colPrice: "Price a quintal", colCost: "Costs", colKept: "You keep", colShare: "Share",
    season: "Profit this season", seasonNote: "{left} so far.", seasonEnd: "{end} if the north field sells as planned.",
    planned: "planned", ifSold: "planned", keyDone: "Recorded", keyPlan: "Planned", keyRange: "Likely end, {lo} to {hi}",
    sold: "Sold", spent: "Spent", loan: "Loan due {day}",
    sell: "Where to sell the north field", sellTwist: "{best} pays {less} less a quintal than {yard}, yet you keep {more} more.", sellBest: "{best}: you keep {more} more than at {yard}.",
    sellRow: "{price} a quintal, {cost} in costs", kept: "You keep", costsWord: "Transport, drying, fees",
    ways: { mill: "The mill at your gate", tenali: "Tenali yard", store: "Store a month, then Guntur", guntur: "Guntur yard" } as Record<string, string>,
    prices: "Paddy prices, five weeks", samplePrices: "Sample prices", pricesUp: "{yard} pays {price}, up {by}.", pricesDown: "{yard} pays {price}, down {by}.", yards: "Yards", closed: "Closed",
    costs: "Where the money went", costsNote: "{part} took {share}% of it.", costsOf: "Costs took {share} of every 100 rupees you sold.",
    fields: "Your fields", colField: "Field", colCrop: "Crop", colGreen: "Growth from above", colLast: "Last measured", colNext: "Next job",
    acre: "{n} acre", cropDay: "day {n}", ripe: "ripe", resting: "Resting", greener: "Greener", onePicture: "One clear picture", cloud: "Cloudy since", noPicture: "Too small to see", notRecorded: "Not recorded", nothing: "Nothing due",
    readings: { "Standing water depth": "water depth", "Grain moisture (hand meter, sample)": "grain moisture", "Tillers per hill (count of 5 hills)": "shoots a plant" } as Record<string, string>,
    ahead: "The week ahead", dry: "No rain all week", wet: "Heavy rain from {day}", shower: "A little rain on {day}", dryDay: "dry", weatherFrom: "Forecast for Vijayawada, Open-Meteo", again: "Try again",
    farm: "Sample farm, Kharif 2026", addExpense: "Add expense", addSale: "Add sale",
    parts: { inputs: "Seed and fertiliser", labour: "Labour", transport: "Transport", irrigation: "Water", interest: "Loan interest", harvest: "Harvest", other: "Other", left: "Yours" } as Record<string, string>,
  },
  jobs: {
    "tsk-drain": { short: "Lower the water", title: "Lower the water in the canal-side field", note: "It stands at 5 cm. Bring it to 2 or 3 before the fertiliser goes on." },
    "tsk-moisture": { short: "Test the grain", title: "Test the grain in the north field", note: "It was 21% wet. Book the harvester when it falls to 20." },
    "tsk-weeds": { short: "Walk the east field", title: "Walk the east field for weeds and pests", note: "Clouds hid it from the last satellite picture." },
    "tsk-ledger": { short: "Write down the sale", title: "Write down the palm-row sale", note: "₹30,000 is still waiting for its receipt." },
  } as Record<string, { short: string; title: string; note: string }>,
};
