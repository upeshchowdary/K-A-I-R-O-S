/** Reads and paints satellite squares away from the page, so that the lens never stutters. */
import { make, type Answer, type Ask, type Stop } from "./squares";
const port = self as unknown as { postMessage: (a: Answer, give?: Transferable[]) => void; onmessage: ((e: MessageEvent<Ask | Stop>) => void) | null };
const going = new Map<number, AbortController>();
port.onmessage = ({ data }) => {
  if ("stop" in data) { going.get(data.stop)?.abort(); going.delete(data.stop); return; }
  const job = new AbortController();
  going.set(data.id, job);
  void make(data, job.signal).then((r) => port.postMessage({ id: data.id, ...r }, [r.picture]), (e: unknown) => port.postMessage({ id: data.id, wrong: String(e) })).finally(() => going.delete(data.id));
};
