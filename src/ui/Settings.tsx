import { createSignal, For, onMount, Show, type JSX } from "solid-js";
import {
  account,
  addPasskey,
  disconnect,
  isPrivate,
  RAYCAST_CONNECT,
  removePasskey,
  serverHas,
  signOut,
} from "../lib/account";
import { clearEntries, importEntries, listEntries, type Entry } from "../lib/db";
import { deviceRemove, downloads, refreshStored, stored } from "../lib/device";
import { pairName } from "../lib/device/codes";
import { ENGINE_NAMES, hasKey, isAbort, KEY_PAGES, translateWith, type EngineId } from "../lib/engines";
import { COHERE_MODELS } from "../lib/engines/cohere";
import { deeplUsage } from "../lib/engines/deepl";
import { GEMINI_MODELS } from "../lib/engines/gemini";
import { languageName } from "../lib/languages";
import {
  exportSettings,
  importSettings,
  resetSettings,
  setSettings,
  settings,
  type KeyedEngine,
} from "../lib/settings";
import { ACTIONS, keyFor, TONES } from "./actions";
import { download } from "./History";
import { say, setChooser } from "./state";

/** One choice among a few, as plain words. */
function Words<T extends string | number | boolean>(props: {
  label: string;
  value: T;
  options: [T, string][];
  onChange: (value: T) => void;
}) {
  return (
    <span class="words" role="radiogroup" aria-label={props.label}>
      <For each={props.options}>
        {([value, text]) => (
          <button role="radio" aria-checked={props.value === value} onClick={() => props.onChange(value)}>
            {text}
          </button>
        )}
      </For>
    </span>
  );
}

function Row(props: { name: string; help?: string; children: JSX.Element }) {
  return (
    <div class="columns row">
      <div>
        <p>{props.name}</p>
        <Show when={props.help}>
          <p class="note">{props.help}</p>
        </Show>
      </div>
      <div>{props.children}</div>
    </div>
  );
}

const move = <T,>(list: T[], at: number, by: number): T[] => {
  const next = [...list];
  const [item] = next.splice(at, 1);
  next.splice(at + by, 0, item);
  return next;
};

const ABOUT: Record<EngineId, string> = {
  gemini:
    "Understands context, tone and your instructions. Also powers the other ways to say something, rewriting, explanations, images and dictation.",
  deepl:
    "Very natural in European languages. Needs a DeepL API key; the free one covers at least 500,000 characters a month.",
  cohere: "Command A Translate, a model made only for translation. The free key allows 1,000 calls a month.",
  google:
    "Every language. Works without a key, but Google may pause it for a while when it is used a lot. A Google Cloud key avoids that.",
  device:
    "Mozilla’s models from Firefox, running in this browser. Instant, and works offline. With the others off, your text never leaves your computer.",
};

