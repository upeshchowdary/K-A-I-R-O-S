// The official Earth Engine client ships no type definitions. It is used server-side only,
// through the small promise wrappers in lib/maps/server/earthengine.ts.
declare module "@google/earthengine" {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const ee: any;
  export default ee;
}
