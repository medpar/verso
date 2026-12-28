import { createSignal, lazy, Show, Suspense } from "solid-js";
import { render } from "solid-js/web";
import { account, isPrivate, requested, visit } from "./lib/account";
import { source } from "./lib/translator";
import { keepFresh } from "./lib/updates";
import { App } from "./ui/App";
import { view } from "./ui/state";
import "./style.css";

const Login = lazy(() => import("./ui/Login").then((m) => ({ default: m.Login })));
const Connect = lazy(() => import("./ui/Connect").then((m) => ({ default: m.Connect })));

/** An app is asking to use this copy. */
const [request, setRequest] = createSignal(requested());
const closeRequest = () => {
  history.replaceState(null, "", "/");
  setRequest(undefined);
};

render(
  () => (
    <Show
      when={!isPrivate || account()}
      fallback={
        <Suspense>
          <Login />
        </Suspense>
      }
    >
      <Show when={request()} fallback={<App />} keyed>
        {(asked) => (
          <Suspense>
            <Connect request={asked} onClose={closeRequest} />
          </Suspense>
        )}
      </Show>
    </Show>
  ),
  document.getElementById("app")!,
);
void visit();

if ("serviceWorker" in navigator && import.meta.env.PROD)
  keepFresh(() => !source().trim() && view() === "translate" && !request());

// A new version was published while this page was open and one of its parts is gone.
window.addEventListener("vite:preloadError", () => location.reload());
