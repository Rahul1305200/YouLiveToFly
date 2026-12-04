/* You Live to Fly — My Account.
   Prototype: the signed-in customer, orders, address and measurement
   profiles live in this browser (localStorage) so every screen can be
   reviewed. In the theme WooCommerce renders these pages and the
   made-to-measure plugin stores the profiles; this file then only keeps the
   field validation, password toggles, unit switch and profile editor. */
(() => {
  const root = document.querySelector("[data-account]");
  if (!root) return;
  const section = root.dataset.section;
  const store = {
    get(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch (e) { return fallback; } },
    set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* storage unavailable */ } },
    drop(key) { try { localStorage.removeItem(key); } catch (e) { /* storage unavailable */ } },
  };
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const money = (n) => "$" + Number(n).toLocaleString("en-US", { maximumFractionDigits: 0 });
  const $ = (sel, el = document) => el.querySelector(sel);

  /* field errors, shown under the field ------------------------------------ */
  const setError = (input, message) => {
    const box = document.getElementById(`${input.id}-error`);
    if (box) { box.hidden = !message; box.textContent = message || ""; }
    if (message) input.setAttribute("aria-invalid", "true"); else input.removeAttribute("aria-invalid");
    return !message;
  };
  const required = (input, message) => setError(input, input.value.trim() ? "" : message);
  const isEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
  const focusFirstError = (form) => {
    const bad = form.querySelector("[aria-invalid=true]");
    bad?.scrollIntoView({ behavior: "smooth", block: "center" });
    bad?.focus({ preventScroll: true });
  };

  /* show / hide password ---------------------------------------------------- */
  document.querySelectorAll("[data-show-password]").forEach((btn) => btn.addEventListener("click", () => {
    const input = btn.previousElementSibling;
    const show = input.type === "password";
    input.type = show ? "text" : "password";
    btn.textContent = show ? "Hide" : "Show";
    btn.setAttribute("aria-pressed", String(show));
  }));

  /* Lost password ----------------------------------------------------------- */
  if (section === "lost-password") {
    $("[data-lost]").hidden = false;
    const form = $("[data-lost-form]");
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      if (!required($("#lp-user"), "Please enter your username or email address.")) return focusFirstError(form);
      $("[data-lost-msg]").textContent = "A password reset email has been sent to the email address on file for your account, but may take several minutes to show up in your inbox.";
      form.reset();
    });
    return;
  }

  const user = store.get("yltf-user", null);
  const day = 864e5;
  const fmt = (d) => new Date(d).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
  const cap = (w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();

  /* Prototype only: a signed-in customer with some history, built from the
     real catalogue, so the account reads like a lived-in one. WooCommerce
     supplies all of this in the theme. */
  const seed = (u) => fetch("assets/data/products.json").then((r) => r.json()).then((cat) => {
    if (store.get("yltf-seeded", false)) {
      const a = store.get("yltf-address", null);
      if (a) store.set("yltf-address", { ...a, first_name: u.first, last_name: u.last || a.last_name });
      return;
    }
    const pick = (slug, size) => {
      const p = cat.find((x) => x.slug === slug);
      return p && { slug: p.slug, title: p.title, price: p.price, size, image: p.images[0].thumb, url: p.url, qty: 1 };
    };
    const now = Date.now();
    const address = { first_name: u.first, last_name: u.last || "Rivera", address_1: "742 N La Brea Ave", address_2: "Apt 4",
      city: "Los Angeles", state: "CA", postcode: "90038", phone: "(310) 555-0142" };
    const order = (number, ago, status, items, extra = {}) => {
      items = items.filter(Boolean);
      return { number, placed: now - ago * day, date: fmt(now - ago * day), status, items,
        total: items.reduce((n, i) => n + i.price * i.qty, 0), payment: "Visa ending in 4242", ship: address, ...extra };
    };
    const orders = [
      order("10563", 5, "Shipped", [pick("midnight-elegance-metallic-silver-tulle-sleeveless-gown", "M")],
        { shipped: now - 3 * day, carrier: "USPS", tracking: "9400 1118 9922 3845 6012 77" }),
      order("10421", 38, "Delivered", [pick("confidence-boost-striped-metallic-3-piece-matching-set", "S"), pick("purple-bomber-jacket", "M")],
        { shipped: now - 36 * day, delivered: now - 33 * day, carrier: "USPS", tracking: "9400 1118 9922 3712 4480 15" }),
      order("10187", 121, "Delivered", [pick("white-logo-patch-hoodie-2", "L"), pick("in-the-cloud-joggers-cream", "M")],
        { shipped: now - 119 * day, delivered: now - 115 * day, carrier: "USPS", tracking: "9400 1118 9922 3590 1173 42" }),
    ];
    store.set("yltf-orders", [...store.get("yltf-orders", []), ...orders]);
    if (!store.get("yltf-address", null)) store.set("yltf-address", address);
    if (!store.get("yltf-measurements", []).length) {
      store.set("yltf-measurements", [{ id: "m1", name: "My measurements", fit: "women", unit: "cm", height: "168", weight: "",
        neck: "34", shoulder: "39", chest: "88", underbust: "75", waist: "70", stomach: "78", hip: "96", backwidth: "35",
        armhole: "42", sleeve: "59", bicep: "28", wrist: "15.5", napewaist: "40", length: "140", tWaist: "72", lowhip: "98",
        rise: "27", thigh: "56", knee: "37", calf: "35", ankle: "22", inseam: "78", outseam: "104", notes: "" }]);
    }
    if (!store.get("yltf-wishlist", []).length) {
      store.set("yltf-wishlist", ["forever-charming-side-cutout-organza-gown", "definite-allure-gold-pom-pom-mini-dress",
        "alluring-black-white-3-piece-set", "rose-bomber-jacket"]);
    }
    store.set("yltf-seeded", true);
  }).catch(() => {});

  /* Logged out: log in (any username and password open the prototype account) */
  if (!user) {
    $("[data-guest]").hidden = false;
    const login = $("[data-login-form]");
    login.addEventListener("submit", (e) => {
      e.preventDefault();
      const ok = [required($("#l-user"), "Please enter your username or email address."),
        required($("#l-pass"), "Please enter your password.")].every(Boolean);
      if (!ok) return focusFirstError(login);
      const id = $("#l-user").value.trim();
      const words = (isEmail(id) ? id.split("@")[0] : id).split(/[._\-\s]+/).filter((w) => /[a-z]/i.test(w));
      const u = { email: isEmail(id) ? id : `${(words.join(".") || "customer").toLowerCase()}@example.test`,
        first: cap(words[0] || "Customer"), last: words[1] ? cap(words[1]) : "" };
      u.display = u.first;
      const btn = $("[data-login-btn]");
      btn.disabled = true;
      btn.textContent = "Logging in…";
      store.set("yltf-user", u);
      seed(u).then(() => location.reload());
    });
    return;
  }

  /* Logged in ---------------------------------------------------------------- */
  $("[data-member]").hidden = false;
  root.querySelectorAll("[data-nav]").forEach((a) => { if (a.dataset.nav === section) a.setAttribute("aria-current", "page"); });
  $("[data-logout]").addEventListener("click", () => { store.drop("yltf-user"); location.href = "/YouLiveToFly/my-account-2/"; });
  const name = () => { const u = store.get("yltf-user", {}); return u.first || u.display || (u.email || "").split("@")[0]; };
  document.querySelectorAll("[data-user-name]").forEach((el) => { el.textContent = name(); });

  const orders = store.get("yltf-orders", []);
  const count = (o) => o.items.reduce((n, i) => n + i.qty, 0);
  const addressLines = (a) => [`${esc(a.first_name)} ${esc(a.last_name)}`, esc(a.address_1), esc(a.address_2),
    `${esc(a.city)}, ${esc(a.state)} ${esc(a.postcode)}`, "United States", esc(a.phone)].filter((l) => l.trim()).join("<br>");

  /* Ordered, shipped, delivered: where the parcel is now */
  const track = (o) => {
    const steps = [["Ordered", o.placed ? fmt(o.placed) : o.date], ["Shipped", o.shipped && fmt(o.shipped)], ["Delivered", o.delivered && fmt(o.delivered)]];
    const at = o.status === "Delivered" ? 2 : o.status === "Shipped" ? 1 : 0;
    return `<ol class="order-track" role="list" aria-label="Order progress">${steps.map(([label, when], k) => `
      <li class="order-track__step${k <= at ? " is-done" : ""}${k === at ? " is-now" : ""}"${k === at ? ' aria-current="step"' : ""}>
        <span class="order-track__label">${label}</span>
        <span class="order-track__date">${k <= at && when ? esc(when) : k === at + 1 ? (k === 1 ? "Preparing your order" : "On its way") : "&nbsp;"}</span>
      </li>`).join("")}</ol>`;
  };
  const pieces = (o) => `<ul class="order-pieces" role="list">${o.items.map((i) => `
    <li><a class="order-piece" href="${esc(i.url || "/YouLiveToFly/shop/")}">
      <span class="order-piece__figure"><img src="${esc(i.image)}" width="700" height="875" alt="" loading="lazy"></span>
      <span class="order-piece__text">
        <span class="order-piece__name">${esc(i.title)}</span>
        <span class="order-piece__meta">${i.size ? `Size ${esc(i.size)}, ` : ""}qty ${i.qty}</span>
        <span class="order-piece__price">${money(i.price * i.qty)}</span>
      </span>
    </a></li>`).join("")}</ul>`;
  const facts = (o) => `<dl class="order-facts">
      ${o.ship ? `<div><dt>Ship to</dt><dd>${addressLines(o.ship)}</dd></div>` : ""}
      <div><dt>Payment</dt><dd>${esc(o.payment || "Credit or debit card")}</dd></div>
      ${o.tracking ? `<div><dt>Tracking</dt><dd>${esc(o.carrier || "")} ${esc(o.tracking)}</dd></div>` : ""}
      <div><dt>Total</dt><dd class="order-facts__total">${money(o.total)}</dd></div>
    </dl>`;
  const buyAgain = (o) => `<button class="btn" type="button" data-buy-again="${esc(o.number)}">Buy again</button>`;
  const head = (o) => `
        <span><span class="order__label">Order</span>#${esc(o.number)}</span>
        <span><span class="order__label">Date</span>${esc(o.placed ? fmt(o.placed) : o.date)}</span>
        <span><span class="order__label">Status</span><span class="order__status order__status--${esc((o.status || "Processing").toLowerCase())}">${esc(o.status || "Processing")}</span></span>
        <span><span class="order__label">Total</span>${money(o.total)} for ${count(o)} ${count(o) === 1 ? "item" : "items"}</span>`;
  const orderRow = (o, open = false) => `
    <details class="order" id="order-${esc(o.number)}"${open ? " open" : ""}>
      <summary>${head(o)}
        <span class="order__toggle">Details</span>
      </summary>
      <div class="order__body">
        ${track(o)}
        <div class="order__grid">${pieces(o)}${facts(o)}</div>
        <div class="account-form__actions">${buyAgain(o)}</div>
      </div>
    </details>`;
  const noOrders = `<p class="account-muted">No order has been made yet.</p>
    <p><a class="btn" href="/YouLiveToFly/shop/">Browse products</a></p>`;
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-buy-again]");
    if (!b) return;
    const o = orders.find((x) => x.number === b.dataset.buyAgain);
    o?.items.forEach((i) => { for (let n = 0; n < i.qty; n += 1) window.yltfCart?.add({ slug: i.slug, title: i.title, price: i.price, size: i.size, image: i.image, url: i.url }, b); });
  });

  /* Dashboard */
  if (section === "dashboard") {
    const o = orders[0];
    $("[data-recent-order]").innerHTML = o ? `
      <article class="order-card">
        <div class="order-card__head">
          <p class="order-card__status">${esc(o.status || "Processing")}</p>
          <p class="order-card__meta">Order #${esc(o.number)}, placed ${esc(o.placed ? fmt(o.placed) : o.date)}</p>
        </div>
        ${track(o)}
        <div class="order__grid">${pieces(o)}${facts(o)}</div>
        <div class="account-form__actions">
          <a class="btn btn--ghost" href="/YouLiveToFly/my-account-2/orders/#order-${esc(o.number)}">View order</a>
          ${buyAgain(o)}
        </div>
      </article>` : noOrders;

    const a = store.get("yltf-address", null);
    $("[data-dash-address]").innerHTML = a ? addressLines(a) : "You have not set up a shipping address yet.";

    const profiles = store.get("yltf-measurements", []);
    const m = profiles[0];
    const u = m && (m.unit === "in" ? "in" : "cm");
    $("[data-dash-measure]").innerHTML = m
      ? `<p class="dash-card__lead">${esc(m.name)}</p>
         <dl class="m-profile__facts">${[["Chest", m.chest], ["Waist", m.waist], ["Hip", m.hip], ["Height", m.height]]
           .filter(([, v]) => v).map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)} ${u}</dd></div>`).join("")}</dl>
         ${profiles.length > 1 ? `<p class="account-muted">and ${profiles.length - 1} more ${profiles.length === 2 ? "profile" : "profiles"}</p>` : ""}`
      : "No measurement profiles yet. Add one to order made-to-measure pieces.";

    const me = store.get("yltf-user", {});
    $("[data-dash-details]").innerHTML = `<p class="dash-card__lead">${esc([me.first, me.last].filter(Boolean).join(" ") || name())}</p>${esc(me.email || "")}`;

    const wish = store.get("yltf-wishlist", []);
    $("[data-wish-count]").textContent = wish.length ? `(${wish.length})` : "";
    const box = $("[data-dash-wish]");
    if (!wish.length) {
      box.outerHTML = `<p class="account-muted">Save pieces you love with the heart on any product page.</p>`;
    } else {
      fetch("assets/data/products.json").then((r) => r.json()).then((cat) => {
        box.innerHTML = wish.map((slug) => cat.find((p) => p.slug === slug)).filter(Boolean).slice(0, 4).map((p) => `
          <li class="look">
            <a class="look__link" href="${esc(p.url)}" data-look="${esc(p.slug)}">
              <span class="look__figure"><img src="${esc(p.images[0].thumb)}" width="700" height="875" alt="" loading="lazy"></span>
              <span class="look__info"><span class="look__name">${esc(p.title)}</span><span class="look__price">${money(p.price)}</span></span>
            </a>
          </li>`).join("");
      }).catch(() => {});
    }
  }

  /* Orders */
  if (section === "orders") {
    $("[data-orders]").innerHTML = orders.length ? `<div class="order-list">${orders.map((o, k) => orderRow(o, location.hash ? location.hash === `#order-${o.number}` : k === 0)).join("")}</div>` : noOrders;
    if (location.hash) document.querySelector(location.hash)?.scrollIntoView({ block: "start" });
  }

  /* Addresses */
  if (section === "edit-address") {
    const view = $("[data-address-view]");
    const form = $("[data-address-form]");
    const msg = $("[data-address-msg]");
    const map = { "a-first": "first_name", "a-last": "last_name", "a-address-1": "address_1", "a-address-2": "address_2",
      "a-city": "city", "a-state": "state", "a-postcode": "postcode", "a-phone": "phone" };
    const show = () => {
      const a = store.get("yltf-address", null);
      $("[data-address-text]").innerHTML = a
        ? [`${esc(a.first_name)} ${esc(a.last_name)}`, esc(a.address_1), esc(a.address_2), `${esc(a.city)}, ${esc(a.state)} ${esc(a.postcode)}`, "United States", esc(a.phone)].filter((l) => l.trim()).join("<br>")
        : "You have not set up this type of address yet.";
      $("[data-address-edit]").textContent = a ? "Edit" : "Add";
    };
    show();
    $("[data-address-edit]").addEventListener("click", () => {
      const a = store.get("yltf-address", {});
      Object.entries(map).forEach(([id, key]) => { document.getElementById(id).value = a[key] || ""; });
      view.hidden = true; form.hidden = false; msg.textContent = "";
      $("#a-first").focus();
    });
    $("[data-address-cancel]").addEventListener("click", () => { form.hidden = true; view.hidden = false; });
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const ok = [
        required($("#a-first"), "Please enter your first name."),
        required($("#a-last"), "Please enter your last name."),
        required($("#a-address-1"), "Please enter your street address."),
        required($("#a-city"), "Please enter your town or city."),
        required($("#a-state"), "Please enter your state."),
        setError($("#a-postcode"), /^\d{5}(-\d{4})?$/.test($("#a-postcode").value.trim()) ? "" : "Please enter a 5-digit ZIP code."),
        setError($("#a-phone"), $("#a-phone").value.replace(/\D/g, "").length >= 10 ? "" : "Please enter a phone number with area code."),
      ].every(Boolean);
      if (!ok) return focusFirstError(form);
      const a = {};
      Object.entries(map).forEach(([id, key]) => { a[key] = document.getElementById(id).value.trim(); });
      store.set("yltf-address", a);
      form.hidden = true; view.hidden = false;
      show();
      msg.textContent = "Address changed successfully.";
    });
  }

  /* Account details */
  if (section === "edit-account") {
    const form = $("[data-details-form]");
    const u = store.get("yltf-user", {});
    $("#d-first").value = u.first || "";
    $("#d-last").value = u.last || "";
    $("#d-display").value = u.display || "";
    $("#d-email").value = u.email || "";
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const cur = $("#d-pass-current"), p1 = $("#d-pass-new"), p2 = $("#d-pass-confirm");
      const changing = p1.value || p2.value || cur.value;
      const ok = [
        required($("#d-first"), "Please enter your first name."),
        required($("#d-last"), "Please enter your last name."),
        required($("#d-display"), "Please enter a display name."),
        setError($("#d-email"), isEmail($("#d-email").value.trim()) ? "" : "Please enter a valid email address."),
        setError(cur, changing && !cur.value ? "Please enter your current password." : ""),
        setError(p1, changing && p1.value.length < 8 ? "Please use at least 8 characters." : ""),
        setError(p2, changing && p1.value !== p2.value ? "New passwords do not match." : ""),
      ].every(Boolean);
      if (!ok) return focusFirstError(form);
      store.set("yltf-user", { ...u, first: $("#d-first").value.trim(), last: $("#d-last").value.trim(),
        display: $("#d-display").value.trim(), email: $("#d-email").value.trim() });
      [cur, p1, p2].forEach((i) => { i.value = ""; });
      $("[data-details-msg]").textContent = "Account details changed successfully.";
      document.querySelectorAll("[data-user-name]").forEach((el) => { el.textContent = name(); });
    });
  }

  /* My Measurements: profiles for made-to-measure orders */
  if (section === "my-measurements") {
    const list = $("[data-m-list]");
    const empty = $("[data-m-empty]");
    const dialog = document.getElementById("m-editor");
    const form = $("[data-m-form]");
    const numberFields = [...form.querySelectorAll("input[type=number]")];
    let editing = null;
    let unit = "cm";

    const render = () => {
      const profiles = store.get("yltf-measurements", []);
      empty.hidden = profiles.length > 0;
      list.innerHTML = profiles.map((p) => {
        const u = p.unit === "in" ? "in" : "cm";
        const fact = (label, v) => (v ? `<div><dt>${label}</dt><dd>${esc(v)} ${u}</dd></div>` : "");
        return `<li class="m-profile" data-id="${esc(p.id)}">
          <div>
            <h3 class="m-profile__name">${esc(p.name)}</h3>
            <dl class="m-profile__facts">
              <div><dt>Cut</dt><dd>${esc({ women: "Women", men: "Men", unisex: "Unisex" }[p.fit] || "")}</dd></div>
              ${fact("Height", p.height)}${fact("Chest", p.chest)}${fact("Waist", p.waist)}${fact("Hip", p.hip)}
            </dl>
          </div>
          <div class="m-profile__actions">
            <button class="btn btn--ghost" type="button" data-m-edit>Edit</button>
            <button class="btn btn--ghost" type="button" data-m-delete>Delete</button>
          </div>
        </li>`;
      }).join("");
    };

    const setUnit = (next, convert) => {
      if (convert && next !== unit) {
        const f = next === "in" ? 1 / 2.54 : 2.54;
        numberFields.forEach((i) => {
          if (i.name === "weight" || !i.value) return;
          i.value = Math.round(Number(i.value) * f * 2) / 2;
        });
        const w = form.querySelector("[name=weight]");
        if (w.value) w.value = Math.round(Number(w.value) * (next === "in" ? 2.2046 : 1 / 2.2046));
      }
      unit = next;
      form.querySelectorAll("[data-unit-label]").forEach((s) => { s.textContent = unit; });
      form.querySelector("[data-weight-label]").textContent = unit === "in" ? "lb" : "kg";
    };
    form.querySelectorAll("[data-unit]").forEach((r) => r.addEventListener("change", () => setUnit(r.value, true)));

    const openEditor = (profile) => {
      editing = profile ? profile.id : null;
      form.reset();
      numberFields.forEach((i) => setError(i, ""));
      setError($("#m-name"), "");
      $("[data-m-msg]").textContent = "";
      if (profile) {
        Object.entries(profile).forEach(([k, v]) => {
          const el = form.elements[k];
          if (!el) return;
          if (el instanceof RadioNodeList) { [...el].forEach((r) => { r.checked = r.value === v; }); } else { el.value = v; }
        });
      }
      setUnit(profile?.unit || "cm", false);
      dialog.showModal();
      document.body.classList.add("is-locked");
    };
    $("[data-m-new]").addEventListener("click", () => openEditor(null));
    $("[data-m-close]").addEventListener("click", () => dialog.close());
    dialog.addEventListener("click", (e) => { if (e.target === dialog) dialog.close(); });
    dialog.addEventListener("close", () => document.body.classList.remove("is-locked"));

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const f = unit === "in" ? 1 / 2.54 : 1;
      let ok = required($("#m-name"), "Please give this profile a name.");
      ok = required($("#m-height"), "Please enter your height.") && ok;
      numberFields.forEach((i) => {
        if (!i.value || !i.dataset.min) return;
        const lo = Math.round(Number(i.dataset.min) * f), hi = Math.round(Number(i.dataset.max) * f);
        const v = Number(i.value);
        if (v < lo || v > hi) ok = setError(i, `Usually between ${lo} and ${hi} ${unit}. Please check this measurement.`) && false;
        else setError(i, "");
      });
      if (!ok) { $("[data-m-msg]").textContent = "Please check the highlighted measurements."; return focusFirstError(form); }
      const data = Object.fromEntries(new FormData(form).entries());
      const profiles = store.get("yltf-measurements", []);
      if (editing) {
        const i = profiles.findIndex((p) => p.id === editing);
        profiles[i] = { ...data, id: editing };
      } else {
        profiles.push({ ...data, id: String(Date.now()) });
      }
      store.set("yltf-measurements", profiles);
      dialog.close();
      render();
    });

    list.addEventListener("click", (e) => {
      const row = e.target.closest("[data-id]");
      if (!row) return;
      const profiles = store.get("yltf-measurements", []);
      const p = profiles.find((x) => x.id === row.dataset.id);
      if (e.target.closest("[data-m-edit]")) openEditor(p);
      const del = e.target.closest("[data-m-delete]");
      if (del) {
        if (del.dataset.confirm) {
          store.set("yltf-measurements", profiles.filter((x) => x.id !== p.id));
          render();
        } else {
          del.dataset.confirm = "1";
          del.textContent = "Confirm delete";
          setTimeout(() => { if (document.contains(del)) { delete del.dataset.confirm; del.textContent = "Delete"; } }, 4000);
        }
      }
    });
    render();
  }
})();
