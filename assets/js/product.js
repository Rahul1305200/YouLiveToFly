/* You Live to Fly — product page behaviour.
   The page works without this file (sizes are real radio buttons, the size
   guide is in the document). It adds: hover zoom on the photos, the photo
   counter on phones, the sticky information column, the size guide sheet,
   add to bag / wishlist feedback, and the phone buy bar. */
(() => {
  const page = document.querySelector("[data-product]");
  if (!page) return;

  /* Hover zoom: magnify around the cursor (mouse and trackpad only) ------- */
  if (window.matchMedia("(hover: hover) and (pointer: fine)").matches) {
    page.querySelectorAll("[data-zoom]").forEach((frame) => {
      const aim = (e) => {
        const r = frame.getBoundingClientRect();
        frame.style.setProperty("--zx", `${Math.min(100, Math.max(0, ((e.clientX - r.left) / r.width) * 100))}%`);
        frame.style.setProperty("--zy", `${Math.min(100, Math.max(0, ((e.clientY - r.top) / r.height) * 100))}%`);
      };
      frame.addEventListener("pointerenter", (e) => { aim(e); frame.classList.add("is-zooming"); });
      frame.addEventListener("pointermove", aim);
      frame.addEventListener("pointerleave", () => frame.classList.remove("is-zooming"));
    });
  }

  /* The runway walk plays only while it is on screen ---------------------- */
  page.querySelectorAll("video[data-walk]").forEach((v) => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { v.removeAttribute("autoplay"); v.pause(); return; }
    if (!("IntersectionObserver" in window)) return;
    new IntersectionObserver(([e]) => { if (e.isIntersecting) v.play().catch(() => {}); else v.pause(); }, { threshold: 0.25 }).observe(v);
  });

  /* Phone gallery counter ----------------------------------------------- */
  const track = page.querySelector("[data-gallery-track]");
  const count = page.querySelector("[data-gallery-count]");
  if (track && count) {
    const total = track.children.length;
    if (total < 2) count.hidden = true;
    track.addEventListener("scroll", () => {
      const i = Math.round(track.scrollLeft / track.clientWidth);
      count.textContent = `${Math.min(total, i + 1)} / ${total}`;
    }, { passive: true });
  }

  /* Sticky information column: if it is taller than the screen, let it
     stick by its bottom edge so nothing in it is ever out of reach -------- */
  const info = page.querySelector(".product__info");
  const header = document.querySelector("[data-header]");
  const placeInfo = () => {
    if (!info) return;
    const headerH = header ? header.offsetHeight : 72;
    const top = Math.min(headerH, window.innerHeight - info.offsetHeight);
    info.style.setProperty("--sticky-top", `${top}px`);
  };
  placeInfo();
  window.addEventListener("resize", placeInfo);
  page.querySelectorAll("details").forEach((d) => d.addEventListener("toggle", placeInfo));

  /* Size guide sheet ----------------------------------------------------- */
  const guide = document.getElementById("size-guide");
  let guideOpener = null;
  if (guide && typeof guide.showModal === "function") {
    document.querySelectorAll("[data-size-guide-open]").forEach((btn) => {
      btn.addEventListener("click", () => {
        guideOpener = btn;
        guide.showModal();
        document.body.classList.add("is-locked");
      });
    });
    guide.querySelector("[data-size-guide-close]")?.addEventListener("click", () => guide.close());
    guide.addEventListener("click", (e) => { if (e.target === guide) guide.close(); });
    guide.addEventListener("close", () => {
      document.body.classList.remove("is-locked");
      guideOpener?.focus();
    });
  }

  /* Add to bag: into the side cart, which opens with a confirmation */
  const form = page.querySelector("[data-buy]");
  const msg = page.querySelector("[data-msg]");
  const askForSize = () => {
    msg.textContent = "Please choose a size.";
    const first = form.querySelector("input[name=size]");
    first?.closest(".sizes")?.scrollIntoView({ behavior: "smooth", block: "center" });
    first?.focus({ preventScroll: true });
  };
  /* Standard size or Custom Design Order (products that offer both) ------
     Custom hides the sizes (a custom piece never carries a stock size) and
     the button opens the body profile; when it is finished the piece goes
     into the bag with the whole profile. */
  const make = page.querySelector("[data-make]");
  const isCustom = () => !!make && make.querySelector("input:checked")?.value === "custom";
  const addBtn = page.querySelector("[data-add]");
  const barAdd = document.querySelector("[data-buy-bar-add]");
  const openProfile = (from) => {
    const d = page.dataset;
    window.yltfMTO.open({
      mode: "order",
      opener: from,
      product: { slug: d.product, title: d.title, price: Number(d.price), image: d.image, url: d.url },
      onComplete: (profile) => {
        window.yltfCart?.add({ slug: d.product, title: d.title, price: Number(d.price), size: "", image: d.image, url: d.url,
          custom: { id: profile.profile_id, name: profile.profile_name, unit: profile.unit, profile } }, addBtn);
        syncMake();
      },
    });
  };
  const syncMake = () => {
    if (!make) return;
    const custom = isCustom();
    form.classList.toggle("is-custom", custom);
    page.querySelector("[data-make-custom]").hidden = !custom;
    form.querySelectorAll("input[name=size]").forEach((i) => { i.disabled = custom; });
    const text = custom ? "Proceed with Custom Order" : "Add to bag";
    addBtn.textContent = text;
    if (barAdd) barAdd.textContent = text;
    page.querySelector("[data-make-draft]").hidden = !(custom && window.yltfMTO?.hasDraft());
    if (custom && msg.textContent === "Please choose a size.") msg.textContent = "";
  };
  if (make && window.yltfMTO) {
    make.addEventListener("change", syncMake);
    page.querySelector("[data-make-resume]").addEventListener("click", (e) => openProfile(e.currentTarget));
    syncMake();
  } else if (make) {
    make.hidden = true;   /* the wizard did not load: standard sizes only */
  }

  if (form) {
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      if (isCustom() && window.yltfMTO) return openProfile(addBtn);
      const hasSizes = !!form.querySelector("input[name=size]");
      const chosen = form.querySelector("input[name=size]:checked");
      if (hasSizes && !chosen) return askForSize();
      msg.textContent = "";
      const d = page.dataset;
      window.yltfCart?.add({ slug: d.product, title: d.title, price: Number(d.price), size: chosen ? chosen.value : "",
        image: d.image, url: d.url }, form.querySelector("[data-add]"));
    });
    form.addEventListener("invalid", (e) => { e.preventDefault(); askForSize(); }, true);
    form.addEventListener("change", () => { if (msg.textContent === "Please choose a size.") msg.textContent = ""; });
  }

  const wish = page.querySelector("[data-wish]");
  if (wish) {
    const label = wish.querySelector("[data-wish-label]");
    const slug = page.dataset.product;
    const saved = () => { try { return JSON.parse(localStorage.getItem("yltf-wishlist")) || []; } catch (e) { return []; } };
    if (saved().includes(slug)) {
      wish.setAttribute("aria-pressed", "true");
      label.textContent = "Remove from wishlist";
    }
    wish.addEventListener("click", () => {
      const on = wish.getAttribute("aria-pressed") !== "true";
      wish.setAttribute("aria-pressed", String(on));
      try {
        const list = saved().filter((s) => s !== slug);
        if (on) list.unshift(slug);
        localStorage.setItem("yltf-wishlist", JSON.stringify(list));
      } catch (e) { /* storage unavailable */ }
      label.textContent = on ? "Remove from wishlist" : "Add to wishlist";
      msg.textContent = on ? "Saved to your wishlist." : "Removed from your wishlist.";
    });
  }

  /* Phone buy bar: appears once the main Add to bag button has scrolled away */
  const bar = document.querySelector("[data-buy-bar]");
  const mainAdd = page.querySelector("[data-add]");
  if (bar && mainAdd) {
    let ticking = false;
    const check = () => {
      ticking = false;
      const gone = mainAdd.getBoundingClientRect().bottom < 0;
      if (gone === bar.classList.contains("is-visible")) return;
      bar.classList.toggle("is-visible", gone);
      bar.setAttribute("aria-hidden", String(!gone));
      bar.querySelector("button").tabIndex = gone ? 0 : -1;
    };
    window.addEventListener("scroll", () => {
      if (!ticking) { ticking = true; requestAnimationFrame(check); }
    }, { passive: true });
    check();
    bar.querySelector("[data-buy-bar-add]").addEventListener("click", () => form.requestSubmit());
  }
})();
