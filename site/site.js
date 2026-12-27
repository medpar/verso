// Types the first sentence and lets the translation follow a word behind. Without this script both are simply there.
const typed = document.getElementById("typed");
const said = document.getElementById("said");
const [left, right] = [typed.textContent, said.textContent];
typed.innerHTML = `<span>${left}</span>`;
typed.classList.add("typing");

if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
  // The hidden rest keeps the lines from moving while the text grows.
  const show = (element, text, count) => {
    const [seen, rest] = [document.createElement("span"), document.createElement("i")];
    seen.textContent = text.slice(0, count);
    rest.textContent = text.slice(count);
    element.replaceChildren(seen, rest);
  };
  const ends = [...right.matchAll(/\S+/g)].map((m) => m.index + m[0].length);
  const words = left.split(" ").length;
  let at = 0;
  show(typed, left, 0);
  show(said, right, 0);
  said.setAttribute("aria-label", right);
  const step = () => {
    at++;
    show(typed, left, at);
    const finished = at === left.length ? words : left.slice(0, at).split(" ").length - 1;
    show(said, right, ends[Math.floor((finished / words) * ends.length) - 1] ?? 0);
    if (at < left.length) setTimeout(step, 38 + Math.random() * 45);
  };
  setTimeout(step, 500);
}
