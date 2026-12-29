/** Signs only the maps page needs, drawn like the shared set: 24 grid, 1.75 line, round ends. */
const D = {
  find: "M10.800 17.600a6.800 6.800 0 1 0 0-13.600 6.800 6.800 0 0 0 0 13.600zM16 16l4 4",
  close: "M6.500 6.500l11 11M17.500 6.500l-11 11",
  me: "M20 4L3.800 10.800l6.900 2.500 2.500 6.900z",
  plus: "M12 5.500v13M5.500 12h13",
  minus: "M5.500 12h13",
} as const;
export const Sign = ({ name, size = 21 }: { name: keyof typeof D; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={D[name]} /></svg>
);
