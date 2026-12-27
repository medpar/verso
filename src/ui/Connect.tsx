import { createSignal, onMount, Show } from "solid-js";
import { allow, type Request } from "../lib/account";

/** Raycast asks to use this copy of Verso. */
export function Connect(props: { request: Request; onClose: () => void }) {
  let button!: HTMLButtonElement;
  const [problem, setProblem] = createSignal<string>();
  const [done, setDone] = createSignal(false);
  onMount(() => button.focus());

  const accept = async () => {
    setProblem(undefined);
    try {
      location.href = await allow(props.request);
      setDone(true);
    } catch (e) {
      setProblem(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div class="app login">
      <main class="columns">
        <h1 class="text">Raycast wants to translate with this Verso.</h1>
        <div>
          <button ref={button} class="text" onClick={() => (done() ? props.onClose() : void accept())}>
            {done() ? "Open Verso" : "Allow"}
          </button>
          <p class="note" role="status">
            <Show
              when={problem()}
              fallback={
                done()
                  ? "Raycast is connected. You can go back to it."
                  : "It can use your engines. It cannot see your keys, history or settings."
              }
            >
              {problem()}
            </Show>
          </p>
          <Show when={!done()}>
            <p class="note">
              <button class="quiet-link" onClick={() => props.onClose()}>
                Not now
              </button>
            </p>
          </Show>
        </div>
      </main>
    </div>
  );
}
