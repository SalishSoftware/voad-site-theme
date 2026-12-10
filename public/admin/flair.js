// Copied from ncvoad/static/admin/flair.js (plus data-unit for Louisiana's parishes).
// State touches on the Site tools pages (markup from tools/flair.mjs, looks in admin.css):
// the bird plays its song, the flower spins, the county map names the county under the pointer,
// and the logo in the corner spins when clicked. Motion is skipped when the visitor asks for less.
(() => {
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;

  // State bird: each tap plays its short song once, from the start, with a matching one-shot animation.
  // Nothing loops: the song and animation stop when the clip ends, and a tap mid-song restarts both.
  for (const bird of document.querySelectorAll("button.bird[data-song]")) {
    let audio = null;
    const stop = () => { bird.classList.remove("singing"); };
    bird.addEventListener("click", () => {
      if (!audio) {
        audio = new Audio(bird.dataset.song);
        audio.addEventListener("ended", stop);
      }
      audio.pause();
      audio.currentTime = 0;
      stop();
      void bird.offsetWidth; // restart the CSS animation
      audio.play().then(() => { bird.classList.add("singing"); }).catch(stop);
    });
  }

  // One-shot animations: add a class, remove it when the animation ends so it can run again.
  const once = (el, cls) => {
    if (still) return;
    el.classList.remove(cls);
    void el.offsetWidth; // restart the animation if it's mid-run
    el.classList.add(cls);
    el.addEventListener("animationend", () => el.classList.remove(cls), { once: true });
  };
  for (const flower of document.querySelectorAll("button.flower")) flower.addEventListener("click", () => once(flower, "bloom"));
  for (const logo of document.querySelectorAll(".sf-head .emblem")) {
    logo.setAttribute("role", "button");
    logo.setAttribute("tabindex", "0");
    logo.setAttribute("aria-label", "Spin the logo");
    logo.addEventListener("click", () => once(logo, "spin"));
    logo.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); once(logo, "spin"); } });
  }

  // Full-page map: name the county under the pointer (each county also has a tooltip).
  const readout = document.querySelector(".map-readout");
  const map = document.querySelector(".state-map.large");
  if (readout && map) {
    const rest = readout.textContent;
    map.addEventListener("pointerover", (e) => {
      const county = e.target.closest(".county");
      if (county) readout.textContent = `${county.dataset.name} ${map.dataset.unit || "County"}`;
    });
    map.addEventListener("pointerleave", () => { readout.textContent = rest; });
  }
})();
