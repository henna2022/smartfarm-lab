(() => {
  "use strict";

  const storageKey = "tourCursor";
  const host = document.createElement("div");
  host.setAttribute("aria-hidden", "true");
  host.style.cssText = "position:fixed!important;inset:0!important;pointer-events:none!important;z-index:2147483647!important;";
  const shadow = host.attachShadow({ mode: "closed" });
  shadow.innerHTML = `
    <style>
      :host { pointer-events: none; }
      .cursor {
        position: absolute; left: 0; top: 0; visibility: hidden;
        width: 26px; height: 28px; pointer-events: none;
      }
      svg {
        display: block; width: 26px; height: 28px; overflow: visible;
        transform-origin: 1px 1px; transition: transform 80ms ease-out;
        filter: drop-shadow(0 1px 1px rgba(0, 0, 0, .18));
      }
      .pressed svg { transform: scale(.86); }
      .ripple {
        position: absolute; width: 40px; height: 40px; margin: -20px;
        box-sizing: border-box; border: 2px solid rgba(78, 202, 160, .65);
        border-radius: 50%; background: rgba(78, 202, 160, .22);
        pointer-events: none;
      }
    </style>
    <div class="cursor">
      <svg viewBox="0 0 26 28" xmlns="http://www.w3.org/2000/svg">
        <path d="M1 1 L1 23 L7 17.5 L11.5 27 L16 24.8 L11.5 15.5 L20 15.5 Z"
          fill="#fff" stroke="#172522" stroke-width="1.6" stroke-linejoin="round" />
      </svg>
    </div>
  `;
  const cursor = shadow.querySelector(".cursor");

  function position(x, y, persist) {
    cursor.style.transform = `translate3d(${x - 1}px, ${y - 1}px, 0)`;
    cursor.style.visibility = "visible";
    if (persist) {
      try { sessionStorage.setItem(storageKey, JSON.stringify({ x, y })); }
      catch { /* The cursor also works when storage is unavailable. */ }
    }
  }

  try {
    const saved = JSON.parse(sessionStorage.getItem(storageKey) || "null");
    if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)) {
      position(saved.x, saved.y, false);
    }
  } catch { /* Ignore unavailable storage or malformed coordinates. */ }

  // Init scripts can run before the document element has been created.
  function mount() {
    if (!document.documentElement) return false;
    document.documentElement.appendChild(host);
    return true;
  }
  if (!mount()) {
    const observer = new MutationObserver(() => {
      if (mount()) observer.disconnect();
    });
    observer.observe(document, { childList: true });
  }

  window.addEventListener("mousemove", (event) => {
    position(event.clientX, event.clientY, true);
  }, true);

  window.addEventListener("mousedown", (event) => {
    cursor.classList.add("pressed");
    const ripple = document.createElement("div");
    ripple.className = "ripple";
    ripple.style.left = `${event.clientX}px`;
    ripple.style.top = `${event.clientY}px`;
    shadow.insertBefore(ripple, cursor);
    const animation = ripple.animate([
      { transform: "scale(.2)", opacity: 1 },
      { transform: "scale(1.25)", opacity: 0 },
    ], { duration: 450, easing: "ease-out", fill: "forwards" });
    animation.finished.then(() => ripple.remove(), () => ripple.remove());
  }, true);

  function release() { cursor.classList.remove("pressed"); }
  window.addEventListener("mouseup", release, true);
  window.addEventListener("blur", release);
})();
