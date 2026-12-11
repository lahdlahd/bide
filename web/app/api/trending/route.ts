import { trending, usingMock } from "@/lib/coingecko";
import { fail, json } from "@/lib/http";
import { rateLimit } from "@/lib/ratelimit";

export async function GET(req: Request) {
  const limited = await rateLimit(req, "read");
  if (limited) return limited;
  try {
    return json({ tokens: await trending(), mock: usingMock() });
  } catch (e) {
    return fail(e);
  }
}
