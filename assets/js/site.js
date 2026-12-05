/* You Live to Fly — site behaviour.
   Everything on the page is usable without this file. It adds:
   the solid header on scroll, the hero entrance, scroll reveals,
   the search panel, the mobile menu, Escape for the Shop menu,
   and the newsletter field's validation message. */
(() => {
  /* /?s=... is WordPress's search address; on static hosting it lands on the
     home page, so hand it to the search results page */
  if (new URLSearchParams(location.search).has("s") && document.body.dataset.page !== "search"
      && !document.querySelector("[data-search-page]")) {
    location.replace(new URL("search/" + location.search, document.baseURI).href);
    return;
  }
  /* a reload starts at the top; back and forward return to where you were */
  if ("scrollRestoration" in history) {
    history.scrollRestoration = "manual";
    const spot = "yltf-scroll:" + location.pathname + location.search;
    const nav = performance.getEntriesByType?.("navigation")[0];
    if (nav?.type === "back_forward") {
      const y = Number(sessionStorage.getItem(spot)) || 0;
      if (y) window.addEventListener("load", () => window.scrollTo(0, y), { once: true });
    } else if (!location.hash) {
      window.scrollTo(0, 0);
    }
    window.addEventListener("pagehide", () => sessionStorage.setItem(spot, String(Math.round(window.scrollY))));
  }

  const root = document.documentElement;
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const header = document.querySelector("[data-header]");

  /* Header: transparent over the hero, solid once the page moves -------- */
  if (header) {
    let ticking = false;
    const update = () => {
      header.classList.toggle("is-solid", window.scrollY > 8);
      ticking = false;
    };
    update();
    window.addEventListener("scroll", () => {
      if (!ticking) {
        ticking = true;
        requestAnimationFrame(update);
      }
    }, { passive: true });
  }

  /* Hero entrance: start only when the photos are decoded, so the walk-in
     never stutters on half-loaded images ------------------------------- */
  const hero = document.querySelector("[data-hero]");
  if (hero) {
    const start = () => requestAnimationFrame(() => requestAnimationFrame(() => hero.classList.add("is-ready")));
    const images = [...hero.querySelectorAll("img")];
    const decoded = images.map((img) => (img.decode ? img.decode().catch(() => {}) : Promise.resolve()));
    Promise.race([Promise.all(decoded), new Promise((r) => setTimeout(r, 2500))]).then(start);
  }

  /* Hero introduction: the five looks arrive one by one. Each walk plays in
     the middle of the hero and freezes on the moment that matches the product
     photo. The photo appears exactly over the frozen model while the film
     fades away (the runway turns into the grey floor, the model into the
     cut-out), holds, then slides to its place in the line-up, filling the
     places from the outside in. About fifteen
     seconds, once per visit; then the line-up rests and is fully interactive.
     Reduced motion and repeat visits see it finished.
     The hero clips are cut so the freeze frame is at 1.8 s with the model
     centred, her head at 8% and her feet at 94% of the frame height. */
  const lineup = hero && hero.querySelector(".lineup");
  const walkers = lineup ? [...lineup.querySelectorAll(".lineup__item")] : [];
  const clipOf = (li) => li.querySelector("[data-hero-clip]")?.dataset.heroClip;
  let introSeen = false;
  try { introSeen = sessionStorage.getItem("yltf-intro") === "1"; } catch (err) { /* storage unavailable */ }
  /* a reload always plays it again; coming back from another page does not */
  if (performance.getEntriesByType?.("navigation")[0]?.type === "reload") introSeen = false;
  if (hero && walkers.length && walkers.every(clipOf) && !reduceMotion && !introSeen) {
    hero.classList.add("is-intro");
    const START = 0.7;
    const FREEZE = 1.8;
    const HEAD = 0.08;
    const FEET = 0.94;
    const ease = "cubic-bezier(0.65, 0, 0.35, 1)";
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    /* one video per look, all loading at once (about 1 MB together) */
    const stages = walkers.map((li) => {
      const v = document.createElement("video");
      v.className = "hero__stage";
      v.muted = true;
      v.playsInline = true;
      v.preload = "auto";
      v.setAttribute("aria-hidden", "true");
      v.src = clipOf(li);
      hero.appendChild(v);
      return v;
    });

    /* where the model stands inside each cut-out photo: top and bottom of the
       opaque pixels, and the middle of the head (capes and trains swing wide,
       the head is where she is) */
    const silhouette = (img) => {
      const fallback = { top: 0.03, bottom: 0.99, cx: 0.5 };
      try {
        const w = 90;
        const h = Math.round((w * img.naturalHeight) / img.naturalWidth) || 112;
        const c = document.createElement("canvas");
        c.width = w;
        c.height = h;
        const g = c.getContext("2d", { willReadFrequently: true });
        g.drawImage(img, 0, 0, w, h);
        const px = g.getImageData(0, 0, w, h).data;
        const solid = (x, y) => px[(y * w + x) * 4 + 3] > 60;
        let top = -1;
        let bottom = -1;
        for (let y = 0; y < h && top < 0; y += 1) for (let x = 0; x < w; x += 1) if (solid(x, y)) { top = y; break; }
        for (let y = h - 1; y >= 0 && bottom < 0; y -= 1) for (let x = 0; x < w; x += 1) if (solid(x, y)) { bottom = y; break; }
        if (top < 0 || bottom <= top) return fallback;
        let sum = 0;
        let n = 0;
        const headEnd = top + Math.max(2, Math.round((bottom - top) * 0.1));
        for (let y = top; y <= headEnd; y += 1) for (let x = 0; x < w; x += 1) if (solid(x, y)) { sum += x; n += 1; }
        return { top: top / h, bottom: (bottom + 1) / h, cx: n ? (sum / n + 0.5) / w : 0.5 };
      } catch (err) {
        return fallback;
      }
    };

    /* the transform that puts the line-up photo exactly over the frozen model */
    const overModel = (v, fig, img, sil) => {
      const s = v.getBoundingClientRect();
      const d = fig.getBoundingClientRect();
      const k = Math.min(d.width / img.naturalWidth, d.height / img.naturalHeight);
      const iw = img.naturalWidth * k;
      const ih = img.naturalHeight * k;
      const il = d.left + (d.width - iw) / 2;
      const it = d.bottom - ih;
      const pTop = it + sil.top * ih;
      const pBottom = it + sil.bottom * ih;
      const pCx = il + sil.cx * iw;
      const vTop = s.top + HEAD * s.height;
      const vBottom = s.top + FEET * s.height;
      const vCx = s.left + s.width / 2;
      const sc = (vBottom - vTop) / (pBottom - pTop);
      const ox = d.left + d.width / 2;   /* the figure scales from its bottom centre */
      const dx = vCx - (ox + (pCx - ox) * sc);
      const dy = vBottom - (d.bottom + (pBottom - d.bottom) * sc);
      return `translate3d(${dx}px, ${dy}px, 0) scale(${sc})`;
    };

    /* play to the freeze frame; a slow or hidden tab never holds it up */
    const playToFreeze = (v) => new Promise((resolve) => {
      let done = false;
      const stop = () => {
        if (done) return;
        done = true;
        v.pause();
        const settle = () => resolve();
        v.addEventListener("seeked", settle, { once: true });
        try { v.currentTime = FREEZE; } catch (err) { settle(); }
        setTimeout(settle, 350);
      };
      const tick = () => {
        if (done) return;
        if (v.currentTime >= FREEZE - 0.04) stop();
        else requestAnimationFrame(tick);
      };
      try { v.currentTime = START; } catch (err) { /* not loaded yet */ }
      v.play().catch(() => {});
      requestAnimationFrame(tick);
      setTimeout(stop, (FREEZE - START) * 1000 + 1600);
    });

    const finish = () => {
      walkers.forEach((li) => {
        li.classList.add("is-landed", "is-settled");
        li.querySelector(".lineup__figure").getAnimations().forEach((a) => a.finish());
      });
      stages.forEach((v) => v.remove());
      hero.classList.remove("is-intro");
      if (lineup.scrollLeft) lineup.scrollTo({ left: 0, behavior: "smooth" });
      try { sessionStorage.setItem("yltf-intro", "1"); } catch (err) { /* storage unavailable */ }
    };

    const run = async () => {
      await wait(250);
      let landing = Promise.resolve();
      /* the places fill from the outside in, the middle one (under the film)
         last; on a phone the row scrolls, so it simply fills left to right */
      const scrolls = lineup.scrollWidth > lineup.clientWidth + 2;
      const order = [];
      if (scrolls) walkers.forEach((li, i) => order.push(i));
      else {
        for (let lo = 0, hi = walkers.length - 1; lo <= hi; lo += 1, hi -= 1) {
          order.push(lo);
          if (hi !== lo) order.push(hi);
        }
      }
      for (const k of order) {
        const li = walkers[k];
        const v = stages[k];
        const fig = li.querySelector(".lineup__figure");
        const img = fig.querySelector("img");
        /* on a phone the line-up scrolls: keep the place being filled in view */
        if (lineup.scrollWidth > lineup.clientWidth + 2) {
          lineup.scrollLeft = li.offsetLeft - (lineup.clientWidth - li.offsetWidth) / 2;
        }
        /* 1. the walk plays in the middle and stops on the matching moment */
        v.classList.add("is-on");
        await playToFreeze(v);
        await wait(150);

        /* 2. the photo appears over the model while the film fades to the floor */
        const at = overModel(v, fig, img, silhouette(img));
        li.classList.add("is-landed");
        const dissolve = 750;
        fig.animate([{ transform: at, opacity: 0 }, { transform: at, opacity: 1 }],
          { duration: dissolve, easing: "linear", fill: "both" });
        await v.animate([{ opacity: 1 }, { opacity: 0 }],
          { duration: dissolve, delay: 100, easing: "ease-in", fill: "forwards" }).finished.catch(() => {});
        v.remove();
        await wait(180);

        /* 3. it slides to its place; the next walk starts as it leaves */
        fig.getAnimations().forEach((a) => a.cancel());
        landing = fig.animate([{ transform: at, opacity: 1 }, { transform: "none", opacity: 1 }],
          { duration: scrolls ? 650 : 1000, easing: ease }).finished
          .then(() => li.classList.add("is-settled")).catch(() => {});
        if (scrolls) await landing;   /* a phone shows one place at a time */
        else await wait(450);
      }
      await landing;
      await wait(500);
      finish();
    };
    /* start once the page's images are ready, like the plain entrance */
    if (hero.classList.contains("is-ready")) run();
    else new MutationObserver((m, obs) => { if (hero.classList.contains("is-ready")) { obs.disconnect(); run(); } })
      .observe(hero, { attributes: true, attributeFilter: ["class"] });
  }

  /* Scroll reveal: elements inside sections rise in as they arrive ------ */
  const revealables = [...document.querySelectorAll("[data-reveal]")];
  if (revealables.length) {
    if (reduceMotion || !("IntersectionObserver" in window)) {
      revealables.forEach((el) => el.classList.add("is-in"));
    } else {
      const io = new IntersectionObserver((entries) => {
        const arriving = entries
          .filter((e) => e.isIntersecting)
          .map((e) => e.target)
          .sort((a, b) => {
            const ra = a.getBoundingClientRect();
            const rb = b.getBoundingClientRect();
            return Math.round(ra.top - rb.top) || ra.left - rb.left;
          });
        /* elements that arrive together are staggered in reading order */
        arriving.forEach((el, i) => {
          el.style.setProperty("--reveal-delay", `${Math.min(i, 5) * 110}ms`);
          el.classList.add("is-in");
          io.unobserve(el);
        });
      }, { rootMargin: "0px 0px -12% 0px", threshold: 0.12 });
      revealables.forEach((el) => io.observe(el));
    }
  }

  /* Shop menu: Escape closes it until the pointer or focus leaves -------- */
  document.querySelectorAll(".site-nav__item--has-menu").forEach((item) => {
    item.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      item.classList.add("is-closed");
      item.querySelector(".site-nav__link")?.focus();
    });
    const reset = () => item.classList.remove("is-closed");
    item.addEventListener("mouseleave", reset);
    item.addEventListener("focusout", (e) => {
      if (!item.contains(e.relatedTarget)) reset();
    });
  });

  /* Modal panels (search, mobile menu): native <dialog> keeps focus inside,
     closes on Escape, and returns focus to the button that opened it ---- */
  const wireDialog = (dialog, opener, closer) => {
    if (!dialog || !opener || typeof dialog.showModal !== "function") return;
    opener.addEventListener("click", () => {
      dialog.showModal();
      opener.setAttribute("aria-expanded", "true");
      document.body.classList.add("is-locked");
      dialog.dispatchEvent(new Event("opened"));
    });
    dialog.addEventListener("close", () => {
      opener.setAttribute("aria-expanded", "false");
      document.body.classList.remove("is-locked");
      opener.focus();
    });
    closer?.addEventListener("click", () => dialog.close());
    dialog.addEventListener("click", (e) => {
      if (e.target === dialog) dialog.close();   /* click on the backdrop */
    });
  };

  const drawer = document.getElementById("drawer");
  wireDialog(drawer, document.querySelector("[data-drawer-open]"), drawer?.querySelector("[data-drawer-close]"));

  /* Search: live results from the catalogue as you type ----------------- */
  const search = document.getElementById("search");
  wireDialog(search, document.querySelector("[data-search-open]"), search?.querySelector("[data-search-close]"));

  if (search) {
    const input = search.querySelector("[data-search-input]");
    const form = search.querySelector("[data-search-form]");
    const idle = search.querySelector("[data-search-idle]");
    const popular = search.querySelector("[data-search-popular]");
    const wrap = search.querySelector("[data-search-results-wrap]");
    const list = search.querySelector("[data-search-results]");
    const status = search.querySelector("[data-search-status]");
    const all = search.querySelector("[data-search-all]");
    const POPULAR = [
      "ready-to-conquer-metallic-brocade-4-piece-matching-pants-set",
      "forever-charming-side-cutout-organza-gown",
      "definite-allure-gold-pom-pom-mini-dress",
      "significant-persona-tie-dye-denim-sleeveless-gown",
      "ylf-rose-hoodie",
      "conquering-attitude-black-wash-denim-jacket-and-pants-set",
    ];
    const COLLECTION = { "be-bold": "Be Bold Collection", street: "YLTF Street Collection" };
    let products = null;

    const esc = (s) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    const money = (n) => "$" + Number(n).toLocaleString("en-US", { maximumFractionDigits: 0 });
    const card = (p) => {
      const img = p.images[0];
      return `<li class="look"><a class="look__link" href="${esc(p.url)}" data-look="${esc(p.slug)}">
        <span class="look__figure"><img${img.alpha ? "" : ' class="is-opaque"'} src="${esc(img.thumb || img.file)}" width="700" height="875" alt="" loading="lazy" decoding="async"></span>
        <span class="look__info"><span class="look__name">${esc(p.title)}</span><span class="look__price">${money(p.price)}</span></span>
      </a></li>`;
    };

    const load = () => {
      if (products) return Promise.resolve(products);
      return fetch("assets/data/products.json")
        .then((r) => r.json())
        .then((data) => (products = data.filter((p) => p.images.length)))
        .catch(() => (products = []));
    };

    const render = () => {
      const q = input.value.trim();
      if (!q) {
        idle.hidden = false;
        wrap.hidden = true;
        return;
      }
      const terms = q.toLowerCase().split(/\s+/);
      const hits = products.filter((p) => {
        const hay = `${p.title} ${COLLECTION[p.collection] || ""}`.toLowerCase();
        return terms.every((t) => hay.includes(t));
      });
      idle.hidden = true;
      wrap.hidden = false;
      status.textContent = hits.length
        ? `${hits.length} ${hits.length === 1 ? "product" : "products"} for “${q}”`
        : `No products match “${q}”`;
      list.innerHTML = hits.slice(0, 12).map(card).join("");
      all.hidden = hits.length <= 12;
      all.href = `/YouLiveToFly/?s=${encodeURIComponent(q)}&post_type=product`;
    };

    search.addEventListener("opened", () => {
      input.focus();
      load().then(() => {
        if (!popular.children.length) {
          popular.innerHTML = POPULAR.map((s) => products.find((p) => p.slug === s)).filter(Boolean).map(card).join("");
        }
        render();
      });
    });

    let timer;
    input.addEventListener("input", () => {
      clearTimeout(timer);
      timer = setTimeout(() => load().then(render), 120);
    });
    form.addEventListener("submit", (e) => {
      if (!input.value.trim()) e.preventDefault();
    });
  }

  /* Newsletter forms (footer and pop-up): honest validation messages ---- */
  document.querySelectorAll("[data-newsletter]").forEach((nl) => {
    const field = nl.querySelector("input[type=email]");
    const msg = nl.querySelector("[data-newsletter-msg]");
    nl.addEventListener("submit", (e) => {
      e.preventDefault();
      if (!field.value.trim() || !field.checkValidity()) {
        field.setAttribute("aria-invalid", "true");
        msg.textContent = "Please enter a valid email address.";
        field.focus();
        return;
      }
      field.removeAttribute("aria-invalid");
      msg.textContent = "Thank you for subscribing.";
      nl.reset();
      try { localStorage.setItem("yltf-nl", "subscribed"); } catch (err) { /* storage unavailable */ }
    });
    field.addEventListener("input", () => {
      if (field.getAttribute("aria-invalid") === "true" && field.checkValidity()) {
        field.removeAttribute("aria-invalid");
        msg.textContent = "";
      }
    });
  });

  /* Side cart --------------------------------------------------------------
     Prototype: the bag lives in this browser (localStorage). In the theme the
     same panel is filled from the WooCommerce Store API. */
  const cartEl = document.getElementById("cart");
  const cart = (() => {
    const KEY = "yltf-bag";
    const money = (n) => "$" + Number(n).toLocaleString("en-US", { maximumFractionDigits: 0 });
    const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    let items = [];
    try { items = JSON.parse(localStorage.getItem(KEY) || "[]"); } catch (err) { items = []; }
    const save = () => { try { localStorage.setItem(KEY, JSON.stringify(items)); } catch (err) { /* storage unavailable */ } };
    const count = () => items.reduce((n, i) => n + i.qty, 0);
    let opener = null;

    const badge = () => {
      const n = count();
      document.querySelectorAll(".bag__count").forEach((b) => {
        b.textContent = n;
        if (b.nextElementSibling) b.nextElementSibling.textContent = `Bag, ${n} ${n === 1 ? "item" : "items"}`;
      });
    };

    const listeners = [];
    const render = (newKey) => {
      badge();
      listeners.forEach((fn) => fn(items.map((i) => ({ ...i }))));
      if (!cartEl) return;
      const list = cartEl.querySelector("[data-cart-items]");
      const n = count();
      cartEl.querySelector("[data-cart-count]").textContent = n ? `(${n})` : "";
      cartEl.querySelector("[data-cart-empty]").hidden = n > 0;
      cartEl.querySelector("[data-cart-foot]").hidden = n === 0;
      cartEl.querySelector("[data-cart-subtotal]").textContent = money(items.reduce((s, i) => s + i.price * i.qty, 0));
      list.innerHTML = items.map((i) => `
        <li class="cart-item${i.key === newKey ? " is-new" : ""}" data-key="${esc(i.key)}">
          <a class="cart-item__figure" href="${esc(i.url)}"><img src="${esc(i.image)}" width="700" height="875" alt=""></a>
          <div class="cart-item__info">
            <a class="cart-item__name" href="${esc(i.url)}">${esc(i.title)}</a>
            ${i.size ? `<span class="cart-item__meta">Size ${esc(i.size)}</span>` : ""}
            <div class="qty" role="group" aria-label="Quantity">
              <button type="button" data-qty="-1" aria-label="One less">&minus;</button>
              <output aria-live="polite">${i.qty}</output>
              <button type="button" data-qty="1" aria-label="One more">+</button>
            </div>
          </div>
          <div class="cart-item__side">
            <span>${money(i.price * i.qty)}</span>
            <button class="cart-item__remove" type="button" data-remove>Remove</button>
          </div>
        </li>`).join("");
    };

    const open = (from) => {
      if (!cartEl || typeof cartEl.showModal !== "function") return;
      opener = from || document.activeElement;
      if (!cartEl.open) {
        document.querySelectorAll("dialog[open]").forEach((d) => { if (d !== cartEl && d.id !== "lookview" && d.id !== "film") d.close(); });
        cartEl.showModal();
        document.body.classList.add("is-locked");
      }
    };

    const add = (item, from) => {
      const key = `${item.slug}|${item.size || ""}`;
      const found = items.find((i) => i.key === key);
      if (found) found.qty += 1; else items.push({ ...item, key, qty: 1 });
      save();
      render(key);
      const added = cartEl?.querySelector("[data-cart-added]");
      if (added) {
        added.hidden = false;
        added.querySelector("[data-cart-added-text]").textContent = `Added to your bag: ${item.title}${item.size ? ", size " + item.size : ""}`;
        added.style.animation = "none"; void added.offsetWidth; added.style.animation = "";
      }
      open(from);
    };

    if (cartEl) {
      cartEl.querySelector("[data-cart-close]")?.addEventListener("click", () => cartEl.close());
      cartEl.addEventListener("click", (e) => {
        if (e.target === cartEl) return cartEl.close();
        const row = e.target.closest("[data-key]");
        if (!row) return;
        const item = items.find((i) => i.key === row.dataset.key);
        if (!item) return;
        const step = e.target.closest("[data-qty]");
        if (step) item.qty = Math.max(0, item.qty + Number(step.dataset.qty));
        if (e.target.closest("[data-remove]")) item.qty = 0;
        if (step || e.target.closest("[data-remove]")) {
          items = items.filter((i) => i.qty > 0);
          save();
          render();
        }
      });
      cartEl.addEventListener("close", () => {
        cartEl.querySelector("[data-cart-added]").hidden = true;
        if (!document.querySelector("dialog[open]")) document.body.classList.remove("is-locked");
        opener?.focus?.({ preventScroll: true });
      });
      document.querySelectorAll("[data-cart-open]").forEach((a) => a.addEventListener("click", (e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey) return;
        e.preventDefault();
        cartEl.querySelector("[data-cart-added]").hidden = true;
        open(a);
      }));
    }
    const setQty = (key, qty) => {
      const item = items.find((i) => i.key === key);
      if (!item) return;
      item.qty = Math.max(0, qty);
      items = items.filter((i) => i.qty > 0);
      save();
      render();
    };
    const clear = () => { items = []; save(); render(); };
    const on = (fn) => { listeners.push(fn); fn(items.map((i) => ({ ...i }))); };
    render();
    return { add, open, setQty, clear, on, items: () => items.map((i) => ({ ...i })) };
  })();
  window.yltfCart = cart;

  /* Newsletter pop-up: offered once per visitor, after a real moment of
     interest (12 s or half the page), never over another panel ------------ */
  const pop = document.getElementById("newsletter-pop");
  if (pop && typeof pop.showModal === "function") {
    let seen = null;
    try { seen = localStorage.getItem("yltf-nl"); } catch (err) { seen = "unavailable"; }
    const offer = () => {
      if (pop.open || seen || document.body.dataset.noPopup !== undefined) return;
      if (document.querySelector("dialog[open]")) { setTimeout(offer, 4000); return; }
      seen = "shown";
      try { localStorage.setItem("yltf-nl", `dismissed:${Date.now()}`); } catch (err) { /* storage unavailable */ }
      pop.showModal();
      document.body.classList.add("is-locked");
    };
    if (!seen) {
      const timer = setTimeout(offer, 12000);
      const onScroll = () => {
        const depth = (window.scrollY + window.innerHeight) / document.documentElement.scrollHeight;
        if (depth > 0.5) { clearTimeout(timer); window.removeEventListener("scroll", onScroll); offer(); }
      };
      window.addEventListener("scroll", onScroll, { passive: true });
    }
    pop.querySelectorAll("[data-nl-close]").forEach((b) => b.addEventListener("click", () => pop.close()));
    pop.addEventListener("click", (e) => { if (e.target === pop) pop.close(); });
    pop.addEventListener("close", () => {
      if (!document.querySelector("dialog[open]")) document.body.classList.remove("is-locked");
    });
  }

  /* Dropdown: a listbox in the site's design that drives a hidden <select> */
  document.querySelectorAll("[data-dropdown]").forEach((dd) => {
    const select = dd.querySelector("select");
    const button = dd.querySelector("[data-dropdown-button]");
    const value = dd.querySelector("[data-dropdown-value]");
    const list = dd.querySelector("[data-dropdown-list]");
    if (!select || !button || !list) return;
    const id = (select.id || select.name || select.dataset.sort || "dd").replace(/\W/g, "");
    /* an empty-value option is the placeholder: shown on the button, never offered as a choice */
    list.innerHTML = [...select.options].filter((o) => o.value !== "").map((o, i) =>
      `<li class="dropdown__option" role="option" id="${id}-opt-${i}" data-value="${o.value}" aria-selected="${o.selected && o.value !== ""}">${o.textContent}</li>`).join("");
    const options = [...list.children];
    let active = 0;
    const setActive = (i) => {
      active = (i + options.length) % options.length;
      options.forEach((o, k) => o.classList.toggle("is-active", k === active));
      list.setAttribute("aria-activedescendant", options[active].id);
      options[active].scrollIntoView({ block: "nearest" });
    };
    let typed = "";
    let typedAt = 0;
    const typeAhead = (ch) => {
      const now = performance.now();
      typed = now - typedAt > 700 ? ch : typed + ch;
      typedAt = now;
      const hit = options.findIndex((o) => o.textContent.toLowerCase().startsWith(typed));
      if (hit >= 0) setActive(hit);
    };
    const open = () => {
      list.hidden = false;
      button.setAttribute("aria-expanded", "true");
      setActive(Math.max(0, options.findIndex((o) => o.dataset.value === select.value)));
      list.focus();
    };
    const close = (refocus = true) => {
      list.hidden = true;
      button.setAttribute("aria-expanded", "false");
      if (refocus) button.focus();
    };
    const choose = (i) => {
      select.value = options[i].dataset.value;
      options.forEach((o, k) => o.setAttribute("aria-selected", String(k === i)));
      value.textContent = options[i].textContent;
      dd.classList.toggle("is-placeholder", !select.value);
      select.dispatchEvent(new Event("change", { bubbles: true }));
      close();
    };
    dd.classList.toggle("is-placeholder", !select.value);
    button.addEventListener("click", () => (list.hidden ? open() : close()));
    button.addEventListener("keydown", (e) => {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) { e.preventDefault(); open(); }
    });
    list.addEventListener("click", (e) => {
      const o = e.target.closest("[role=option]");
      if (o) choose(options.indexOf(o));
    });
    list.addEventListener("mousemove", (e) => {
      const o = e.target.closest("[role=option]");
      if (o) setActive(options.indexOf(o));
    });
    list.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown") { e.preventDefault(); setActive(active + 1); }
      else if (e.key === "ArrowUp") { e.preventDefault(); setActive(active - 1); }
      else if (e.key === "Home") { e.preventDefault(); setActive(0); }
      else if (e.key === "End") { e.preventDefault(); setActive(options.length - 1); }
      else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); choose(active); }
      else if (e.key === "Escape") { e.preventDefault(); close(); }
      else if (e.key === "Tab") close(false);
      else if (e.key.length === 1 && /\S/.test(e.key)) typeAhead(e.key.toLowerCase());
    });
    document.addEventListener("click", (e) => { if (!list.hidden && !dd.contains(e.target)) close(false); });
  });

  /* Archive sorting (shop and collection pages) ----------------------------- */
  document.querySelectorAll("[data-sort]").forEach((select) => {
    const target = document.querySelector(select.dataset.sort);
    if (!target) return;
    const looks = [...target.children];
    looks.forEach((li, i) => { li.dataset.index = i; });
    select.addEventListener("change", () => {
      const v = select.value;
      const sorted = [...looks].sort((a, b) => {
        if (v === "price-asc") return a.dataset.price - b.dataset.price;
        if (v === "price-desc") return b.dataset.price - a.dataset.price;
        return a.dataset.index - b.dataset.index;
      });
      sorted.forEach((li) => { li.classList.add("is-in"); target.appendChild(li); });
    });
  });

  /* Look view: click a look and it takes over the screen ----------------
     The figure travels from its place to the stage (FLIP with the Web
     Animations API), the panel offers sizes, add to bag, more photos and
     related looks. Arrows / swipe walk the line. Escape or Back closes and
     the figure returns to its spot. The page address carries ?look=slug. */
  const lv = document.getElementById("lookview");
  if (lv && typeof lv.showModal === "function") {
    const $ = (sel) => lv.querySelector(sel);
    const ui = {
      stage: $("[data-lv-stage]"), img: $("[data-lv-img]"), count: $("[data-lv-count]"),
      prev: $("[data-lv-prev]"), next: $("[data-lv-next]"), close: $("[data-lv-close]"),
      content: $("[data-lv-content]"), title: $("[data-lv-title]"), price: $("[data-lv-price]"),
      collection: $("[data-lv-collection]"), thumbs: $("[data-lv-thumbs]"), form: $("[data-lv-form]"),
      sizesWrap: $("[data-lv-sizes-wrap]"), sizes: $("[data-lv-sizes]"), add: $("[data-lv-add]"),
      details: $("[data-lv-details]"), msg: $("[data-lv-msg]"), custom: $("[data-lv-custom]"),
      moreTitle: $("[data-lv-more-title]"), more: $("[data-lv-more]"),
    };
    const COLLECTION = { "be-bold": "Be Bold Collection", street: "YLTF Street Collection" };
    const COLOURS = ["black", "white", "cream", "khaki", "red", "rose", "blue", "grey"];
    const ease = "cubic-bezier(0.16, 1, 0.3, 1)";
    const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    const money = (n) => "$" + Number(n).toLocaleString("en-US", { maximumFractionDigits: 0 });
    let catalogue = null;
    let set = [];          // slugs the arrows walk through
    let index = 0;
    let source = null;     // the image the look came from, to fly back to
    let pushed = false;
    let busy = false;

    const load = () => catalogue
      ? Promise.resolve(catalogue)
      : fetch("assets/data/products.json").then((r) => r.json()).then((d) => (catalogue = d));
    const bySlug = (slug) => catalogue.find((p) => p.slug === slug);
    const bag = document.querySelector(".bag__count");

    /* Related looks: the client's own pairings first, then the matching
       hoodie/joggers for Street, then the nearest looks by price. */
    const related = (p) => {
      const others = catalogue.filter((x) => x.slug !== p.slug && x.images.length);
      if (p.pairs && p.pairs.length) {
        return { title: "Complete the look", items: p.pairs.map(bySlug).filter(Boolean).slice(0, 3) };
      }
      if (p.collection === "street") {
        const t = p.title.toLowerCase();
        const colour = COLOURS.find((c) => t.includes(c));
        const want = /hoodie|jacket/.test(t) ? /jogger|pants/ : /jogger|pants/.test(t) ? /hoodie|jacket/ : null;
        const partners = want ? others.filter((x) => x.collection === "street" && want.test(x.title.toLowerCase())) : [];
        partners.sort((a, b) => (b.title.toLowerCase().includes(colour) ? 1 : 0) - (a.title.toLowerCase().includes(colour) ? 1 : 0));
        if (partners.length) return { title: "Complete the look", items: partners.slice(0, 3) };
      }
      const same = others.filter((x) => x.collection === p.collection)
        .sort((a, b) => Math.abs(a.price - p.price) - Math.abs(b.price - p.price));
      return { title: p.collection === "street" ? "More from Street" : "More from the runway", items: same.slice(0, 3) };
    };

    const showImage = (img) => {
      ui.img.src = img.file;
      ui.img.classList.toggle("is-opaque", !img.alpha);
    };

    /* The runway walk: pieces that were in the show play their walk as the
       look opens; the photos are a tap away in the strip below */
    const walk = lv.querySelector("[data-lv-walk]");
    let walkFor = null;
    const pressThumb = (sel) => ui.thumbs.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b.matches(sel))));
    const stopWalk = () => {
      walkFor = null;
      ui.stage.classList.remove("is-walking");
      walk.pause();
    };
    walk.addEventListener("ended", () => {
      ui.stage.classList.remove("is-walking");
      walkFor = null;
      pressThumb('[data-i="0"]');
      const bar = ui.thumbs.querySelector("[data-walk-progress]");
      if (bar) bar.style.transform = "scaleX(0)";
      const current = bySlug(set[index]);
      if (current) showImage(current.images[0]);
    });
    walk.addEventListener("timeupdate", () => {
      const bar = ui.thumbs.querySelector("[data-walk-progress]");
      if (bar && walk.duration) bar.style.transform = `scaleX(${walk.currentTime / walk.duration})`;
    });
    const startWalk = (p) => {
      if (!p || !p.clip || reduceMotion || !lv.open) return;
      walkFor = p.slug;
      if (walk.getAttribute("src") !== p.clip.src) {
        walk.poster = p.clip.poster;
        walk.src = p.clip.src;
      }
      try { walk.currentTime = 0; } catch (err) { /* not loaded yet */ }
      walk.play().then(() => {
        if (walkFor !== p.slug || !lv.open) { walk.pause(); return; }
        figure.classList.remove("is-zooming");
        ui.stage.classList.add("is-walking");
        pressThumb("[data-walk]");
      }).catch(() => {});
    };

    const fill = (p) => {
      ui.title.textContent = p.title;
      ui.price.textContent = money(p.price);
      ui.collection.textContent = COLLECTION[p.collection] || "";
      ui.details.href = p.url;
      showImage(p.images[0]);

      /* the photos first, the walk last; up to five sit in one row */
      const tiles = p.images.length + (p.clip ? 1 : 0);
      const cols = tiles <= 5 ? tiles : 4;
      ui.thumbs.style.setProperty("--tiles", String(cols));            /* columns in use */
      ui.thumbs.style.setProperty("--slots", String(Math.max(cols, 4))); /* tile size: never bigger than a quarter */
      const walkTile = p.clip ? `
        <li class="is-walk"><button class="lookview__thumb lookview__thumb--walk" type="button" aria-pressed="false" data-walk>
          <img src="${esc(p.clip.poster)}" width="700" height="875" alt="">
          <span class="lookview__thumb-progress" aria-hidden="true"><span data-walk-progress></span></span>
          <span class="visually-hidden">The runway walk</span>
        </button></li>` : "";
      ui.thumbs.innerHTML = p.images.length > 1 || p.clip ? p.images.map((img, i) => `
        <li><button class="lookview__thumb" type="button" aria-pressed="${i === 0}" data-i="${i}">
          <img${img.alpha ? "" : ' class="is-opaque"'} src="${esc(img.thumb)}" width="700" height="875" alt="">
          <span class="visually-hidden">Photo ${i + 1} of ${p.images.length}</span>
        </button></li>`).join("") + walkTile : "";

      const sizes = p.sizes || [];
      ui.sizesWrap.hidden = sizes.length === 0;
      ui.sizes.innerHTML = sizes.map((s) => `
        <label class="size"><input type="radio" name="size" value="${esc(s)}"${sizes.length === 1 ? " checked" : ""}><span>${esc(s)}</span></label>`).join("");
      ui.msg.textContent = "";
      ui.custom.hidden = !(p.collection === "be-bold" && sizes.length === 1);

      const rel = related(p);
      ui.moreTitle.textContent = rel.title;
      ui.more.innerHTML = rel.items.map((x) => `
        <li><button type="button" data-slug="${esc(x.slug)}">
          <span class="lookview__more-figure"><img${x.images[0].alpha ? "" : ' class="is-opaque"'} src="${esc(x.images[0].thumb)}" width="700" height="875" alt="" loading="lazy"></span>
          <span class="lookview__more-text"><span class="lookview__more-name">${esc(x.title)}</span>
          <span class="lookview__more-price">${money(x.price)}</span></span>
        </button></li>`).join("");

      ui.count.textContent = set.length > 1 ? `${index + 1} / ${set.length}` : "";
      ui.prev.hidden = ui.next.hidden = set.length < 2;
      lv.querySelector(".lookview__nav").hidden = set.length < 2;
    };

    /* FLIP: animate the stage image from where the look was on the page */
    const flyFrom = (fromEl, reverse = false) => {
      if (!fromEl || reduceMotion) return Promise.resolve();
      const a = fromEl.getBoundingClientRect();
      const b = ui.img.getBoundingClientRect();
      if (!a.width || !b.width || a.bottom < 0 || a.top > innerHeight) return Promise.resolve();
      const s = a.width / b.width;
      const from = `translate3d(${a.left - b.left}px, ${a.top - b.top}px, 0) scale(${s})`;
      const frames = reverse ? [{ transform: "none" }, { transform: from }] : [{ transform: from }, { transform: "none" }];
      figure.classList.remove("is-zooming");
      lv.classList.add("is-flying");
      ui.img.style.transformOrigin = "0 0";
      ui.img.style.transition = "none";
      return ui.img.animate(frames, { duration: reverse ? 650 : 900, easing: ease, fill: "both" }).finished
        .then((anim) => {
          if (!reverse) {
            ui.img.getAnimations().forEach((x) => x.cancel());
            ui.img.style.transformOrigin = "";
            ui.img.style.transition = "";
            lv.classList.remove("is-flying");
          }
          return anim;
        })
        .catch(() => {});
    };

    const setUrl = (slug, mode) => {
      const url = new URL(location.href);
      if (slug) url.searchParams.set("look", slug); else url.searchParams.delete("look");
      if (mode === "push") { history.pushState({ look: slug }, "", url); pushed = true; }
      else history.replaceState(history.state, "", url);
    };

    const open = async (slug, list, fromImg, { push = true } = {}) => {
      if (busy) return;
      busy = true;
      await load();
      const p = bySlug(slug);
      if (!p) { busy = false; return; }
      set = list && list.length ? list : catalogue.filter((x) => x.collection === p.collection && x.images.length).map((x) => x.slug);
      index = Math.max(0, set.indexOf(slug));
      source = fromImg || null;
      fill(p);
      if (push) setUrl(slug, "push");

      lv.classList.add("is-entering");
      lv.showModal();
      document.body.classList.add("is-locked");
      ui.stage.scrollTop = 0;
      if (source) source.style.visibility = "hidden";
      await new Promise((r) => requestAnimationFrame(() => r()));
      const flight = flyFrom(source);
      requestAnimationFrame(() => lv.classList.remove("is-entering"));
      await flight;
      ui.title.focus({ preventScroll: true });
      busy = false;
      startWalk(p);
    };

    const close = async ({ fromHistory = false } = {}) => {
      if (busy || !lv.open) return;
      busy = true;
      stopWalk();
      figure.classList.remove("is-zooming");
      lv.classList.add("is-leaving");
      const target = source && document.contains(source) ? source : null;
      if (target) target.style.visibility = "hidden";
      await flyFrom(target, true);
      lv.close();
      lv.classList.remove("is-leaving", "is-flying");
      ui.img.style.transformOrigin = "";
      ui.img.style.transition = "";
      ui.img.getAnimations().forEach((x) => x.cancel());
      if (target) target.style.visibility = "";
      document.body.classList.remove("is-locked");
      if (!fromHistory) {
        if (pushed) { pushed = false; history.back(); } else setUrl(null);
      } else {
        pushed = false;
      }
      const link = target?.closest("a");
      link?.focus({ preventScroll: true });
      busy = false;
    };

    /* Walk the line: swap the look in place */
    const go = async (step, directSlug) => {
      if (busy || !set.length) return;
      busy = true;
      const slug = directSlug || set[(index + step + set.length) % set.length];
      if (directSlug && !set.includes(directSlug)) {
        const p = bySlug(directSlug);
        set = catalogue.filter((x) => x.collection === p.collection && x.images.length).map((x) => x.slug);
      }
      index = set.indexOf(slug);
      const dir = step < 0 ? -1 : 1;
      stopWalk();
      figure.classList.remove("is-zooming");
      if (source) source.style.visibility = "";
      source = document.querySelector(`[data-look="${CSS.escape(slug)}"] img`);
      const out = reduceMotion ? null : ui.img.animate(
        [{ opacity: 1, transform: "none" }, { opacity: 0, transform: `translate3d(${-dir * 40}px, 0, 0)` }],
        { duration: 260, easing: "ease-in", fill: "forwards" });
      ui.content.classList.add("is-swapping");
      await (out ? out.finished : Promise.resolve());
      fill(bySlug(slug));
      setUrl(slug, "replace");
      ui.content.scrollTop = 0;
      lv.querySelector(".lookview__panel").scrollTop = 0;
      await new Promise((r) => (ui.img.complete ? r() : (ui.img.onload = ui.img.onerror = r)));
      ui.content.classList.remove("is-swapping");
      if (!reduceMotion) {
        out.cancel();
        await ui.img.animate(
          [{ opacity: 0, transform: `translate3d(${dir * 40}px, 0, 0)` }, { opacity: 1, transform: "none" }],
          { duration: 600, easing: ease }).finished.catch(() => {});
      }
      if (source) source.style.visibility = "hidden";
      busy = false;
      startWalk(bySlug(slug));
    };

    /* Open from any look on the page; modified clicks still open the product page */
    document.addEventListener("click", (e) => {
      const link = e.target.closest("[data-look]");
      if (!link || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
      e.preventDefault();
      const host = link.closest("dialog");
      if (host && host !== lv && host.open) host.close();   /* e.g. a search result */
      const scope = link.closest("[data-look-set]");
      const list = scope ? [...scope.querySelectorAll("[data-look]")].map((a) => a.dataset.look) : null;
      open(link.dataset.look, list, link.querySelector("img"));
    });

    ui.close.addEventListener("click", () => close());
    lv.addEventListener("cancel", (e) => { e.preventDefault(); close(); });
    ui.prev.addEventListener("click", () => go(-1));
    ui.next.addEventListener("click", () => go(1));
    lv.addEventListener("keydown", (e) => {
      if (e.target.matches("input")) return;
      if (e.key === "ArrowLeft") { e.preventDefault(); go(-1); }
      if (e.key === "ArrowRight") { e.preventDefault(); go(1); }
    });

    /* Hover zoom: magnify around the cursor (mouse and trackpad only) */
    const figure = lv.querySelector(".lookview__figure");
    const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
    const aim = (e) => {
      const r = figure.getBoundingClientRect();
      const x = Math.min(100, Math.max(0, ((e.clientX - r.left) / r.width) * 100));
      const y = Math.min(100, Math.max(0, ((e.clientY - r.top) / r.height) * 100));
      figure.style.setProperty("--zx", `${x}%`);
      figure.style.setProperty("--zy", `${y}%`);
    };
    if (finePointer) {
      figure.addEventListener("pointerenter", (e) => {
        if (busy || lv.classList.contains("is-flying") || ui.stage.classList.contains("is-walking")) return;
        aim(e);
        figure.classList.add("is-zooming");
      });
      figure.addEventListener("pointermove", (e) => {
        if (busy) return;
        aim(e);
        if (!figure.classList.contains("is-zooming") && !lv.classList.contains("is-flying") && !ui.stage.classList.contains("is-walking")) figure.classList.add("is-zooming");
      });
      figure.addEventListener("pointerleave", () => figure.classList.remove("is-zooming"));
    }

    /* Swipe on the stage */
    let startX = null;
    ui.stage.addEventListener("pointerdown", (e) => { startX = e.clientX; });
    ui.stage.addEventListener("pointerup", (e) => {
      if (startX === null) return;
      const dx = e.clientX - startX;
      startX = null;
      if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1);
    });

    ui.thumbs.addEventListener("click", (e) => {
      if (e.target.closest("[data-walk]")) { startWalk(bySlug(set[index])); return; }
      const btn = e.target.closest("[data-i]");
      if (!btn) return;
      stopWalk();
      const p = bySlug(set[index]);
      ui.thumbs.querySelectorAll("[data-i]").forEach((b) => b.setAttribute("aria-pressed", String(b === btn)));
      const img = p.images[Number(btn.dataset.i)];
      if (reduceMotion) return showImage(img);
      ui.img.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 180, fill: "forwards" }).finished.then((a) => {
        showImage(img);
        a.cancel();
        ui.img.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 420, easing: ease });
      });
    });

    ui.more.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-slug]");
      if (btn) go(1, btn.dataset.slug);
    });

    /* Add to bag: into the side cart, which opens over the look */
    ui.form.addEventListener("submit", (e) => {
      e.preventDefault();
      const p = bySlug(set[index]);
      const chosen = ui.form.querySelector("input[name=size]:checked");
      if (p.sizes && p.sizes.length && !chosen) {
        ui.msg.textContent = "Please choose a size.";
        ui.sizes.querySelector("input")?.focus();
        return;
      }
      ui.msg.textContent = "";
      window.yltfCart?.add({ slug: p.slug, title: p.title, price: p.price, size: chosen ? chosen.value : "",
        image: p.images[0].thumb, url: p.url }, ui.form.querySelector("[data-lv-add]"));
    });

    /* Back / forward and shared links */
    window.addEventListener("popstate", () => {
      const slug = new URL(location.href).searchParams.get("look");
      if (!slug && lv.open) close({ fromHistory: true });
      else if (slug && !lv.open) open(slug, null, document.querySelector(`[data-look="${CSS.escape(slug)}"] img`), { push: false });
    });
    const initial = new URL(location.href).searchParams.get("look");
    if (initial) open(initial, null, null, { push: false });
  }

  /* Runway film: silent loops respect reduced motion; the full show opens
     with sound only when asked for, optionally at a given look ------------ */
  document.querySelectorAll("[data-loop]").forEach((v) => {
    if (reduceMotion) { v.removeAttribute("autoplay"); v.pause(); return; }
    /* play only while visible, to save battery and data */
    if ("IntersectionObserver" in window) {
      new IntersectionObserver(([e]) => { if (e.isIntersecting) v.play().catch(() => {}); else v.pause(); }).observe(v);
    }
  });

  /* Look cards play their walk on hover (or when centred on a phone) */
  const cards = [...document.querySelectorAll("[data-hover-clip]")];
  const playCard = (btn, on) => {
    const card = btn.closest(".look-card");
    const v = btn.querySelector("video");
    if (!v || reduceMotion) return;
    if (on) {
      if (!v.src) v.src = v.dataset.src;
      v.play().then(() => card.classList.add("is-playing")).catch(() => {});
    } else {
      card.classList.remove("is-playing");
      v.pause();
    }
  };
  if (window.matchMedia("(hover: hover)").matches) {
    cards.forEach((btn) => {
      btn.addEventListener("pointerenter", () => playCard(btn, true));
      btn.addEventListener("pointerleave", () => playCard(btn, false));
      btn.addEventListener("focus", () => playCard(btn, true));
      btn.addEventListener("blur", () => playCard(btn, false));
    });
  } else if ("IntersectionObserver" in window) {
    const io = new IntersectionObserver((entries) => entries.forEach((e) => playCard(e.target, e.isIntersecting)),
      { rootMargin: "-35% 0px -35% 0px" });
    cards.forEach((btn) => io.observe(btn));
  }

  /* The reel: vertical scroll drives the line of looks sideways on wide
     screens; the look nearest the centre steps forward and walks */
  const reel = document.querySelector("[data-reel]");
  if (reel) {
    const stage = reel.querySelector(".reel__sticky");
    const track = reel.querySelector("[data-reel-track]");
    const items = [...reel.querySelectorAll("[data-reel-item]")];
    const nowEl = reel.querySelector("[data-reel-now]");
    const bar = reel.querySelector("[data-reel-bar]");
    const wide = window.matchMedia("(min-width: 48rem)");
    let pinned = false;
    let step = 0;
    let maxX = 0;
    let x = 0;
    let active = -1;
    let inView = false;
    let raf = 0;

    const dialogOpen = () => !!document.querySelector("dialog[open]");
    const setPlaying = () => {
      items.forEach((it, k) => {
        const v = it.querySelector("video");
        if (k === active && inView && !reduceMotion && !dialogOpen()) {
          if (!v.src) v.src = v.dataset.src;
          v.play().then(() => it.classList.add("is-playing")).catch(() => {});
        } else {
          if (!v.paused) v.pause();
          it.classList.remove("is-playing");
        }
      });
    };
    const setActive = (k) => {
      k = Math.max(0, Math.min(items.length - 1, k));
      if (k === active) return;
      if (active >= 0) items[active].classList.remove("is-active");
      active = k;
      items[k].classList.add("is-active");
      nowEl.textContent = String(k + 1).padStart(2, "0");
      setPlaying();
    };
    const setBar = (p) => { if (bar) bar.style.transform = `scaleX(${0.05 + p * 0.95})`; };

    const measure = () => {
      pinned = wide.matches && !reduceMotion;
      reel.classList.toggle("is-pinned", pinned);
      const a = items[0].getBoundingClientRect();
      const b = items[1] ? items[1].getBoundingClientRect() : a;
      step = Math.max(1, Math.abs(b.left - a.left));
      if (pinned) {
        maxX = step * (items.length - 1);
        reel.style.height = `${stage.offsetHeight + maxX}px`;
      } else {
        track.style.transform = "";
        reel.style.height = "";
      }
    };
    const target = () => Math.max(0, Math.min(maxX, -reel.getBoundingClientRect().top));
    const frame = () => {
      raf = 0;
      if (!pinned) return;
      const to = target();
      x += (to - x) * 0.14;   /* a touch of glide behind the scroll */
      if (Math.abs(to - x) < 0.5) x = to;
      track.style.transform = `translate3d(${-x}px,0,0)`;
      setActive(Math.round(x / step));
      setBar(maxX ? x / maxX : 0);
      if (x !== to && inView) raf = requestAnimationFrame(frame);
    };
    const kick = () => { if (pinned && !raf) raf = requestAnimationFrame(frame); };

    measure();
    x = target();
    setActive(pinned ? Math.round(x / step) : 0);
    frame();
    window.addEventListener("scroll", kick, { passive: true });
    window.addEventListener("resize", () => { measure(); kick(); });
    wide.addEventListener?.("change", () => { measure(); kick(); });

    /* swipe row: the centred look is the active one */
    track.addEventListener("scroll", () => {
      if (pinned) return;
      setActive(Math.round(track.scrollLeft / step));
      setBar(track.scrollWidth > track.clientWidth ? track.scrollLeft / (track.scrollWidth - track.clientWidth) : 0);
    }, { passive: true });

    /* keyboard: tabbing to a look scrolls the page to the spot where it is centred */
    track.addEventListener("focusin", (e) => {
      const k = items.findIndex((it) => it.contains(e.target));
      if (k < 0 || !pinned) return;
      stage.scrollLeft = 0;
      const top = reel.getBoundingClientRect().top + window.scrollY + k * step;
      window.scrollTo({ top, behavior: reduceMotion ? "auto" : "smooth" });
    });

    if ("IntersectionObserver" in window) {
      new IntersectionObserver(([e]) => { inView = e.isIntersecting; setPlaying(); kick(); }, { threshold: 0 }).observe(reel);
    }
    /* hold the walk while the show pop-up (or any dialog) is open */
    new MutationObserver(setPlaying).observe(document.body, { subtree: true, attributes: true, attributeFilter: ["open"] });
  }

  /* The show pop-up: the film, and the piece on the runway right now beside it */
  const film = document.getElementById("film");
  if (film && typeof film.showModal === "function") {
    const screen = film.querySelector("[data-film]");
    const side = film.querySelector(".film__side");
    const pieceBox = film.querySelector("[data-film-piece]");
    const lookLabel = film.querySelector("[data-film-look]");
    const lookList = film.querySelector("[data-film-looks]");
    const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    const money = (n) => "$" + Number(n).toLocaleString("en-US", { maximumFractionDigits: 0 });
    let show = null;
    let catalogue = null;
    let current = -1;
    let opener = null;

    const data = () => (show
      ? Promise.resolve()
      : Promise.all([
        fetch("assets/data/show.json").then((r) => r.json()),
        fetch("assets/data/products.json").then((r) => r.json()),
      ]).then(([s, c]) => { show = s.looks; catalogue = c; }));

    const lookAt = (t) => {
      let i = 0;
      show.forEach((l, k) => { if (t >= l.time - 0.5) i = k; });
      return i;
    };

    const renderPiece = (i) => {
      if (i === current) return;
      current = i;
      const look = show[i];
      const p = look.product && catalogue.find((x) => x.slug === look.product);
      lookLabel.textContent = `Look ${String(look.n).padStart(2, "0")}`;
      lookList.querySelectorAll("button").forEach((b, k) => b.setAttribute("aria-current", String(k === i)));
      lookList.closest(".film__side")?.querySelectorAll(".film-look__now").forEach((n, k) => { n.hidden = k !== i; });
      side.scrollTo({ top: 0, behavior: reduceMotion ? "auto" : "smooth" });   /* the new piece, at the top */
      if (p) {
        const sizes = p.sizes || [];
        pieceBox.innerHTML = `
          <span class="film__figure"><img src="${esc(p.images[0].thumb)}" width="700" height="875" alt=""></span>
          <div>
            <h3 class="film__name">${esc(p.title)}</h3>
            <p class="film__price">${money(p.price)}</p>
          </div>
          <form class="film__form" data-film-form>
            ${sizes.length ? `<fieldset class="sizes"><legend class="sizes__legend">Size</legend><div class="sizes__list">
              ${sizes.map((s) => `<label class="size"><input type="radio" name="size" value="${esc(s)}"${sizes.length === 1 ? " checked" : ""}><span>${esc(s)}</span></label>`).join("")}
            </div></fieldset>` : ""}
            <button class="btn btn--block" type="submit">Add to bag</button>
            <p class="lookview__msg" aria-live="polite" data-film-msg></p>
          </form>
          <div class="film__links"><a class="btn btn--ghost" href="${esc(p.url)}">View full details</a></div>`;
        pieceBox.querySelector("[data-film-form]").addEventListener("submit", (e) => {
          e.preventDefault();
          const chosen = e.target.querySelector("input[name=size]:checked");
          const msg = pieceBox.querySelector("[data-film-msg]");
          if (sizes.length && !chosen) { msg.textContent = "Please choose a size."; return; }
          msg.textContent = "";
          window.yltfCart?.add({ slug: p.slug, title: p.title, price: p.price, size: chosen ? chosen.value : "",
            image: p.images[0].thumb, url: p.url }, e.target.querySelector("button"));
        });
      } else {
        pieceBox.innerHTML = `
          <span class="film__figure film__figure--still"><img src="${esc(look.still)}" width="700" height="875" alt="" style="object-fit:cover"></span>
          <p>This look is part of the Be Bold Collection.</p>
          <div class="film__links"><a class="btn" href="/YouLiveToFly/product-category/be-bold-collection/">Shop the collection</a></div>`;
      }
      pieceBox.classList.remove("is-changing"); void pieceBox.offsetWidth; pieceBox.classList.add("is-changing");
    };

    /* The film is hosted on Vimeo. Its player script and iframe load on the
       first open, and the Vimeo player API seeks to the look and reports time. */
    let player = null;
    let vimeo = null;
    const getPlayer = () => {
      vimeo = vimeo || new Promise((resolve, reject) => {
        if (window.Vimeo) { resolve(); return; }
        const s = document.createElement("script");
        s.src = "https://player.vimeo.com/api/player.js";
        s.onload = resolve;
        s.onerror = reject;
        document.head.appendChild(s);
      });
      return vimeo.then(() => {
        if (!player) {
          const frame = document.createElement("iframe");
          frame.src = `https://player.vimeo.com/video/${screen.dataset.vimeo}?autopause=0&app_id=58479&dnt=1`;
          frame.allow = "autoplay; fullscreen; picture-in-picture; clipboard-write; encrypted-media; web-share";
          frame.referrerPolicy = "strict-origin-when-cross-origin";
          frame.title = screen.dataset.vimeoTitle;
          screen.appendChild(frame);
          player = new window.Vimeo.Player(frame);
          player.on("timeupdate", (d) => { if (show) renderPiece(lookAt(d.seconds)); });
        }
        return player;
      });
    };
    const seek = (t) => {
      getPlayer().then((p) => p.setCurrentTime(t).catch(() => {}).then(() => p.play())).catch(() => {});
    };

    document.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-film-open]");
      if (!btn) return;
      opener = btn;
      const t = Number(btn.dataset.time || 0);
      data().then(() => {
        if (!lookList.children.length) {
          /* each look listed by its piece: the product on the floor, number, name, price */
          lookList.innerHTML = show.map((l, k) => {
            const p = l.product && catalogue.find((x) => x.slug === l.product);
            const img = p ? `<img src="${esc(p.images[0].thumb)}" width="700" height="875" alt="" loading="lazy">`
              : `<img class="is-still" src="${esc(l.still)}" width="700" height="875" alt="" loading="lazy">`;
            return `<li><button class="film-look" type="button" data-film-seek="${k}">
              <span class="film-look__img">${img}</span>
              <span class="film-look__text">
                <span class="film-look__num">Look ${String(l.n).padStart(2, "0")}<span class="film-look__now">, on the runway now</span></span>
                <span class="film-look__name">${p ? esc(p.title) : "Be Bold Collection"}</span>
                ${p ? `<span class="film-look__price">${money(p.price)}</span>` : ""}
              </span>
            </button></li>`;
          }).join("");
        }
        current = -1;
        renderPiece(lookAt(t));
      });
      if (!film.open) { film.showModal(); document.body.classList.add("is-locked"); }
      seek(t);
    });
    lookList.addEventListener("click", (e) => {
      const b = e.target.closest("[data-film-seek]");
      if (!b) return;
      const look = show[Number(b.dataset.filmSeek)];
      renderPiece(Number(b.dataset.filmSeek));
      seek(look.time);
    });
    film.querySelector("[data-film-close]").addEventListener("click", () => film.close());
    film.addEventListener("close", () => {
      player?.pause().catch(() => {});
      if (!document.querySelector("dialog[open]")) document.body.classList.remove("is-locked");
      opener?.focus({ preventScroll: true });
    });
  }

  root.classList.add("js-ready");
})();
