import { abortError } from "./http";

/** An engine that has not said a word after this long is not waited for: the next one starts too. */
const SLOW = 2500;

/**
 * Asks the engines in order until one answers. The next one starts when one fails or is slow, and the first complete
 * answer wins. `reserve` only starts when all others have failed. `run` calls `speak` for each piece of a streamed answer; it returns false for all but the first to speak.
 */
export function firstAnswer<Id, T>(
  order: Id[],
  run: (id: Id, signal: AbortSignal, speak: () => boolean) => Promise<T>,
  signal: AbortSignal,
  { reserve, slow = SLOW }: { reserve?: Id; slow?: number } = {},
): Promise<{ id: Id; answer: T; problems: Error[] }> {
  return new Promise((resolve, reject) => {
    const inside = new AbortController();
    const problems: Error[] = [];
    let next = 0;
    let running = 0;
    let speaker: Id | undefined;
    let timer: ReturnType<typeof setTimeout>;
    const stop = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", cancel);
      inside.abort();
    };
    const cancel = () => {
      stop();
      reject(abortError());
    };
    const start = () => {
      clearTimeout(timer);
      if (next >= order.length) return;
      const id = order[next++];
      running++;
      if (order[next] !== reserve) timer = setTimeout(start, slow);
      const speak = () => {
        if (speaker === undefined) clearTimeout(timer);
        speaker ??= id;
        return speaker === id;
      };
      run(id, inside.signal, speak).then(
        (answer) => {
          if (inside.signal.aborted) return;
          stop();
          resolve({ id, answer, problems });
        },
        (e) => {
          if (inside.signal.aborted) return;
          problems.push(e instanceof Error ? e : new Error(String(e)));
          if (speaker === id) speaker = undefined;
          if (--running) return;
          if (next < order.length) return start();
          stop();
          reject(problems[0]);
        },
      );
    };
    if (signal.aborted) return reject(abortError());
    signal.addEventListener("abort", cancel);
    start();
  });
}
