import { render } from "solid-js/web";
import { App } from "./ui/App";
import "./style.css";

render(() => <App />, document.getElementById("app")!);

if ("serviceWorker" in navigator && import.meta.env.PROD)
  window.addEventListener("load", () => void navigator.serviceWorker.register("/sw.js"));

// A new version was published while this page was open and one of its parts is gone.
window.addEventListener("vite:preloadError", () => location.reload());
