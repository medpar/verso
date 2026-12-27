import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { full, noteCall, pauseBefore, rest, resting, roomy } from "../src/lib/engines/limits";
import { firstAnswer } from "../src/lib/engines/race";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const wait = (ms: number) => new Promise((go) => setTimeout(go, ms));
const never = new AbortController().signal;

test("a slow engine is overtaken by the next one, and a talking one is not", async () => {
  const stopped: string[] = [];
  const run = (talks: boolean) => async (id: string, signal: AbortSignal, speak: () => boolean) => {
    signal.addEventListener("abort", () => stopped.push(id));
    if (id === "slow" && talks) speak();
    await wait(id === "slow" ? 9000 : 300);
    return id;
  };
  const quiet = firstAnswer(["slow", "quick"], run(false), never);
  await vi.advanceTimersByTimeAsync(2900);
  expect((await quiet).id).toBe("quick");
  expect(stopped).toContain("slow");
  const talking = firstAnswer(["slow", "quick"], run(true), never);
  await vi.advanceTimersByTimeAsync(9100);
  expect((await talking).id).toBe("slow");
});

test("the one in reserve waits for a failure, not for a slow answer", async () => {
  const run = (fails: boolean) => async (id: string) => {
    if (id === "device") return "draft";
    await wait(6000);
    if (fails) throw new Error("no");
    return "good";
  };
  const slow = firstAnswer(["gemini", "device"], run(false), never, { reserve: "device" });
  await vi.advanceTimersByTimeAsync(6100);
  expect((await slow).answer).toBe("good");
  const failed = firstAnswer(["gemini", "device"], run(true), never, { reserve: "device" });
  await vi.advanceTimersByTimeAsync(6100);
  expect(await failed).toMatchObject({ answer: "draft", problems: [{ message: "no" }] });
});

test("the first problem is the one that is told, and stopping stops everything", async () => {
  const all = firstAnswer(["a", "b"], async (id) => Promise.reject(new Error(id)), never);
  await expect(all).rejects.toThrow("a");
  const stop = new AbortController();
  const running = firstAnswer(["a"], () => wait(500), stop.signal);
  stop.abort();
  await expect(running).rejects.toMatchObject({ name: "AbortError" });
});

test("the free plan of Gemini never gets more than its minute allows", () => {
  expect(pauseBefore("gemini")).toBe(380);
  for (let i = 0; i < 8; i++) noteCall("gemini");
  expect(pauseBefore("gemini")).toBeGreaterThan(380);
  expect([roomy("gemini"), roomy("gemini", true)]).toEqual([false, true]);
  for (let i = 0; i < 5; i++) noteCall("gemini");
  expect([full("gemini"), full("gemini", true)]).toEqual([true, false]);
  expect(pauseBefore("gemini")).toBeGreaterThan(50_000);
  vi.advanceTimersByTime(61_000);
  expect([full("gemini"), pauseBefore("gemini")]).toEqual([false, 380]);
  rest("gemini", 6);
  expect(resting("gemini")).toBe(true);
  vi.advanceTimersByTime(6100);
  expect(resting("gemini")).toBe(false);
});
