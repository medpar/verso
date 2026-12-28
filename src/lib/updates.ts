import { createSignal } from "solid-js";

/** A newer version is ready, and this page still runs the one before. */
export const [outdated, setOutdated] = createSignal(false);

const HOUR = 3_600_000;

/**
 * The page opens from the cache, so a new version only shows the next time. It is loaded when nobody is looking: `idle`
 * says that there is nothing to lose. A page that is left open looks for one when the person comes back.
 */
export function keepFresh(idle: () => boolean): void {
  const { serviceWorker } = navigator;
  // The first worker of all brings nothing new.
  let known = !!serviceWorker.controller;
  let checked = Date.now();
  const refresh = () => outdated() && document.hidden && idle() && location.reload();
  serviceWorker.addEventListener("controllerchange", () => {
    if (known) setOutdated(true);
    known = true;
    refresh();
  });
  window.addEventListener("load", async () => {
    const registration = await serviceWorker.register("/sw.js");
    document.addEventListener("visibilitychange", () => {
      refresh();
      if (document.hidden || Date.now() - checked < HOUR) return;
      checked = Date.now();
      void registration.update().catch(() => undefined);
    });
  });
}
