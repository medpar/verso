/** DeepL does not accept calls from a browser, so this passes them on with the key that the person has in theirs. */
import { fromElsewhere, refuse, toDeepl } from "../server/relay.js";

export const config = { regions: ["fra1"] };

async function pass(request: Request): Promise<Response> {
  const key = request.headers.get("x-deepl-key") ?? "";
  if (fromElsewhere(request)) return refuse(403, "Not allowed from here");
  if (!/^[\w:-]{20,80}$/.test(key)) return refuse(401, "Missing DeepL key");
  return toDeepl(request, key);
}

export const GET = pass;
export const POST = pass;
