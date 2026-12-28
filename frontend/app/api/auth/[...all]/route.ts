import { authFor } from "@/lib/auth/server";

/** Everything about accounts goes through here: sign in, sign up, codes, Google and back, who am I, sign out. */
async function handle(req: Request): Promise<Response> {
  const auth = await authFor(req.headers.get("host") ?? "");
  if (!auth) return Response.json({ code: "NOT_SET_UP" }, { status: 503, headers: { "cache-control": "no-store" } });
  const res = await auth.handler(req), out = new Response(res.body, res); out.headers.set("cache-control", "no-store"); return out;
}
export { handle as GET, handle as POST };
