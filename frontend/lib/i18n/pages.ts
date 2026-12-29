import { inside } from "./inside";
import { outlook } from "./outlook";
import { supply } from "./supply";

/** The words the farm pages use, and nothing else: this file is downloaded with every one of them. en.ts holds the rest, for the server. */
export const pages = { inside, outlook, supply };
type Widen<T> = T extends string ? string : { [K in keyof T]: Widen<T[K]> };
export type Words = Widen<typeof pages>;
