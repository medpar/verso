/**
 * DeepL does not accept calls from a browser, so this passes them on. It keeps nothing: the key and the text go straight
 * through and are never logged.
 */
export const config = { regions: ["fra1"] };

const ALLOWED = [
  /^\/v2\/translate$/,
  /^\/v2\/usage$/,
  /^\/v2\/document$/,
  /^\/v2\/document\/[A-Za-z0-9-]+$/,
  /^\/v2\/document\/[A-Za-z0-9-]+\/result$/,
];

async function pass(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const path = url.searchParams.get("path") ?? "";
  const key = request.headers.get("x-deepl-key") ?? "";
  // Browsers send this header themselves; it keeps other sites from using the proxy.
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return refuse(403, "Not allowed from here");
  if (!ALLOWED.some((p) => p.test(path))) return refuse(404, "Unknown DeepL path");
  if (!/^[\w:-]{20,80}$/.test(key)) return refuse(401, "Missing DeepL key");

  const headers: Record<string, string> = { Authorization: `DeepL-Auth-Key ${key}` };
  const type = request.headers.get("content-type");
  if (type) headers["Content-Type"] = type;
  const host = key.endsWith(":fx") ? "api-free.deepl.com" : "api.deepl.com";
  const response = await fetch(`https://${host}${path}`, {
    method: request.method,
    headers,
    body: request.method === "POST" ? await request.arrayBuffer() : undefined,
  });
  return new Response(response.body, {
    status: response.status,
    headers: {
      "Content-Type": response.headers.get("content-type") ?? "application/octet-stream",
      "Cache-Control": "no-store",
    },
  });
}

const refuse = (status: number, message: string) =>
  Response.json({ message }, { status, headers: { "Cache-Control": "no-store" } });

export const GET = pass;
export const POST = pass;
