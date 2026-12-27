import { createSignal, onMount, Show } from "solid-js";
import { addPasskey, signIn } from "../lib/account";

/** `/#invite=…`, from `npm run invite`. It leaves the address bar at once. */
const invite = new URLSearchParams(location.hash.slice(1)).get("invite") ?? undefined;
if (invite) history.replaceState(null, "", "/");

/** The door of the private copy: one sentence and one thing to do. */
export function Login() {
  let button!: HTMLButtonElement;
  const [problem, setProblem] = createSignal<string>();
  const [busy, setBusy] = createSignal(false);
  onMount(() => button.focus());

  const enter = async () => {
    if (busy()) return;
    setBusy(true);
    setProblem(undefined);
    try {
      await (invite ? addPasskey(invite) : signIn());
    } catch (e) {
      setProblem(e instanceof Error ? e.message : String(e));
      setBusy(false);
      button.focus();
    }
  };

  return (
    <div class="app login">
      <main class="columns">
        <h1 class="text">{invite ? "This Verso is yours." : "This Verso is private."}</h1>
        <div>
          <button ref={button} class="text" aria-busy={busy()} onClick={() => void enter()}>
            {invite ? "Create your passkey" : "Sign in with your passkey"}
          </button>
          <p class="note" role="status">
            <Show when={problem()} fallback={busy() ? "Waiting for your passkey" : "Once. This browser remembers you."}>
              {problem()}
            </Show>
          </p>
          <Show when={!invite}>
            <p class="note">
              Not yours? <a href="https://verso-translate.vercel.app">Open the public one</a>
            </p>
          </Show>
        </div>
      </main>
    </div>
  );
}
