import { trending, usingMock } from "@/lib/coingecko";
import { fail, json } from "@/lib/http";

export async function GET() {
  try {
    return json({ tokens: await trending(), mock: usingMock() });
  } catch (e) {
    return fail(e);
  }
}
