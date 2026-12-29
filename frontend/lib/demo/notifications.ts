import type { LText } from "./types";
export interface DemoNotification { id: string; date: string; kind: "task" | "market" | "action" | "weather" | "group"; title: LText; href: string }
export const NOTIFICATIONS: DemoNotification[] = [
  { id: "ntf-task", date: "2026-12-06T02:30:00Z", kind: "task", href: "/app/farm/tasks", title: { en: "Tomorrow: lower water in the Canal-side field before top-dressing", te: "రేపు: కాలువ పక్క పొలంలో నీరు తగ్గించండి", hi: "कल: नहर किनारे खेत में पानी कम करें" } },
  { id: "ntf-action", date: "2026-12-05T11:00:00Z", kind: "action", href: "/app/actions/act-harvest-transport", title: { en: "Transport booking needs reconciliation (demo)", te: "రవాణా బుకింగ్ సరిచూడాలి (డెమో)", hi: "परिवहन बुकिंग का मिलान ज़रूरी (डेमो)" } },
  { id: "ntf-weather", date: "2026-12-06T01:00:00Z", kind: "weather", href: "/app/farm/weather", title: { en: "Demo rain advisory for 9–10 Dec", te: "డిసెంబర్ 9–10 డెమో వర్ష సూచన", hi: "9–10 दिसंबर डेमो बारिश सलाह" } },
];
