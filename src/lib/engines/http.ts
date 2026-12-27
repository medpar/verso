import { doorClosed } from "./door";
import { EngineError, isAbort } from "./types";

/** fetch with a timeout and errors worth showing. `service` is the name used in messages. */
export async function request(
  service: string,
  url: string,
  init: RequestInit & { timeout?: number } = {},
): Promise<Response> {
  const { timeout = 15000, signal, ...rest } = init;
  const deadline = AbortSignal.timeout(timeout);
  let response: Response;
  try {
    response = await fetch(url, {
      ...rest,
      referrerPolicy: "no-referrer",
      signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
    });
  } catch (e) {
    if (signal?.aborted) throw abortError();
    if (deadline.aborted || isAbort(e)) throw new EngineError(`${service} took too long to answer.`, "network");
    throw new EngineError(`Could not reach ${service}. Check your connection.`, "network");
  }
  if (response.ok) return response;
  if (response.headers.has("x-verso")) {
    doorClosed();
    throw new EngineError("You are signed out. Sign in again.", "key");
  }

  const detail = await errorDetail(response);
  const { status } = response;
  if (status === 401 || status === 403 || (status === 400 && /api.?key/i.test(detail)))
    throw new EngineError(`${service} rejected the key. Check it in settings.`, "key");
  if (status === 429) {
    const wait = Number(response.headers.get("retry-after")) || Number(/retry in ([\d.]+) ?s/i.exec(detail)?.[1]);
    const day = /per day/i.test(detail);
    throw new EngineError(
      `${service} is at its limit${day ? " for today" : ". Try again in a moment"}.`,
      "limit",
      wait || (day ? 3600 : 20),
    );
  }
  if (status === 456) throw new EngineError(`${service} has used up its quota for this period.`, "limit");
  throw new EngineError(detail ? `${service}: ${detail}` : `${service} answered with error ${status}.`);
}

export function abortError(): Error {
  const e = new Error("Aborted");
  e.name = "AbortError";
  return e;
}

async function errorDetail(response: Response): Promise<string> {
  const body = await response.text().catch(() => "");
  try {
    const json = JSON.parse(body);
    const first = Array.isArray(json) ? json[0] : json;
    const message = first?.error?.message ?? first?.message ?? first?.error;
    return typeof message === "string" ? message.slice(0, 200) : "";
  } catch {
    return "";
  }
}

/** JSON payloads of a server-sent event stream, in order. */
export async function* sseJson(response: Response): AsyncGenerator<Record<string, unknown>> {
  if (!response.body) return;
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      const lines = (buffer + (value ?? "")).split(/\r?\n/);
      buffer = done ? "" : (lines.pop() ?? "");
      for (const line of lines) {
        const data = line.startsWith("data:") ? line.slice(5).trim() : "";
        if (data && data !== "[DONE]") yield JSON.parse(data);
      }
      if (done) return;
    }
  } finally {
    reader.cancel().catch(() => undefined);
  }
}
