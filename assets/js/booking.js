/* ==========================================================================
   Book an appointment (/book-an-appointment/)
   Four steps, like a boutique booking: how and what, a day and a time, your
   details, a last look. You Live to Fly has no shop to visit, so every
   appointment is a video or phone call. Hours follow the Contact page:
   Monday to Saturday, Eastern Time. ?product=<slug> brings the piece along.

   The prototype keeps bookings in this browser (yltf-appointments) and offers
   the call as a calendar file. In WordPress a booking plugin takes over: the
   real calendar, the confirmation email and the video-call link.
   ========================================================================== */
(() => {
  const root = document.querySelector("[data-book]");
  if (!root) return;

  /* Opening hours: one place to change them -------------------------------- */
  const HOURS = {
    zone: "America/New_York",
    zoneName: "Eastern Time (ET)",
    days: [1, 2, 3, 4, 5, 6],   /* Monday to Saturday (0 is Sunday) */
    open: 10 * 60,              /* 10:00 */
    close: 17 * 60,             /* the last call ends by 17:00 */
    length: 30,                 /* minutes */
    notice: 2 * 60,             /* earliest booking: two hours from now */
    ahead: 60,                  /* days ahead that can be booked */
  };
  const KEY = "yltf-appointments";
  const TYPES = { video: "Video call", phone: "Phone call" };
  const TOPICS = { piece: "A piece", size: "Size and fit", custom: "Custom design order", other: "Something else" };

  const $ = (s, el = root) => el.querySelector(s);
  const $$ = (s, el = root) => [...el.querySelectorAll(s)];
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const store = {
    get: (k, d) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage unavailable */ } },
  };
  const money = (n) => "$" + Number(n).toLocaleString("en-US", { maximumFractionDigits: 0 });

  /* Time: a wall-clock time in the shop's zone, as a real moment ----------- */
  const fmts = new Map();
  const fmt = (zone, opts) => {
    const k = zone + JSON.stringify(opts);
    if (!fmts.has(k)) fmts.set(k, new Intl.DateTimeFormat("en-US", { timeZone: zone, ...opts }));
    return fmts.get(k);
  };
  const PARTS = { hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" };
  const zoneParts = (ms, zone) => Object.fromEntries(fmt(zone, PARTS).formatToParts(new Date(ms))
    .filter((x) => x.type !== "literal").map((x) => [x.type, Number(x.value)]));
  /* the moment when it is y-m-d hh:mm in the zone */
  const atZone = (y, m, d, minutes) => {
    const want = Date.UTC(y, m - 1, d, Math.floor(minutes / 60), minutes % 60);
    let t = want;
    for (let i = 0; i < 3; i += 1) {
      const p = zoneParts(t, HOURS.zone);
      const seen = Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute);
      t += want - seen;
    }
    return t;
  };
  const today = (() => { const p = zoneParts(Date.now(), HOURS.zone); return { y: p.year, m: p.month, d: p.day }; })();
  const dayKey = (y, m, d) => `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  const weekday = (y, m, d) => new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  const fmtTime = (ms, zone) => fmt(zone, { hour: "numeric", minute: "2-digit" }).format(ms);
  const fmtDay = (ms, zone) => fmt(zone, { weekday: "long", month: "long", day: "numeric" }).format(ms);
  const localZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  /* the visitor's clock may match the shop's today and not after a clock change, so ask per moment */
  const differs = (ms) => fmtTime(ms, localZone) !== fmtTime(ms, HOURS.zone) || fmtDay(ms, localZone) !== fmtDay(ms, HOURS.zone);
  const sameZone = !differs(Date.now()) && !differs(Date.now() + HOURS.ahead * 86400000);
  const UTC_DAY = { weekday: "long", month: "long", day: "numeric" };
  const daysFrom = (y, m, d) => Math.round((Date.UTC(y, m - 1, d) - Date.UTC(today.y, today.m - 1, today.d)) / 86400000);

  const booked = () => new Set(store.get(KEY, []).map((a) => a.start));
  const slotsFor = (y, m, d) => {
    if (!HOURS.days.includes(weekday(y, m, d))) return [];
    const ahead = daysFrom(y, m, d);
    if (ahead < 0 || ahead > HOURS.ahead) return [];
    const taken = booked();
    const earliest = Date.now() + HOURS.notice * 60000;
    const out = [];
    for (let t = HOURS.open; t + HOURS.length <= HOURS.close; t += HOURS.length) {
      const ms = atZone(y, m, d, t);
      out.push({ ms, iso: new Date(ms).toISOString(), free: ms >= earliest && !taken.has(new Date(ms).toISOString()) });
    }
    return out;
  };

  /* State ------------------------------------------------------------------ */
  const form = $("[data-book-form]");
  const panels = $$(".book__panel");
  const tabs = $$("[data-step-tab]");
  const next = $("[data-book-next]");
  const back = $("[data-book-back]");
  const state = { step: 1, reached: 1, day: null, slot: null, product: null };
  let view = { y: today.y, m: today.m };

  const val = (name) => (form.elements[name] && form.elements[name].value !== undefined ? form.elements[name].value : "");
  const radio = (name) => { const r = form.querySelector(`input[name="${name}"]:checked`); return r ? r.value : ""; };

  /* The piece, from ?product= ---------------------------------------------- */
  const params = new URLSearchParams(location.search);
  const slug = params.get("product");
  const topicParam = params.get("topic");
  if (topicParam && TOPICS[topicParam]) { const r = form.querySelector(`input[name="topic"][value="${topicParam}"]`); if (r) r.checked = true; }
  if (slug) {
    fetch("assets/data/products.json?v=8740c359").then((r) => r.json()).then((list) => {
      const p = (Array.isArray(list) ? list : Object.values(list)).find((x) => x.slug === slug);
      if (!p) return;
      state.product = { slug: p.slug, title: p.title, price: p.price, url: p.url, img: (p.images && p.images[0] && (p.images[0].thumb || p.images[0].file)) || "" };
      const card = $("[data-book-piece]");
      card.href = p.url;
      $("[data-book-piece-img]").src = state.product.img;
      $("[data-book-piece-name]").textContent = p.title;
      $("[data-book-piece-price]").textContent = money(p.price);
      card.hidden = false;
      if (!topicParam && !radio("topic")) form.querySelector('input[name="topic"][value="piece"]').checked = true;
      summary();
    }).catch(() => {});
  }

  /* Prefill from the account ------------------------------------------------ */
  const me = store.get("yltf-user", null);
  if (me) {
    const nm = [me.first, me.last].filter(Boolean).join(" ");
    if (nm && form.elements["b-name"]) form.elements["b-name"].value = nm;
    if (me.email && form.elements["b-email"]) form.elements["b-email"].value = me.email;
  }

  /* Calendar ---------------------------------------------------------------- */
  const grid = $("[data-cal-grid]");
  const monthLabel = $("[data-cal-month]");
  const prevBtn = $("[data-cal-prev]");
  const nextBtn = $("[data-cal-next]");
  const slotsDay = $("[data-slots-day]");
  const slotsList = $("[data-slots-list]");
  const WEEK = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const lastDay = (() => { const t = new Date(Date.UTC(today.y, today.m - 1, today.d + HOURS.ahead)); return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1 }; })();
  const monthIndex = (v) => v.y * 12 + v.m;

  const drawCal = () => {
    const { y, m } = view;
    monthLabel.textContent = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" }).format(Date.UTC(y, m - 1, 1));
    prevBtn.disabled = monthIndex(view) <= monthIndex(today);
    nextBtn.disabled = monthIndex(view) >= monthIndex(lastDay);
    const first = (weekday(y, m, 1) + 6) % 7;   /* Monday first */
    const count = new Date(Date.UTC(y, m, 0)).getUTCDate();
    let html = `<div class="cal__row" role="row">${WEEK.map((w) => `<span class="cal__wd" role="columnheader" aria-label="${w}">${w.slice(0, 2)}</span>`).join("")}</div>`;
    const cells = [];
    for (let i = 0; i < first; i += 1) cells.push('<span class="cal__cell" role="gridcell"></span>');
    for (let d = 1; d <= count; d += 1) {
      const key = dayKey(y, m, d);
      const open = slotsFor(y, m, d).some((s) => s.free);
      const label = fmt("UTC", UTC_DAY).format(Date.UTC(y, m - 1, d));
      cells.push(`<span class="cal__cell" role="gridcell"><button class="cal__day${key === dayKey(today.y, today.m, today.d) ? " is-today" : ""}" type="button" data-day="${key}"
        tabindex="-1" aria-pressed="${state.day === key}" aria-label="${label}${open ? "" : ", no times"}"${open ? "" : " disabled"}>${d}</button></span>`);
    }
    while (cells.length % 7) cells.push('<span class="cal__cell" role="gridcell"></span>');
    for (let i = 0; i < cells.length; i += 7) html += `<div class="cal__row" role="row">${cells.slice(i, i + 7).join("")}</div>`;
    grid.innerHTML = html;
    /* the chosen day, or else the first open one, is the month's one tab stop */
    const stop = grid.querySelector(`[data-day="${state.day}"]:not([disabled])`) || grid.querySelector(".cal__day:not([disabled])");
    if (stop) stop.tabIndex = 0;
  };

  const drawSlots = () => {
    if (!state.day) { slotsDay.textContent = "Pick a day to see the times."; slotsList.innerHTML = ""; return; }
    const [y, m, d] = state.day.split("-").map(Number);
    const slots = slotsFor(y, m, d);
    slotsDay.textContent = fmt("UTC", UTC_DAY).format(Date.UTC(y, m - 1, d));
    slotsList.innerHTML = slots.map((s) => `<button class="slot" type="button" data-slot="${s.iso}" aria-pressed="${state.slot === s.iso}"${s.free ? "" : " disabled"}>${fmtTime(s.ms, HOURS.zone)}</button>`).join("");
  };

  grid.addEventListener("click", (e) => {
    const b = e.target.closest("[data-day]");
    if (!b || b.disabled) return;
    state.day = b.dataset.day;
    state.slot = null;
    drawCal();
    drawSlots();
    summary();
    hideError(2);
    const firstFree = slotsList.querySelector(".slot:not([disabled])");
    if (firstFree && window.matchMedia("(max-width: 47.99rem)").matches) slotsDay.scrollIntoView({ behavior: "smooth", block: "start" });
    grid.querySelector(`[data-day="${state.day}"]`)?.focus({ preventScroll: true });
  });
  /* arrow keys move between days */
  grid.addEventListener("keydown", (e) => {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
    if (!step) return;
    const days = $$(".cal__day", grid);
    const i = days.indexOf(document.activeElement);
    if (i < 0) return;
    e.preventDefault();
    for (let j = i + step; j >= 0 && j < days.length; j += step) {
      if (!days[j].disabled) { days[i].tabIndex = -1; days[j].tabIndex = 0; days[j].focus(); break; }
    }
  });
  slotsList.addEventListener("click", (e) => {
    const b = e.target.closest("[data-slot]");
    if (!b || b.disabled) return;
    state.slot = b.dataset.slot;
    $$(".slot", slotsList).forEach((s) => s.setAttribute("aria-pressed", String(s === b)));
    summary();
    hideError(2);
  });
  prevBtn.addEventListener("click", () => {
    view = view.m === 1 ? { y: view.y - 1, m: 12 } : { y: view.y, m: view.m - 1 };
    drawCal();
    if (prevBtn.disabled) nextBtn.focus();
  });
  nextBtn.addEventListener("click", () => {
    view = view.m === 12 ? { y: view.y + 1, m: 1 } : { y: view.y, m: view.m + 1 };
    drawCal();
    if (nextBtn.disabled) prevBtn.focus();
  });

  /* the first day with a free time, so the calendar opens ready */
  const firstOpenDay = () => {
    for (let i = 0; i <= HOURS.ahead; i += 1) {
      const t = new Date(Date.UTC(today.y, today.m - 1, today.d + i));
      const y = t.getUTCFullYear(), m = t.getUTCMonth() + 1, d = t.getUTCDate();
      if (slotsFor(y, m, d).some((s) => s.free)) return { y, m, d };
    }
    return null;
  };
  const start = firstOpenDay();
  if (start) view = { y: start.y, m: start.m };
  if (!sameZone) $("[data-book-zone]").textContent = `Times are shown in ${HOURS.zoneName}. Calls last 30 minutes. We show your own time when you choose one.`;

  /* Summary (beside the steps) and review (step 4) --------------------------- */
  const when = (iso) => {
    const ms = Date.parse(iso);
    const shop = `${fmtDay(ms, HOURS.zone)}, ${fmtTime(ms, HOURS.zone)} ET`;
    if (!differs(ms)) return shop;
    const otherDay = fmtDay(ms, localZone) !== fmtDay(ms, HOURS.zone);
    return `${shop} (${otherDay ? `${fmtDay(ms, localZone)}, ` : ""}${fmtTime(ms, localZone)} your time)`;
  };
  const rows = (list) => list.filter(([, v]) => v).map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join("");
  const facts = (full) => {
    const type = TYPES[radio("type")] || "";
    const list = [
      ["Call", type],
      ["About", TOPICS[radio("topic")] || ""],
      ["The piece", full && state.product ? state.product.title : ""],
      ["When", state.slot ? when(state.slot) : ""],
    ];
    if (full) {
      list.push(["Name", val("b-name").trim()], ["Email", val("b-email").trim()], ["Phone", val("b-phone").trim()], ["Note", val("b-note").trim()]);
    }
    return list;
  };
  const summary = () => { $("[data-book-summary]").innerHTML = rows(facts(false)); };

  /* Steps -------------------------------------------------------------------- */
  const errorEl = (n) => $(`[data-error="${n}"]`);
  const showError = (n, msg) => { const e = errorEl(n); if (e) { e.hidden = false; e.textContent = ""; setTimeout(() => { e.textContent = msg; }, 50); } };
  const hideError = (n) => { const e = errorEl(n); if (e) e.hidden = true; };
  const fieldError = (id, msg) => {
    const input = form.elements[id];
    const e = $(`#${id}-error`);
    if (!input || !e) return !msg;
    e.textContent = msg || "";
    e.hidden = !msg;
    input.setAttribute("aria-invalid", msg ? "true" : "false");
    return !msg;
  };
  const isEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);

  const check = (n) => {
    if (n === 1) {
      if (!radio("type") || !radio("topic")) { showError(1, "Please choose how you would like to talk and what about."); return false; }
      hideError(1);
      return true;
    }
    if (n === 2) {
      if (!state.slot) { showError(2, state.day ? "Please choose a time." : "Please choose a day and a time."); return false; }
      if (booked().has(state.slot) || Date.parse(state.slot) < Date.now() + HOURS.notice * 60000) {
        state.slot = null; drawCal(); drawSlots(); summary();
        showError(2, "That time is no longer free. Please choose another."); return false;
      }
      hideError(2);
      return true;
    }
    if (n === 3) {
      const phoneNeeded = radio("type") === "phone";
      const ok = [
        fieldError("b-name", val("b-name").trim() ? "" : "Please enter your name."),
        fieldError("b-email", !val("b-email").trim() ? "Please enter your email." : isEmail(val("b-email").trim()) ? "" : "Please enter a valid email, like name@example.com."),
        fieldError("b-phone", phoneNeeded && val("b-phone").replace(/\D/g, "").length < 7 ? "Please enter the number we should call." : (!phoneNeeded && val("b-phone").trim() && val("b-phone").replace(/\D/g, "").length < 7) ? "Please check the number." : ""),
      ];
      if (ok.includes(false)) { form.querySelector('[aria-invalid="true"]')?.focus(); return false; }
      return true;
    }
    return true;
  };

  const go = (n, focus = true) => {
    state.step = n;
    state.reached = Math.max(state.reached, n);
    panels.forEach((p) => { p.hidden = Number(p.dataset.step) !== n; });
    tabs.forEach((t) => {
      const i = Number(t.dataset.stepTab);
      const b = t.querySelector("button");
      b.disabled = i > state.reached || i === n;
      t.classList.toggle("is-current", i === n);
      t.classList.toggle("is-done", i < n);
      if (i === n) b.setAttribute("aria-current", "step"); else b.removeAttribute("aria-current");
    });
    $(".book__steps").style.setProperty("--progress", String(n / 4));
    back.hidden = n === 1;
    next.textContent = n === 4 ? "Confirm appointment" : "Continue";
    if (n === 2) { drawCal(); drawSlots(); }
    if (n === 3) {
      const label = form.querySelector('label[for="b-phone"]');
      const needed = radio("type") === "phone";
      if (label) label.innerHTML = needed ? "Phone number" : 'Phone number <span class="form-field__optional">(optional)</span>';
      form.elements["b-phone"].required = needed;
    }
    if (n === 4) $("[data-book-review]").innerHTML = rows(facts(true));
    summary();
    if (focus) {
      const title = panels[n - 1].querySelector(".book__panel-title");
      title.focus({ preventScroll: true });
      const top = root.getBoundingClientRect().top + window.scrollY - 80;
      if (window.scrollY > top) window.scrollTo({ top, behavior: "smooth" });
    }
  };

  form.addEventListener("change", (e) => {
    if (e.target.name === "type" || e.target.name === "topic") { hideError(1); summary(); }
  });
  form.addEventListener("input", (e) => {
    if (e.target.getAttribute("aria-invalid") === "true") fieldError(e.target.id, "");
  });
  back.addEventListener("click", () => go(state.step - 1));
  tabs.forEach((t) => t.querySelector("button").addEventListener("click", () => go(Number(t.dataset.stepTab))));

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    if (!check(state.step)) return;
    if (state.step < 4) { go(state.step + 1); return; }
    /* confirm */
    for (let n = 1; n <= 3; n += 1) { if (!check(n)) { go(n); if (n === 3) check(n); return; } }
    const appt = {
      id: `YLTF-${Date.now().toString(36).toUpperCase()}`,
      type: radio("type"), topic: radio("topic"), start: state.slot, minutes: HOURS.length,
      product: state.product, name: val("b-name").trim(), email: val("b-email").trim(),
      phone: val("b-phone").trim(), note: val("b-note").trim(), created: new Date().toISOString(),
    };
    store.set(KEY, [...store.get(KEY, []), appt]);
    done(appt);
  });

  /* Booked ------------------------------------------------------------------- */
  let last = null;
  const done = (appt) => {
    last = appt;
    form.hidden = true;
    $(".book__steps").hidden = true;
    const box = $("[data-book-done]");
    $("[data-book-done-text]").textContent = appt.type === "video"
      ? `We look forward to seeing you. We will email the video call link to ${appt.email} before your appointment.`
      : `We look forward to talking to you. We will call you on ${appt.phone} at the time below.`;
    $("[data-book-done-review]").innerHTML = rows(facts(true)) + `<div><dt>Reference</dt><dd>${esc(appt.id)}</dd></div>`;
    box.hidden = false;
    box.querySelector(".book__panel-title").focus({ preventScroll: true });
    window.scrollTo({ top: Math.max(0, root.getBoundingClientRect().top + window.scrollY - 80), behavior: "smooth" });
  };

  /* Add to calendar: a standard .ics file any calendar opens ----------------- */
  $("[data-book-ics]").addEventListener("click", () => {
    if (!last) return;
    const stamp = (ms) => new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
    const startMs = Date.parse(last.start);
    const text = (s) => String(s).replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/[,;]/g, (c) => `\\${c}`);
    const what = `${TYPES[last.type]} with You Live to Fly`;
    const about = [TOPICS[last.topic], last.product && last.product.title, last.note].filter(Boolean).join(" - ");
    const ics = [
      "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//You Live to Fly//Appointments//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
      "BEGIN:VEVENT",
      `UID:${last.id}@youlivetofly.com`,
      `DTSTAMP:${stamp(Date.now())}`,
      `DTSTART:${stamp(startMs)}`,
      `DTEND:${stamp(startMs + last.minutes * 60000)}`,
      `SUMMARY:${text(what)}`,
      `DESCRIPTION:${text(`${about}\nReference ${last.id}\nQuestions: info@youlivetofly.com`)}`,
      last.type === "video" ? "LOCATION:Video call (link by email)" : `LOCATION:${text(`Phone call to ${last.phone}`)}`,
      "END:VEVENT", "END:VCALENDAR", "",
    ].join("\r\n");   /* every line ends with CRLF, the last one too */
    const url = URL.createObjectURL(new Blob([ics], { type: "text/calendar;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "you-live-to-fly-appointment.ics";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  go(1, false);
})();
