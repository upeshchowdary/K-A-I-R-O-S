/** Reads and paints satellite squares away from the page, so that the lens never stutters. */
import { make, type Answer, type Ask } from "./squares";
const port = self as unknown as { postMessage: (a: Answer, give?: Transferable[]) => void; onmessage: ((e: MessageEvent<Ask>) => void) | null };
port.onmessage = ({ data }) => {
  make(data).then((r) => port.postMessage({ id: data.id, ...r }, [r.picture]), (e: unknown) => port.postMessage({ id: data.id, wrong: String(e) }));
};