/** One sentence through an engine, to see that its key works. */
function KeyField(props: { id: KeyedEngine }) {
  const [state, setState] = createSignal<string>();
  const test = async () => {
    if (!hasKey(props.id)) return setState(undefined);
    setState("Checking…");
    try {
      const { text } = await translateWith(props.id, { text: "Buenos días", from: "es", to: "en", tone: "auto" });
      if (props.id === "deepl") {
        const { used, limit } = await deeplUsage(settings.keys.deepl);
        const count = (n: number) => n.toLocaleString("en");
        setState(`Works. ${count(used)} of ${count(limit)} characters used this month.`);
      } else setState(text.trim() ? "Works." : "It gave an empty answer.");
    } catch (e) {
      if (!isAbort(e)) setState(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <div class="key">
      <input
        type="password"
        autocomplete="off"
        placeholder={
          props.id === "google"
            ? "Google Cloud key, optional"
            : serverHas(props.id)
              ? "Uses the key on your server"
              : `${ENGINE_NAMES[props.id]} API key`
        }
        aria-label={`${ENGINE_NAMES[props.id]} API key`}
        value={settings.keys[props.id]}
        onChange={(e) => {
          setSettings("keys", props.id, e.currentTarget.value.trim());
          void test();
        }}
      />
      <Show
        when={serverHas(props.id) && !settings.keys[props.id]}
        fallback={
          <a href={KEY_PAGES[props.id]} target="_blank" rel="noreferrer">
            Get a key
          </a>
        }
      >
        <button class="act" onClick={() => void test()}>
          Check it
        </button>
      </Show>
      <Show when={state()}>
        <p class="note" role="status">
          {state()}
        </p>
      </Show>
    </div>
  );
}

function Engines() {
  return (
    <For each={settings.engines}>
      {(engine, i) => (
        <div class="columns row">
          <div>
            <p>
              {ENGINE_NAMES[engine.id]}
              <Show when={i() > 0}>
                <button class="quiet" onClick={() => setSettings("engines", (all) => move(all, i(), -1))}>
                  Move up
                </button>
              </Show>
            </p>
            <p class="note">{ABOUT[engine.id]}</p>
          </div>
          <div class="stack">
            <Words
              label={`When ${ENGINE_NAMES[engine.id]} runs`}
              value={engine.mode}
              options={[
                ["live", "As you type"],
                ["ask", "Only when comparing"],
                ["off", "Off"],
              ]}
              onChange={(mode) => setSettings("engines", i(), "mode", mode)}
            />
            <Show when={engine.id === "gemini"}>
              <Words
                label="Gemini model"
                value={settings.geminiModel}
                options={GEMINI_MODELS.map((m) => [m.id, `${m.title}, ${m.note}`])}
                onChange={(m) => setSettings("geminiModel", m)}
              />
              <Words
                label="Gemini plan"
                value={settings.geminiPlan}
                options={[
                  ["free", "Free key, stays under 15 requests a minute"],
                  ["paid", "Paid key"],
                ]}
                onChange={(plan) => setSettings("geminiPlan", plan)}
              />
            </Show>
            <Show when={engine.id === "cohere"}>
              <Words
                label="Cohere model"
                value={settings.cohereModel}
                options={COHERE_MODELS.map((m) => [m.id, `${m.title}, ${m.note}`])}
                onChange={(m) => setSettings("cohereModel", m)}
              />
            </Show>
            <Show when={engine.id !== "device"} fallback={<DeviceLanguages />}>
              <KeyField id={engine.id as KeyedEngine} />
            </Show>
          </div>
        </div>
      )}
    </For>
  );
}

const megabytes = (bytes: number) => `${Math.round(bytes / 1e6)} MB`;

function DeviceLanguages() {
  return (
    <>
      <Words
        label="Downloading languages"
        value={settings.download}
        options={[
          ["auto", "Download languages when I use them"],
          ["ask", "Ask first"],
        ]}
        onChange={(v) => setSettings("download", v)}
      />
      <Show when={stored().length || Object.keys(downloads()).length}>
        <ul class="plain">
          <For each={Object.entries(downloads())}>
            {([pair, at]) => (
              <li>
                {pairName(pair)} <span class="note">{Math.round(at * 100)}%</span>
              </li>
            )}
          </For>
          <For each={stored()}>
            {({ pair, size }) => (
              <li>
                {pairName(pair)} <span class="note">{megabytes(size)}</span>
                <button class="quiet" onClick={() => void deviceRemove(pair)}>
                  Remove
                </button>
              </li>
            )}
          </For>
        </ul>
      </Show>
    </>
  );
}

function Languages() {
  return (
    <ul class="plain">
      <For each={settings.languages}>
        {(code, i) => (
          <li>
            {languageName(code)}
            <Show when={i() > 0}>
              <button class="quiet" onClick={() => setSettings("languages", (all) => move(all, i(), -1))}>
                Move up
              </button>
            </Show>
            <Show when={settings.languages.length > 2}>
              <button class="quiet" onClick={() => setSettings("languages", (all) => all.filter((c) => c !== code))}>
                Remove
              </button>
            </Show>
          </li>
        )}
      </For>
      <li>
        <button class="act" onClick={() => setChooser("add-language")}>
          Add a language
        </button>
      </li>
    </ul>
  );
}

function Shortcuts() {
  const [waiting, setWaiting] = createSignal<string>();
  const capture = (id: string, e: KeyboardEvent) => {
    if (waiting() !== id || e.key === "Tab") return;
    e.preventDefault();
    e.stopPropagation();
    if (e.key === "Escape") return setWaiting(undefined);
    if (e.key === "Backspace") {
      setSettings("shortcuts", id, "");
      return setWaiting(undefined);
    }
    if (!/^[a-z,.]$/i.test(e.key)) return;
    const taken = ACTIONS.find((a) => a.id !== id && keyFor(a) === e.key);
    // Two actions cannot share a key; the other one gives it up.
    if (taken) setSettings("shortcuts", taken.id, "");
    setSettings("shortcuts", id, e.key);
    setWaiting(undefined);
    if (taken) say(`${taken.label()} has no key now`);
  };
  return (
    <ul class="plain keys">
      <For each={ACTIONS.filter((a) => a.id !== "clear" && a.id !== "cross")}>
        {(a) => (
          <li>
            <button
              onClick={(e) => {
                setWaiting(a.id);
                e.currentTarget.focus();
              }}
              onBlur={() => setWaiting((id) => (id === a.id ? undefined : id))}
              onKeyDown={(e) => capture(a.id, e)}
            >
              <kbd>
                {waiting() === a.id
                  ? "Press a letter"
                  : `${/[A-Z]/.test(keyFor(a)) ? "⇧" : ""}${keyFor(a).toUpperCase()}` || "None"}
              </kbd>
              {a.id === "tone" ? "Change tone" : a.label()}
            </button>
          </li>
        )}
      </For>
    </ul>
  );
}

async function exportAll() {
  const content = { app: "verso", settings: exportSettings(), entries: await listEntries() };
  download("verso.json", JSON.stringify(content, null, 2), "application/json");
}

function importAll() {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = ".json";
  input.onchange = async () => {
    try {
      const data = JSON.parse((await input.files?.[0]?.text()) ?? "") as {
        app?: string;
        settings?: object;
        entries?: Entry[];
      };
      if (data.app !== "verso") throw new Error();
      if (data.settings) importSettings(data.settings);
      const count = await importEntries(data.entries ?? []);
      say(`Imported ${count} translations`);
    } catch {
      say("That is not a Verso file");
    }
  };
  input.click();
}

/** A button for something that cannot be undone: the first press asks, the second does it. */
function Careful(props: { children: string; sure: string; run: () => void }) {
  const [asked, setAsked] = createSignal(false);
  return (
    <button
      class="act"
      classList={{ danger: asked() }}
      onBlur={() => setAsked(false)}
      onClick={() => {
        if (asked()) props.run();
        setAsked(!asked());
      }}
    >
      {asked() ? props.sure : props.children}
    </button>
  );
}

const attempt = (what: Promise<void>, done?: string) =>
  what.then(
    () => done && say(done),
    (e) => say(e instanceof Error ? e.message : String(e)),
  );
const date = (at: number) => new Date(at).toLocaleDateString("en", { day: "numeric", month: "long", year: "numeric" });

/** The extension uses the keys of a private copy, so the public one only says how to get there. */
function Raycast() {
  return (
    <Show
      when={isPrivate}
      fallback={
        <Row name="The extension" help="It needs a private copy of Verso, which has your keys on its server.">
          <a class="act" href="https://github.com/medpar/verso/tree/main/raycast" target="_blank" rel="noreferrer">
            How to set it up
          </a>
        </Row>
      }
    >
      <Row name="The extension" help="Translates from anywhere on your Mac with these engines. Your keys stay here.">
        <ul class="plain">
          <For each={account()?.apps}>
            {(a) => (
              <li>
                {a.name} <span class="note">since {date(a.added)}</span>
                <Careful sure="Yes, disconnect it" run={() => void attempt(disconnect(a), "Disconnected")}>
                  Disconnect
                </Careful>
              </li>
            )}
          </For>
          <li>
            <button class="act" onClick={() => (location.href = RAYCAST_CONNECT)}>
              Connect Raycast
            </button>
          </li>
        </ul>
      </Row>
    </Show>
  );
}

/** The private copy only: who can come in. */
function Passkeys() {
  return (
    <>
      <h2>Signing in</h2>
      <Row
        name="Passkeys"
        help="Whoever has one of these can use Verso with your keys. A removed one stops within minutes."
      >
        <ul class="plain">
          <For each={account()?.passkeys}>
            {(p) => (
              <li>
                {p.name} <span class="note">{p.here ? "this session" : `since ${date(p.added)}`}</span>
                <Show when={account()!.passkeys.length > 1}>
                  <Careful sure="Yes, remove it" run={() => void attempt(removePasskey(p), "Passkey removed")}>
                    Remove
                  </Careful>
                </Show>
              </li>
            )}
          </For>
          <li>
            <button class="act" onClick={() => void attempt(addPasskey(), "Passkey added")}>
              Add a passkey
            </button>
          </li>
        </ul>
      </Row>
      <Row name="This browser" help="Stays signed in until you sign out here.">
        <button class="act" onClick={() => void attempt(signOut())}>
          Sign out
        </button>
      </Row>
    </>
  );
}

export function Settings() {
  let first!: HTMLHeadingElement;
  onMount(() => {
    first.focus({ preventScroll: true });
    void refreshStored();
  });
  const yes: [boolean, string][] = [
    [true, "On"],
    [false, "Off"],
  ];
  return (
    <section class="settings" aria-label="Settings">
      <h2 ref={first} tabindex={-1}>
        Look and sound
      </h2>
      <Row name="Theme">
        <Words
          label="Theme"
          value={settings.theme}
          options={[
            ["light", "Light"],
            ["dark", "Dark"],
            ["auto", "Like the system"],
          ]}
          onChange={(v) => setSettings("theme", v)}
        />
      </Row>
      <Row name="Text size">
        <Words
          label="Text size"
          value={settings.size}
          options={[
            ["small", "Small"],
            ["medium", "Medium"],
            ["large", "Large"],
          ]}
          onChange={(v) => setSettings("size", v)}
        />
      </Row>
      <Row name="Voice" help="Listening twice to the same text reads it slowly.">
        <Words
          label="Voice speed"
          value={settings.voiceSpeed}
          options={[
            [0.8, "Slow"],
            [1, "Normal"],
            [1.25, "Fast"],
          ]}
          onChange={(v) => setSettings("voiceSpeed", v)}
        />
      </Row>

      <h2>Languages</h2>
      <Row
        name="Your languages"
        help="Text in the first goes into the second, and everything else into the first. Verso remembers when you choose another."
      >
        <Languages />
      </Row>
      <Row name="The rest of your languages" help="Shows the translation into them below the main one.">
        <Words
          label="Other languages"
          value={settings.others}
          options={yes}
          onChange={(v) => setSettings("others", v)}
        />
      </Row>
      <Row name="Notes and explanations in">
        <Words
          label="Language of notes"
          value={settings.notesLanguage}
          options={settings.languages.map((l) => [l, languageName(l)])}
          onChange={(v) => setSettings("notesLanguage", v)}
        />
      </Row>

      <h2>Engines</h2>
      <p class="note lead">
        The first one that works gives the translation. The device shows a draft while the others think.
      </p>
      <Engines />

      <h2>Raycast</h2>
      <Raycast />

      <h2>Your style</h2>
      <Row name="Tone">
        <Words
          label="Tone"
          value={settings.tone}
          options={[
            ["auto", TONES.auto],
            ["informal", TONES.informal],
            ["formal", TONES.formal],
          ]}
          onChange={(v) => setSettings("tone", v)}
        />
      </Row>
      <Row name="Instructions" help="For Gemini, Cohere and DeepL. One per line.">
        <textarea
          rows={3}
          aria-label="Instructions"
          placeholder={"British English\nI work in medicine"}
          value={settings.instructions}
          onChange={(e) => setSettings("instructions", e.currentTarget.value)}
        />
      </Row>
      <Row name="Fixed translations" help="One per line, as in “asset = activo”. For Gemini, Cohere and DeepL.">
        <textarea
          rows={3}
          aria-label="Fixed translations"
          placeholder={"empresa = company\nequipo = team"}
          value={settings.glossary}
          onChange={(e) => setSettings("glossary", e.currentTarget.value)}
        />
      </Row>

      <h2>Writing</h2>
      <Row name="Enter" help="Shift and Enter always starts a new line.">
        <Words
          label="Enter"
          value={settings.enter}
          options={[
            ["copy", "Copies the translation"],
            ["newline", "Starts a new line"],
          ]}
          onChange={(v) => setSettings("enter", v)}
        />
      </Row>
      <Row name="After copying">
        <Words
          label="After copying"
          value={settings.afterCopy}
          options={[
            ["keep", "Keep the text"],
            ["clear", "Clear the page"],
          ]}
          onChange={(v) => setSettings("afterCopy", v)}
        />
      </Row>
      <Row name="Start with" help="The clipboard needs your permission the first time.">
        <Words
          label="Start with"
          value={settings.startWith}
          options={[
            ["nothing", "An empty page"],
            ["clipboard", "What I copied"],
          ]}
          onChange={(v) => setSettings("startWith", v)}
        />
      </Row>
      <Row name="Focus" help="Brings out the sentence you are writing.">
        <Words label="Focus" value={settings.focus} options={yes} onChange={(v) => setSettings("focus", v)} />
      </Row>

      <h2>Shortcuts</h2>
      <Row
        name="One letter each"
        help="Alone when you are outside the text. While writing, hold Control on a Mac, or Alt elsewhere. The numbers choose the language. Select one here to change its letter."
      >
        <Shortcuts />
      </Row>

      <Show when={isPrivate}>
        <Passkeys />
      </Show>

      <h2>Your data</h2>
      <Row name="History" help="Kept in this browser and nowhere else.">
        <Words label="History" value={settings.history} options={yes} onChange={(v) => setSettings("history", v)} />
      </Row>
      <Row name="A copy to keep" help="Your settings and translations, without your keys.">
        <span class="words">
          <button class="act" onClick={() => void exportAll()}>
            Export
          </button>
          <button class="act" onClick={importAll}>
            Import
          </button>
        </span>
      </Row>
      <Row name="Start over">
        <span class="words">
          <Careful sure="Yes, forget it" run={() => void clearEntries(false).then(() => say("History cleared"))}>
            Clear history
          </Careful>
          <Careful sure="Yes, delete them" run={() => void clearEntries(true).then(() => say("Everything deleted"))}>
            Clear history and saved
          </Careful>
          <Careful sure="Yes, also my keys" run={resetSettings}>
            Reset settings
          </Careful>
        </span>
      </Row>
    </section>
  );
}
