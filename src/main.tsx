import { createSignal, lazy, Show, Suspense } from "solid-js";
import { render } from "solid-js/web";
import { account, isPrivate, requested, visit } from "./lib/account";
import { App } from "./ui/App";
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
  window.addEventListener("load", () => void navigator.serviceWorker.register("/sw.js"));

// A new version was published while this page was open and one of its parts is gone.
window.addEventListener("vite:preloadError", () => location.reload());
