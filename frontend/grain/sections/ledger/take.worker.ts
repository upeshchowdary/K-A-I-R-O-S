/** Works out the take away from the page: on a phone it lasts a second or more, and it fell in the middle of the scroll towards this scene. */
import { random } from "../../lib/random";
import { rehearse, type Plan } from "./table";
const post = self as unknown as { postMessage(m: unknown, t?: Transferable[]): void };
self.onmessage = (e: MessageEvent<Plan>) => { const t = rehearse(e.data, random(21)); post.postMessage(t, [t.data.buffer as ArrayBuffer]); };
export {};
