/** One set of signs: 24 grid, 1.75 line, round ends. */
const D = {
  today: "M4 17h16M7 17a5 5 0 0 1 10 0M12 5v3M5.600 9.600l1.600 1.600M18.400 9.600l-1.600 1.600",
  farm: "M4 7.500l8-3.500 8 3.500v9L12 20l-8-3.500zM4 7.500l8 3.500 8-3.500M12 11v9",
  maps: "M12 21s6.500-5.700 6.500-11a6.500 6.500 0 0 0-13 0C5.500 15.300 12 21 12 21zM12 12.300a2.300 2.300 0 1 0 0-4.600 2.300 2.300 0 0 0 0 4.600z",
  markets: "M4 17l5.500-6 4 3.500L20 7M15.500 7H20v4.500",
  more: "M5 8h14M5 16h14",
  mic: "M12 3.500a3 3 0 0 0-3 3v4.500a3 3 0 0 0 6 0V6.500a3 3 0 0 0-3-3zM5.500 11a6.500 6.500 0 0 0 13 0M12 17.500V20.500",
  check: "M5.500 12.500l4.300 4.300L18.500 7.500",
  arrow: "M7 17L17 7M8.500 7H17v8.500",
} as const;
export type IconName = keyof typeof D;
export const Icon = ({ name, size = 22, className }: { name: IconName; size?: number; className?: string }) => (
  <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={D[name]} pathLength={1} /></svg>
);
