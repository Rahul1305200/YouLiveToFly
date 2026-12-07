/* You Live to Fly — content pages: contact form, wishlist, order tracking,
   the 404 search button and the "on this page" list of the text pages.
   Prototype: the wishlist and orders live in this browser (localStorage);
   in the theme the wishlist plugin, Contact Form 7 and WooCommerce's order
   tracking shortcode do the work, and this file keeps only the UI. */
(() => {
  const $ = (sel, el = document) => el.querySelector(sel);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const money = (n) => "$" + Number(n).toLocaleString("en-US", { maximumFractionDigits: 0 });
  const read = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch (e) { return fallback; } };
  const write = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* storage unavailable */ } };
  const isEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
  const setError = (input, message) => {
    const box = document.getElementById(`${input.id}-error`);
    if (box) { box.hidden = !message; box.textContent = message || ""; }
    if (message) input.setAttribute("aria-invalid", "true"); else input.removeAttribute("aria-invalid");
    return !message;
  };
  const firstError = (form) => {
    const bad = form.querySelector("[aria-invalid=true]");
    bad?.scrollIntoView({ behavior: "smooth", block: "center" });
    bad?.focus({ preventScroll: true });
  };
  const catalogue = () => fetch("assets/data/products.json?v=8740c359").then((r) => r.json());

  /* Contact ------------------------------------------------------------------ */
  const contact = $("[data-contact-form]");
  if (contact) {
    const subject = new URLSearchParams(location.search).get("subject");
    if (subject) $("#c-subject").value = subject.slice(0, 120);
    contact.addEventListener("submit", (e) => {
      e.preventDefault();
      const ok = [
        setError($("#c-name"), $("#c-name").value.trim() ? "" : "Please enter your name."),
        setError($("#c-email"), isEmail($("#c-email").value.trim()) ? "" : "Please enter a valid email address."),
        setError($("#c-subject"), $("#c-subject").value.trim() ? "" : "Please enter a subject."),
      ].every(Boolean);
      const msg = $("[data-contact-msg]");
      if (!ok) { msg.textContent = ""; return firstError(contact); }
      const btn = contact.querySelector("button[type=submit]");
      btn.disabled = true;
      btn.textContent = "Sending…";
      setTimeout(() => {
        contact.reset();
        btn.disabled = false;
        btn.textContent = "Submit";
        msg.textContent = "Thank you for your message. It has been sent.";
      }, 700);
    });
  }

  /* Wishlist ----------------------------------------------------------------- */
  const wishList = $("[data-wish-page]");
  if (wishList) {
    const empty = $("[data-wish-empty]");
    const count = $("[data-wish-count]");
    const show = (n) => {
      count.textContent = n ? `${n} ${n === 1 ? "piece" : "pieces"}` : "";
      empty.hidden = n > 0;
    };
    catalogue().then((cat) => {
      const items = read("yltf-wishlist", []).map((slug) => cat.find((p) => p.slug === slug)).filter(Boolean);
      wishList.innerHTML = items.map((p) => `
        <li class="look" data-slug="${esc(p.slug)}">
          <a class="look__link" href="${esc(p.url)}" data-look="${esc(p.slug)}">
            <span class="look__figure"><img src="${esc(p.images[0].thumb)}" width="700" height="875" alt="" loading="lazy"></span>
            <span class="look__info"><span class="look__name">${esc(p.title)}</span><span class="look__price">${money(p.price)}</span></span>
          </a>
          <div class="wish__actions">
            <button class="btn" type="button" data-wish-buy>Add to bag</button>
            <button class="btn btn--ghost" type="button" data-wish-remove>Remove<span class="visually-hidden"> ${esc(p.title)}</span></button>
          </div>
        </li>`).join("");
      show(items.length);
    }).catch(() => show(0));
    wishList.addEventListener("click", (e) => {
      const li = e.target.closest("[data-slug]");
      if (!li) return;
      /* choose a size in the Look view, the same way as everywhere else */
      if (e.target.closest("[data-wish-buy]")) li.querySelector(".look__link").click();
      if (e.target.closest("[data-wish-remove]")) {
        write("yltf-wishlist", read("yltf-wishlist", []).filter((s) => s !== li.dataset.slug));
        li.classList.add("is-leaving");
        setTimeout(() => { li.remove(); show(wishList.children.length); }, 300);
      }
    });
  }

  /* Order tracking ----------------------------------------------------------- */
  const track = $("[data-track-form]");
  if (track) {
    const fmt = (d) => new Date(d).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
    const render = (o) => {
      const at = o.status === "Delivered" ? 2 : o.status === "Shipped" ? 1 : 0;
      const steps = [["Ordered", o.placed ? fmt(o.placed) : o.date], ["Shipped", o.shipped && fmt(o.shipped)], ["Delivered", o.delivered && fmt(o.delivered)]];
      return `
        <article class="order-card">
          <div class="order-card__head">
            <p class="order-card__status">${esc(o.status || "Processing")}</p>
            <p class="order-card__meta">Order #${esc(o.number)}, placed ${esc(o.placed ? fmt(o.placed) : o.date)}</p>
          </div>
          <ol class="order-track" role="list" aria-label="Order progress">${steps.map(([label, when], k) => `
            <li class="order-track__step${k <= at ? " is-done" : ""}${k === at ? " is-now" : ""}"${k === at ? ' aria-current="step"' : ""}>
              <span class="order-track__label">${label}</span>
              <span class="order-track__date">${k <= at && when ? esc(when) : k === at + 1 ? (k === 1 ? "Preparing your order" : "On its way") : "&nbsp;"}</span>
            </li>`).join("")}</ol>
          <div class="order__grid">
            <ul class="order-pieces" role="list">${o.items.map((i) => `
              <li><a class="order-piece" href="${esc(i.url || "/YouLiveToFly/shop/")}">
                <span class="order-piece__figure"><img src="${esc(i.image)}" width="700" height="875" alt="" loading="lazy"></span>
                <span class="order-piece__text">
                  <span class="order-piece__name">${esc(i.title)}</span>
                  <span class="order-piece__meta">${i.size ? `Size ${esc(i.size)}, ` : ""}qty ${i.qty}</span>
                  <span class="order-piece__price">${money(i.price * i.qty)}</span>
                </span>
              </a></li>`).join("")}</ul>
            <dl class="order-facts">
              ${o.tracking ? `<div><dt>Tracking</dt><dd>${esc(o.carrier || "")} ${esc(o.tracking)}</dd></div>` : ""}
              <div><dt>Total</dt><dd class="order-facts__total">${money(o.total)}</dd></div>
            </dl>
          </div>
        </article>
        <div class="contact__actions">
          <button class="btn btn--ghost" type="button" data-track-again>Track another order</button>
          <a class="btn btn--ghost" href="/YouLiveToFly/contact/">Contact us</a>
        </div>`;
    };
    track.addEventListener("submit", (e) => {
      e.preventDefault();
      const id = $("#t-order").value.replace(/[^\d]/g, "");
      const email = $("#t-email").value.trim();
      const ok = [
        setError($("#t-order"), id ? "" : "Please enter your order ID."),
        setError($("#t-email"), isEmail(email) ? "" : "Please enter the email you used at checkout."),
      ].every(Boolean);
      const msg = $("[data-track-msg]");
      if (!ok) { msg.textContent = ""; return firstError(track); }
      const order = read("yltf-orders", []).find((o) => o.number === id);
      if (!order) {
        msg.textContent = "Sorry, the order could not be found. Please contact us if you are having difficulty finding your order details.";
        return;
      }
      msg.textContent = "";
      const result = $("[data-track-result]");
      result.innerHTML = render(order);
      $("[data-track-form-wrap]").hidden = true;
      result.hidden = false;
      result.querySelector("[data-track-again]").addEventListener("click", () => {
        result.hidden = true;
        $("[data-track-form-wrap]").hidden = false;
        track.reset();
        $("#t-order").focus();
      });
    });
  }

  /* Blog: search the stories as you type (archive pages) -------------------- */
  const rows = [...document.querySelectorAll("[data-post-row]")];
  const liveForm = $("[data-post-search-form]");
  if (rows.length && liveForm) {
    const input = liveForm.querySelector("[data-post-search]");
    const none = $("[data-post-empty]");
    const filter = () => {
      const words = input.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
      let shown = 0;
      rows.forEach((r) => {
        const hit = words.every((w) => r.dataset.words.includes(w));
        r.hidden = !hit;
        if (hit) { shown += 1; r.classList.add("is-in"); }
      });
      none.hidden = shown > 0;
    };
    const q = new URLSearchParams(location.search).get("q");
    if (q) { input.value = q; filter(); }
    input.addEventListener("input", filter);
    liveForm.addEventListener("submit", (e) => { e.preventDefault(); filter(); });
  }

  /* Blog sidebar: stick at the top when it fits; when taller than the screen,
     stick by its bottom edge so every part of it can still be reached */
  const sideBar = $(".blog-side");
  if (sideBar) {
    const place = () => {
      const header = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--header-h")) * 16 || 72;
      const top = Math.min(header + 24, window.innerHeight - sideBar.offsetHeight);
      sideBar.style.setProperty("--side-top", `${Math.round(top)}px`);
    };
    place();
    window.addEventListener("resize", place);
    if ("ResizeObserver" in window) new ResizeObserver(place).observe(sideBar);
  }

  /* Search results (/?s=): the same matching as the search panel ------------- */
  const searchPage = $("[data-search-page]");
  if (searchPage) {
    const input = $("[data-search-page-input]");
    const hitsBox = $("[data-search-hits]");
    const title = $("[data-search-title]");
    const countEl = $("[data-search-count]");
    const empty = $("[data-search-empty]");
    const sortSel = $("[data-search-sort]");
    const COLLECTION = { "be-bold": "Be Bold Collection", street: "YLTF Street Collection" };
    let products = [];
    let hits = [];
    const draw = () => {
      const v = sortSel.value;
      const list = v === "price-asc" ? [...hits].sort((a, b) => a.price - b.price)
        : v === "price-desc" ? [...hits].sort((a, b) => b.price - a.price) : hits;
      hitsBox.innerHTML = list.map((p) => `
        <li class="look is-in" data-price="${p.price}">
          <a class="look__link" href="${esc(p.url)}" data-look="${esc(p.slug)}">
            <span class="look__figure"><img src="${esc(p.images[0].thumb)}" width="700" height="875" alt="" loading="lazy" decoding="async"></span>
            <span class="look__info"><span class="look__name">${esc(p.title)}</span><span class="look__price">${money(p.price)}</span></span>
          </a>
        </li>`).join("");
    };
    const run = () => {
      const q = input.value.trim();
      const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
      hits = terms.length ? products.filter((p) => {
        const hay = `${p.title} ${COLLECTION[p.collection] || ""}`.toLowerCase();
        return terms.every((t) => hay.includes(t));
      }) : products;
      title.textContent = q ? `Search results: “${q}”` : "Search results";
      document.title = `${title.textContent} – You Live to Fly`;
      countEl.textContent = `${hits.length} ${hits.length === 1 ? "product" : "products"}`;
      empty.hidden = hits.length > 0;
      draw();
    };
    input.value = new URLSearchParams(location.search).get("s") || "";
    catalogue().then((cat) => { products = cat.filter((p) => p.images.length); run(); });
    let timer;
    input.addEventListener("input", () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        run();
        const url = new URL(location.href);
        url.pathname = "/YouLiveToFly/";
        url.searchParams.set("s", input.value.trim());
        url.searchParams.set("post_type", "product");
        history.replaceState(null, "", url);
      }, 150);
    });
    $("[data-search-page-form]").addEventListener("submit", (e) => { e.preventDefault(); run(); });
    sortSel.addEventListener("change", draw);
  }

  /* Exhibition: wall photos load as they come near and fade in when ready ----- */
  document.querySelectorAll(".wall__btn img").forEach((im) => {
    const done = () => im.classList.add("is-loaded");
    if (im.complete && im.naturalWidth) done(); else { im.addEventListener("load", done, { once: true }); im.addEventListener("error", done, { once: true }); }
  });

  /* Exhibition: the full-screen viewer ---------------------------------------- */
  const viewer = $("[data-viewer]");
  if (viewer && typeof viewer.showModal === "function") {
    const list = JSON.parse($("[data-viewer-photos]").textContent);
    const img = $("[data-viewer-img]");
    const count = $("[data-viewer-count]");
    const tiles = [...document.querySelectorAll("[data-wall]")];
    let at = 0;
    /* the wall shows the light 640px photo; the viewer opens on it at once
       (already loaded) and sharpens into the full one when that arrives */
    const lowOf = (src) => src.replace(/\.webp$/, "-640.webp");
    const show = (k) => {
      at = (k + list.length) % list.length;
      const src = list[at];
      const tile = tiles[at];
      const ratio = tile ? parseFloat(getComputedStyle(tile.closest(".wall__item")).getPropertyValue("--r")) : 0;
      if (ratio) img.style.setProperty("--ar", ratio);
      img.classList.remove("is-sharp");
      img.src = lowOf(src);
      img.classList.add("is-in");
      const next = new Image();
      next.src = src;
      (next.decode ? next.decode() : Promise.resolve()).catch(() => {}).then(() => {
        if (list[at] !== src) return;   /* moved on before it loaded */
        img.src = src;
        img.classList.add("is-sharp");
      });
      count.textContent = `${String(at + 1).padStart(3, "0")} / ${list.length}`;
      [1, -1].forEach((d) => { new Image().src = list[(at + d + list.length) % list.length]; });   /* the neighbours, ready */
    };
    document.addEventListener("click", (e) => {
      const tile = e.target.closest("[data-wall]");
      if (!tile) return;
      show(Number(tile.dataset.wall));
      viewer.showModal();
      document.body.classList.add("is-locked");
    });
    viewer.addEventListener("click", (e) => {
      const step = e.target.closest("[data-viewer-step]");
      if (step) { show(at + Number(step.dataset.viewerStep)); return; }
      if (e.target.closest("[data-viewer-close]") || e.target === viewer || e.target.classList.contains("viewer__stage")) viewer.close();
    });
    viewer.addEventListener("keydown", (e) => {
      if (e.key === "ArrowRight") { e.preventDefault(); show(at + 1); }
      if (e.key === "ArrowLeft") { e.preventDefault(); show(at - 1); }
    });
    let startX = null;   /* swipe on touch screens */
    viewer.addEventListener("pointerdown", (e) => { startX = e.clientX; });
    viewer.addEventListener("pointerup", (e) => {
      if (startX === null) return;
      const dx = e.clientX - startX;
      startX = null;
      if (Math.abs(dx) > 50 && e.pointerType !== "mouse") show(at + (dx < 0 ? 1 : -1));
    });
    viewer.addEventListener("close", () => {
      document.body.classList.remove("is-locked");
      const tile = tiles[at];   /* back on the wall where the visitor stopped */
      tile?.scrollIntoView({ block: "center" });
      tile?.focus({ preventScroll: true });
    });
  }

  /* 404: open the store search ------------------------------------------------ */
  $("[data-search-trigger]")?.addEventListener("click", () => $("[data-search-open]")?.click());

  /* Text pages: mark the section being read in the "on this page" list ------- */
  const toc = $(".doc__toc");
  if (toc && "IntersectionObserver" in window) {
    const links = [...toc.querySelectorAll("a")];
    const heads = links.map((a) => document.getElementById(decodeURIComponent(a.hash.slice(1)))).filter(Boolean);
    const io = new IntersectionObserver((entries) => {
      entries.forEach((en) => {
        if (!en.isIntersecting) return;
        links.forEach((a) => a.setAttribute("aria-current", String(a.hash === `#${en.target.id}`)));
      });
    }, { rootMargin: "-20% 0px -70% 0px" });
    heads.forEach((h) => io.observe(h));
  }
})();
