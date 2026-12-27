const ALLOWED = [
  /^\/v2\/translate$/,
  /^\/v2\/usage$/,
  /^\/v2\/document$/,
  /^\/v2\/document\/[A-Za-z0-9-]+$/,
  /^\/v2\/document\/[A-Za-z0-9-]+\/result$/,
];

/** Passes a request on to DeepL with a key. It keeps nothing: the key and the text are never logged. */
export async function toDeepl(request: Request, key: string): Promise<Response> {
  const path = new URL(request.url).searchParams.get("path") ?? "";
  if (!ALLOWED.some((p) => p.test(path))) return refuse(404, "Unknown DeepL path");
  const host = key.endsWith(":fx") ? "api-free.deepl.com" : "api.deepl.com";
  return passOn(request, `https://${host}${path}`, { Authorization: `DeepL-Auth-Key ${key}` });
}

/** The same request to another address. The answer streams back as it comes. */
export async function passOn(request: Request, url: string, headers: Record<string, string>): Promise<Response> {
  const type = request.headers.get("content-type");
  const response = await fetch(url, {
    method: request.method,
    headers: type ? { ...headers, "Content-Type": type } : headers,
    body: request.method === "POST" ? await request.arrayBuffer() : undefined,
    signal: request.signal,
  });
  const wait = response.headers.get("retry-after");
  return new Response(response.body, {
    status: response.status,
    headers: {
      "Content-Type": response.headers.get("content-type") ?? "application/octet-stream",
      "Cache-Control": "no-store",
      ...(wait ? { "Retry-After": wait } : {}),
    },
  });
}

export const refuse = (status: number, message: string) =>
  Response.json({ message }, { status, headers: { "Cache-Control": "no-store" } });

/** Browsers send this header themselves; it keeps other sites from using our functions. */
export const fromElsewhere = (request: Request) => {
  const site = request.headers.get("sec-fetch-site");
  return !!site && site !== "same-origin";
};
