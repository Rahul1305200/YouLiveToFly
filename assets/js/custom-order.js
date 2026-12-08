/* You Live to Fly — Custom Design Order: the body profile.
   One wizard, used in two places:
     - a product page that offers custom orders ("order" mode): five steps, then
       the piece goes into the bag carrying the full profile;
     - My Account, My Measurements ("profile" mode): the same five steps to add
       or edit a saved profile.
   Same steps, fields, ranges and tips as the store's current plugin. Added:
   a 3D figure that shows where the tape goes (body3d.js), progress that saves
   itself, saved profiles to start from, and a clear deposit at the end.
   Prototype: profiles and drafts live in this browser (localStorage). In the
   theme the profile travels with the cart item and is saved to the order and
   to the customer's account. */
(() => {
  const CM = 2.54;
  const LB = 2.20462;
  const DRAFT = "yltf-mto-draft";
  const PROFILES = "yltf-measurements";
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const money = (n) => "$" + Number(n).toLocaleString("en-US", { maximumFractionDigits: 0 });
  const store = {
    get: (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch (e) { return d; } },
    set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage unavailable */ } },
    drop: (k) => { try { localStorage.removeItem(k); } catch (e) { /* storage unavailable */ } },
  };
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ------------------------------------------------------------------------
     The fields: labels, tips and ranges (cm) exactly as the store's plugin.
     show: "w" = women's block only (under bust), otherwise every block.
     ------------------------------------------------------------------------ */
  const F = (key, label, tip, min, max, show = "wm") => ({ key, label, tip, min, max, show });
  const UPPER = [
    F("neck", "Neck", "Around the base of your neck where a collar sits.", 25, 60),
    F("shoulder", "Shoulder width", "From shoulder point to shoulder point across the back.", 30, 60),
    F("chest", "Chest / bust", "Around the fullest part, level all the way round.", 60, 160),
    F("underbust", "Under bust", "Directly under the bust, snug against the ribcage.", 55, 150, "w"),
    F("waist", "Natural waist", "The narrowest part of your torso, just above the navel.", 50, 160),
    F("stomach", "Stomach", "Around the fullest part of your stomach, ~8 cm below waist.", 55, 175),
    F("hip", "Hip / seat", "Around the fullest part of the hips and seat, feet together.", 60, 175),
    F("backwidth", "Back width", "Across the back from armhole crease to armhole crease.", 25, 60),
    F("armhole", "Armhole", "Around the top of the arm and through the armpit.", 30, 72),
    F("sleeve", "Sleeve length", "Shoulder point to wrist bone, arm slightly bent.", 45, 85),
    F("bicep", "Bicep", "Around the fullest part of the upper arm, arm relaxed.", 20, 60),
    F("wrist", "Wrist", "Around the wrist bone, tape flat.", 12, 30),
    F("napewaist", "Nape to waist", "Base of neck straight down spine to natural waist.", 30, 60),
    F("length", "Garment length", "Neck base down the back to where the hem should finish.", 40, 170),
  ];
  const LOWER = [
    F("tWaist", "Trouser waist", "Around where you want the waistband to sit.", 50, 165),
    F("lowhip", "Low hip", "About 20 cm below the waistband, fullest part of seat.", 60, 175),
    F("rise", "Rise", "Sit on a hard chair — waistband side down to the seat.", 18, 48),
    F("thigh", "Thigh", "Around the fullest part of the upper thigh.", 35, 95),
    F("knee", "Knee", "Around the knee cap, leg straight.", 25, 68),
    F("calf", "Calf", "Around the widest part of the calf.", 22, 62),
    F("ankle", "Ankle", "Around the ankle bone.", 15, 42),
    F("inseam", "Inseam", "Crotch seam straight down the inside of the leg to the hem.", 50, 105),
    F("outseam", "Outseam", "Waistband top, down the outside of the leg to the hem.", 75, 135),
  ];
  const ALL = [...UPPER, ...LOWER];
  const BY_KEY = Object.fromEntries(ALL.map((f) => [f.key, f]));
  const HEIGHT = { key: "height", label: "Height", min: 120, max: 220 };
  const REQUIRED = {
    who: ["profileName"],
    basics: ["height"],
    upper: ["neck", "shoulder", "chest", "waist", "hip", "sleeve", "length"],
    lower: ["tWaist", "lowhip", "thigh", "inseam", "outseam"],
    fit: [],
  };
  const STEPS = [
    { id: "who", tab: "Profile", title: "Whose profile is this?", sub: "Give it a name so we can cut your order to these exact numbers." },
    { id: "basics", tab: "Body", title: "Body basics", sub: "These set the block your pattern starts from." },
    { id: "upper", tab: "Upper body", title: "Upper body", sub: "Stand relaxed, arms down, breathing normally." },
    { id: "lower", tab: "Lower body", title: "Lower body", sub: "Shoes off, feet together, thin trousers or none." },
    { id: "fit", tab: "Fit & review", title: "How you want it to sit", sub: "Two people with the same measurements can want very different silhouettes." },
  ];
  const TIPS = {
    height: ["Height", "Stand against a wall without shoes, heels together, looking straight ahead."],
    weight: ["Weight", "A rough figure is fine. Helps us read your numbers in proportion."],
    build: ["Build", "Pick what's closest. Our cutters use it to set ease across the chest and seat."],
    posture: ["Posture", "Stand naturally and glance in a mirror from the side."],
    fitpref: ["Fit preference", "Close skims the body. Tailored is our house cut. Relaxed leaves room to move."],
  };
  const CUTS = [["women", "Women"], ["men", "Men"], ["unisex", "Unisex"]];
  const BUILDS = [["slim", "Slim"], ["athletic", "Athletic"], ["average", "Average"], ["curvy", "Curvy"], ["full", "Full"]];
  const POSTURES = [["straight", "Straight"], ["forward", "Shoulders forward"], ["upright", "Upright / arched"]];
  const FITS = [["close", "Close"], ["tailored", "Tailored"], ["relaxed", "Relaxed"]];
  const label = (list, v) => (list.find((x) => x[0] === v) || [, ""])[1];

  /* ------------------------------------------------------------------------
     State
     ------------------------------------------------------------------------ */
  const fresh = () => ({
    step: 0,
    unit: "in",
    visited: [true, false, false, false, false],
    done: [false, false, false, false, false],
    data: { fit: "women", build: "average", posture: "straight", fitpref: "tailored" },
  });
  let state = fresh();
  let opts = {};          /* { mode, product, profile, onComplete } */
  let body = null;        /* the 3D figure */
  let dialog = null;
  let ui = {};
  let opener = null;

  const visibleFields = (list) => list.filter((f) => f.show.includes(state.data.fit === "women" ? "w" : "m") || state.data.fit === "unisex");
  const uLabel = () => state.unit;
  const wLabel = () => (state.unit === "in" ? "lb" : "kg");
  const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const toCm = (v) => (state.unit === "in" ? v * CM : v);
  const shown = (cm) => (state.unit === "in" ? Math.round((cm / CM) * 10) / 10 : Math.round(cm * 2) / 2);

  /* ------------------------------------------------------------------------
     The dialog (built once, on first open)
     ------------------------------------------------------------------------ */
  const build = () => {
    dialog = document.createElement("dialog");
    dialog.className = "mto";
    dialog.setAttribute("aria-labelledby", "mto-title");
    dialog.innerHTML = `
      <div class="mto__stage">
        <canvas class="mto__canvas" role="img" aria-label="A 3D figure that shows where the tape goes. Drag to turn it." tabindex="0" data-mto-canvas></canvas>
        <span class="mto__val" aria-hidden="true" data-mto-val></span>
        <div class="mto__zoom">
          <button type="button" class="mto__zoom-btn" data-mto-zoom="0.8" aria-label="Zoom in">+</button>
          <button type="button" class="mto__zoom-btn" data-mto-zoom="1.25" aria-label="Zoom out">&minus;</button>
        </div>
        <div class="mto__tip" aria-live="polite">
          <p class="mto__tip-title" data-mto-tip-title></p>
          <p class="mto__tip-text" data-mto-tip-text></p>
        </div>
      </div>
      <div class="mto__panel">
        <header class="mto__head">
          <h2 class="mto__title" id="mto-title">Your body profile</h2>
          <button class="icon-btn mto__close" type="button" data-mto-close>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l14 14M19 5 5 19"/></svg>
            <span class="visually-hidden">Close, your progress is saved</span>
          </button>
          <nav class="mto__steps" aria-label="Steps">
            <p class="mto__count"><span data-mto-count>1</span> of ${STEPS.length}</p>
            <ol class="mto__dots" role="list" data-mto-rail>
              ${STEPS.map((s, i) => `<li><button type="button" class="mto__dot" data-i="${i}"><span class="visually-hidden">Step ${i + 1}: ${s.tab}</span></button></li>`).join("")}
            </ol>
          </nav>
        </header>
        <form class="mto__body" novalidate data-mto-form>
          <h3 class="mto__step-title" tabindex="-1" data-mto-step-title></h3>
          <p class="mto__step-sub" data-mto-step-sub></p>
          <div data-mto-step></div>
        </form>
        <footer class="mto__foot">
          <button class="btn btn--ghost mto__back" type="button" data-mto-back>Back</button>
          <p class="mto__saved" aria-live="polite" data-mto-saved></p>
          <button class="btn mto__next" type="button" data-mto-next>Continue</button>
        </footer>
      </div>`;
    document.body.appendChild(dialog);
    const $ = (s) => dialog.querySelector(s);
    ui = {
      canvas: $("[data-mto-canvas]"), val: $("[data-mto-val]"), count: $("[data-mto-count]"),
      tipTitle: $("[data-mto-tip-title]"), tipText: $("[data-mto-tip-text]"),
      rail: $("[data-mto-rail]"), form: $("[data-mto-form]"),
      stepTitle: $("[data-mto-step-title]"), stepSub: $("[data-mto-step-sub]"), step: $("[data-mto-step]"),
      back: $("[data-mto-back]"), next: $("[data-mto-next]"), saved: $("[data-mto-saved]"), panel: $(".mto__panel"),
    };

    $("[data-mto-close]").addEventListener("click", () => close());
    dialog.querySelectorAll("[data-mto-zoom]").forEach((b) => b.addEventListener("click", () => body?.zoomBy?.(Number(b.dataset.mtoZoom))));
    dialog.addEventListener("cancel", (e) => { e.preventDefault(); close(); });
    dialog.addEventListener("close", () => {
      document.body.classList.remove("is-locked");
      body?.focus(null);
      opener?.focus?.({ preventScroll: true });
    });
    ui.back.addEventListener("click", () => goTo(state.step - 1));
    ui.next.addEventListener("click", next);
    ui.form.addEventListener("submit", (e) => { e.preventDefault(); next(); });
    ui.rail.addEventListener("click", (e) => {
      const b = e.target.closest("[data-i]");
      if (b && state.visited[+b.dataset.i]) goTo(+b.dataset.i);
    });

    /* every field writes into the state as it changes */
    ui.step.addEventListener("input", onInput);
    ui.step.addEventListener("change", onChange);
    ui.step.addEventListener("focusin", onFocus);
    ui.step.addEventListener("click", onClick);
    /* the Enter key moves on, like a form */
    ui.step.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && e.target.matches("input:not([type=radio]):not([type=checkbox])")) { e.preventDefault(); next(); }
    });
  };

  /* the figure is made when the dialog first opens (it needs a size) */
  const ensureBody = () => {
    if (body) return;
    try { body = window.YLTFBody3D?.create(ui.canvas, { cut: state.data.fit }) || null; } catch (e) { body = null; }
    dialog.classList.toggle("mto--flat", !body);
    /* the number beside the tape, where the figure puts it */
    body?.onLabel?.((p) => {
      const on = p.show && !!labelKey;
      ui.val.classList.toggle("is-on", on);
      if (!on) return;
      ui.val.textContent = labelText();
      const w = ui.canvas.clientWidth;
      const x = Math.min(Math.max(p.x + 14, 8), w - ui.val.offsetWidth - 8);
      ui.val.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(p.y - ui.val.offsetHeight / 2)}px, 0)`;
    });
  };
  /* everything the customer gives reaches the figure: cut, build, posture,
     height, weight (in kg) and every measurement (in cm) */
  /* a number still being typed ("1" on the way to "17.9") is below any real
     body: the figure keeps the last real value until the number is whole.
     A cleared field lets go of its value. */
  let lastGood = {};
  const WEIGHT_MIN = 30;   /* kg */
  const syncBody = () => {
    bodyFrame = 0;
    if (!body) return;
    body.setCut(state.data.fit);
    body.setStyle?.({ build: state.data.build, posture: state.data.posture });
    const cm = {};
    [HEIGHT, ...ALL].forEach((f) => {
      const v = num(state.data[f.key]);
      if (v == null) { delete lastGood[f.key]; return; }
      const c = toCm(v);
      if (c >= f.min * 0.92) lastGood[f.key] = Math.min(c, f.max);
      if (lastGood[f.key] != null) cm[f.key] = lastGood[f.key];
    });
    const w = num(state.data.weight);
    if (w == null) delete lastGood.weight;
    else { const kg = state.unit === "in" ? w / LB : w; if (kg >= WEIGHT_MIN) lastGood.weight = Math.min(kg, 250); }
    if (lastGood.weight != null) cm.weight = lastGood.weight;
    body.setMeasurements(cm);
  };
  /* every change shows on the next frame: no waiting for the typing to stop */
  let bodyFrame = 0;
  const syncBodySoon = () => { if (!bodyFrame) bodyFrame = requestAnimationFrame(syncBody); };

  let labelKey = null;
  const labelText = () => {
    if (!labelKey) return "";
    const v = num(state.data[labelKey]);
    const name = labelKey === "height" ? "Height" : (BY_KEY[labelKey] || {}).label || "";
    return v == null ? name : `${v} ${uLabel()}`;
  };
  const tip = (title, text, key) => {
    ui.tipTitle.textContent = title;
    ui.tipText.textContent = text;
    labelKey = key && (key === "height" || BY_KEY[key]) ? key : null;
    if (!labelKey) ui.val.classList.remove("is-on");
    body?.focus(key || null);
  };

  /* ------------------------------------------------------------------------
     Step views
     ------------------------------------------------------------------------ */
  const chips = (name, list, legend) => `
    <fieldset class="mto-chips" data-key="${name}">
      <legend class="mto-label">${legend}</legend>
      <div class="mto-chips__row">${list.map(([v, l]) => `
        <label class="mto-chip"><input type="radio" name="${name}" value="${v}"${state.data[name] === v ? " checked" : ""}><span>${l}</span></label>`).join("")}
      </div>
    </fieldset>`;

  const numField = (f, { required = false, unit = uLabel(), step = "0.1", tipKey = "" } = {}) => {
    const v = state.data[f.key];
    return `
      <div class="mto-field" data-key="${f.key}">
        <label class="mto-label" for="mto-${f.key}">${f.label}${required ? "" : ' <span class="mto-opt">optional</span>'}</label>
        <div class="mto-input">
          <input id="mto-${f.key}" name="${f.key}" type="number" inputmode="decimal" step="${step}" autocomplete="off"
            value="${v == null ? "" : v}"${required ? " required" : ""}${tipKey ? ` data-tip="${tipKey}"` : ""} aria-describedby="mto-${f.key}-msg">
          <span class="mto-input__unit">${unit}</span>
        </div>
        <p class="mto-msg" id="mto-${f.key}-msg"></p>
      </div>`;
  };

  const units = () => `
    <fieldset class="mto-chips mto-chips--units" data-key="unit">
      <legend class="mto-label">Measure in</legend>
      <div class="mto-chips__row">
        <label class="mto-chip"><input type="radio" name="unit" value="in"${state.unit === "in" ? " checked" : ""}><span>Inches</span></label>
        <label class="mto-chip"><input type="radio" name="unit" value="cm"${state.unit === "cm" ? " checked" : ""}><span>Centimetres</span></label>
      </div>
    </fieldset>`;

  const savedProfiles = () => store.get(PROFILES, []).filter((p) => p && p.id && p.name);

  const viewWho = () => {
    const saved = opts.mode === "order" ? savedProfiles() : [];
    return `
      ${saved.length ? `
      <div class="mto-saved">
        <h4 class="mto-label">Start from a saved profile</h4>
        <div class="mto-saved__list">${saved.map((p) => `
          <button type="button" class="mto-saved__item" data-use-profile="${esc(p.id)}">
            <span class="mto-saved__name">${esc(p.name)}</span>
            <span class="mto-saved__meta">${esc(label(CUTS, p.fit) || "")}${p.height ? `, height ${esc(p.height)} ${esc(p.unit === "in" ? "in" : "cm")}` : ""}</span>
          </button>`).join("")}
        </div>
      </div>` : ""}
      <div class="mto-grid mto-grid--wide">
        <div class="mto-field" data-key="profileName">
          <label class="mto-label" for="mto-profileName">Profile name</label>
          <div class="mto-input"><input id="mto-profileName" name="profileName" type="text" autocomplete="off" placeholder="e.g. Nadia — evening"
            value="${esc(state.data.profileName || "")}" required aria-describedby="mto-profileName-msg"></div>
          <p class="mto-msg" id="mto-profileName-msg"></p>
        </div>
        <div class="mto-field" data-key="email">
          <label class="mto-label" for="mto-email">Email <span class="mto-opt">optional, receive a copy</span></label>
          <div class="mto-input"><input id="mto-email" name="email" type="email" autocomplete="email" placeholder="you@example.com"
            value="${esc(state.data.email || "")}" aria-describedby="mto-email-msg"></div>
          <p class="mto-msg" id="mto-email-msg"></p>
        </div>
      </div>
      ${chips("fit", CUTS, "Which block should we cut from?")}
      ${units()}`;
  };

  const viewBasics = () => `
    <div class="mto-grid">
      ${numField(HEIGHT, { required: true, tipKey: "height" })}
      ${numField({ key: "weight", label: "Weight" }, { unit: wLabel(), step: "0.5", tipKey: "weight" })}
    </div>
    ${chips("build", BUILDS, "Build")}
    ${chips("posture", POSTURES, "Posture")}`;

  const viewMeasures = (list, id) => `
    <div class="mto-grid">${visibleFields(list).map((f) => numField(f, { required: REQUIRED[id].includes(f.key) })).join("")}</div>`;

  const reviewRows = (list) => list.map(([l, v]) => `<div class="mto-review__row${v ? "" : " is-empty"}"><dt>${esc(l)}</dt><dd>${v ? esc(v) : "—"}</dd></div>`).join("");

  const viewFit = () => {
    const d = state.data;
    const u = uLabel();
    const val = (k) => (num(d[k]) != null ? `${d[k]} ${u}` : "");
    const product = opts.product;
    const deposit = product ? Math.round(product.price / 2) : 0;
    return `
      ${chips("fitpref", FITS, "How close to the body?")}
      <div class="mto-field" data-key="notes">
        <label class="mto-label" for="mto-notes">Anything our cutter should know <span class="mto-opt">optional</span></label>
        <textarea id="mto-notes" name="notes" rows="3" placeholder="One shoulder sits lower, I always shorten sleeves…">${esc(d.notes || "")}</textarea>
      </div>

      <details class="mto-review">
        <summary class="mto-review__summary">
          <span>Review your measurements</span>
          <span class="mto-review__id">${esc(profileId())}</span>
        </summary>
        <p class="mto-review__flags" data-mto-flags hidden></p>
        <div class="mto-review__group">
          <div class="mto-review__group-head"><h5>Profile and body</h5><button type="button" class="mto-review__edit" data-edit="1">Edit</button></div>
          <dl>${reviewRows([["Cut", label(CUTS, d.fit)], ["Height", val("height")], ["Weight", num(d.weight) != null ? `${d.weight} ${wLabel()}` : ""],
            ["Build", label(BUILDS, d.build)], ["Posture", label(POSTURES, d.posture)], ["Fit", label(FITS, d.fitpref)]])}</dl>
        </div>
        <div class="mto-review__group">
          <div class="mto-review__group-head"><h5>Upper body</h5><button type="button" class="mto-review__edit" data-edit="2">Edit</button></div>
          <dl>${reviewRows(visibleFields(UPPER).map((f) => [f.label, val(f.key)]))}</dl>
        </div>
        <div class="mto-review__group">
          <div class="mto-review__group-head"><h5>Lower body</h5><button type="button" class="mto-review__edit" data-edit="3">Edit</button></div>
          <dl>${reviewRows(visibleFields(LOWER).map((f) => [f.label, val(f.key)]))}</dl>
        </div>
      </details>

      ${opts.mode === "order" ? `
      <div class="mto-pay">
        <p class="mto-pay__due"><span>Due today, 50% deposit</span><span>${money(deposit)}</span></p>
        <label class="mto-check">
          <input type="checkbox" name="saveProfile"${d.saveProfile === false ? "" : " checked"}>
          <span>Save to My Measurements</span>
        </label>
        <div class="mto-field" data-key="terms">
          <label class="mto-check">
            <input type="checkbox" name="terms" required${d.terms ? " checked" : ""} aria-describedby="mto-terms-msg">
            <span>I accept the <a href="/YouLiveToFly/custom-order-terms/" target="_blank" rel="noopener">Custom Design Order Terms</a></span>
          </label>
          <p class="mto-msg" id="mto-terms-msg"></p>
        </div>
      </div>` : ""}`;
  };

  /* ------------------------------------------------------------------------
     Checks: required fields, plausible ranges, the review's sanity flags
     ------------------------------------------------------------------------ */
  const msgFor = (key) => ui.step.querySelector(`#mto-${key}-msg`);
  const wrapFor = (key) => ui.step.querySelector(`.mto-field[data-key="${key}"]`);
  const setMsg = (key, text, kind) => {
    const m = msgFor(key);
    const w = wrapFor(key);
    if (!m || !w) return;
    m.textContent = text || "";
    m.className = "mto-msg" + (kind ? ` mto-msg--${kind}` : "");
    w.classList.toggle("is-bad", kind === "err");
    w.querySelector("input,textarea")?.toggleAttribute("aria-invalid", kind === "err");
  };
  const checkOne = (key) => {
    const v = state.data[key];
    if (key === "email") {
      if (v && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)) { setMsg(key, "Check the email address.", "err"); return false; }
      setMsg(key, ""); return true;
    }
    if (key === "weight") {
      const n = num(v);
      const kg = n == null ? null : state.unit === "in" ? n / LB : n;
      setMsg(key, kg != null && (kg < 25 || kg > 250) ? "That looks unusual — worth a re-check." : "", kg != null && (kg < 25 || kg > 250) ? "note" : "");
      return true;
    }
    const f = key === "height" ? HEIGHT : BY_KEY[key];
    if (!f) return true;
    const n = num(v);
    if (n == null) { if (!wrapFor(key)?.classList.contains("is-bad")) setMsg(key, ""); return true; }
    const cm = toCm(n);
    if (cm < f.min || cm > f.max) setMsg(key, `Most people land between ${shown(f.min)} and ${shown(f.max)} ${uLabel()} here.`, "note");
    else setMsg(key, "");
    return true;
  };
  const checkStep = () => {
    const id = STEPS[state.step].id;
    let first = null;
    REQUIRED[id].forEach((key) => {
      const v = state.data[key];
      const empty = v == null || v === "" || (typeof v === "number" && !Number.isFinite(v));
      if (empty) {
        setMsg(key, key === "profileName" ? "Give this profile a name." : "We need this one to cut your pattern.", "err");
        first = first || key;
      }
    });
    if (id === "who" && !checkOne("email")) first = first || "email";
    if (id === "fit" && opts.mode === "order" && !state.data.terms) {
      setMsg("terms", "Please accept the Custom Design Order Terms to continue.", "err");
      first = first || "terms";
    }
    if (first) {
      const el = ui.step.querySelector(`[name="${first}"]`);
      el?.focus();
      el?.scrollIntoView({ block: "center", behavior: reduceMotion ? "auto" : "smooth" });
      return false;
    }
    return true;
  };
  const flags = () => {
    const g = (k) => num(state.data[k]);
    const out = [];
    if (g("waist") && g("chest") && g("waist") > g("chest")) out.push("waist is larger than chest");
    if (g("waist") && g("hip") && g("waist") > g("hip") + 2) out.push("waist is larger than hip");
    if (g("outseam") && g("inseam") && g("outseam") <= g("inseam")) out.push("outseam should be longer than inseam");
    return out;
  };
  const profileId = () => {
    const n = (state.data.profileName || "YLF").replace(/[^A-Za-z0-9]/g, "").slice(0, 4).toUpperCase() || "YLF";
    const d = new Date();
    return `YLF-${n}-${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
  };

  /* ------------------------------------------------------------------------
     Render and move between steps
     ------------------------------------------------------------------------ */
  const paintRail = () => {
    ui.count.textContent = String(state.step + 1);
    ui.rail.querySelectorAll("[data-i]").forEach((b) => {
      const i = +b.dataset.i;
      b.removeAttribute("aria-current");
      if (i === state.step) b.setAttribute("aria-current", "step");
      b.classList.toggle("is-done", state.done[i] && i !== state.step);
      b.disabled = !state.visited[i];
    });
  };

  const render = (focusTitle) => {
    const s = STEPS[state.step];
    ui.stepTitle.textContent = s.title;
    ui.stepSub.textContent = s.sub;
    ui.step.innerHTML = { who: viewWho, basics: viewBasics, upper: () => viewMeasures(UPPER, "upper"), lower: () => viewMeasures(LOWER, "lower"), fit: viewFit }[s.id]();
    ui.back.hidden = state.step === 0;
    const last = state.step === STEPS.length - 1;
    ui.next.textContent = last ? (opts.mode === "order" ? "Add to bag — Custom Design Order" : "Save profile") : "Continue";
    ui.next.classList.toggle("mto__next--final", last);
    if (s.id === "fit") {
      const f = flags();
      const box = ui.step.querySelector("[data-mto-flags]");
      if (box) { box.hidden = !f.length; box.textContent = f.length ? `Worth a second look: ${f.join("; ")}.` : ""; }
    }
    /* the ranges speak again for numbers already filled in */
    ui.step.querySelectorAll(".mto-field[data-key]").forEach((w) => { if (state.data[w.dataset.key] != null) checkOne(w.dataset.key); });
    paintRail();
    ui.panel.scrollTop = 0;
    ui.form.scrollTop = 0;
    tip("Start with step one", "Tap any field and the figure shows where the tape goes.", null);
    if (state.step > 0) tip(s.tab, s.sub, null);
    if (focusTitle) ui.stepTitle.focus({ preventScroll: true });
  };

  const goTo = (i) => {
    state.step = Math.max(0, Math.min(STEPS.length - 1, i));
    state.visited[state.step] = true;
    saveDraft();
    render(true);
  };

  const next = () => {
    if (!checkStep()) return;
    state.done[state.step] = true;
    if (state.step < STEPS.length - 1) return goTo(state.step + 1);
    finish();
  };

  /* ------------------------------------------------------------------------
     Input handling
     ------------------------------------------------------------------------ */
  const onInput = (e) => {
    const t = e.target;
    if (!t.name || t.type === "radio" || t.type === "checkbox") return;
    /* "17." on the way to "17.9": the browser cannot read it yet, so nothing changes */
    if (t.type === "number" && t.value === "" && t.validity?.badInput) return;
    state.data[t.name] = t.type === "number" ? (t.value === "" ? null : parseFloat(t.value)) : t.value;
    if (wrapFor(t.name)?.classList.contains("is-bad") || t.type === "number" || t.name === "email") checkOne(t.name);
    if (t.name === "profileName" && t.value) setMsg("profileName", "");
    if (t.type === "number") { syncBodySoon(); if (t.name === labelKey) ui.val.textContent = labelText(); }   /* weight too */
    saveDraftSoon();
  };

  const onChange = (e) => {
    const t = e.target;
    if (t.type === "checkbox") {
      state.data[t.name] = t.checked;
      if (t.name === "terms" && t.checked) setMsg("terms", "");
      saveDraftSoon();
      return;
    }
    if (t.type !== "radio") return;
    if (t.name === "unit") return switchUnit(t.value);
    state.data[t.name] = t.value;
    /* build shows best three-quarter, posture from the side */
    if (TIPS[t.name]) tip(...TIPS[t.name], t.name === "build" || t.name === "posture" ? t.name : null);
    if (["fit", "build", "posture"].includes(t.name)) syncBody();
    saveDraftSoon();
  };

  const onFocus = (e) => {
    const t = e.target;
    const f = BY_KEY[t.name];
    if (f) return tip(f.label, f.tip, f.key);
    if (t.name === "height") return tip(...TIPS.height, "height");
    if (t.name === "build" || t.name === "posture") return tip(...TIPS[t.name], t.name);
    if (TIPS[t.name] || TIPS[t.dataset.tip]) return tip(...(TIPS[t.name] || TIPS[t.dataset.tip]), null);
    if (t.name === "fit") return tip("Cut", "Women, Men or Unisex sets the pattern block we start from.", null);
  };

  const onClick = (e) => {
    const use = e.target.closest("[data-use-profile]");
    if (use) return useProfile(use.dataset.useProfile);
    const edit = e.target.closest("[data-edit]");
    if (edit) goTo(+edit.dataset.edit);
  };

  const switchUnit = (u) => {
    if (u === state.unit) return;
    const toIn = u === "in";
    [HEIGHT, ...ALL].forEach((f) => {
      const v = num(state.data[f.key]);
      if (v == null) return;
      state.data[f.key] = toIn ? Math.round((v / CM) * 10) / 10 : Math.round(v * CM * 2) / 2;
    });
    const w = num(state.data.weight);
    if (w != null) state.data.weight = Math.round((toIn ? w * LB : w / LB) * 10) / 10;
    state.unit = u;
    saveDraft();
    render();
  };

  /* a saved profile (from My Measurements) fills every step */
  const useProfile = (id) => {
    const p = savedProfiles().find((x) => x.id === id);
    if (!p) return;
    state = fromSaved(p, state);
    state.visited = [true, true, true, true, true];
    saveDraft();
    lastGood = {};
    syncBody();
    render();
    ui.saved.textContent = `Filled in from “${p.name}”.`;
  };
  const fromSaved = (p, base = fresh()) => {
    const s = { ...base, data: { ...base.data } };
    s.unit = p.unit === "cm" ? "cm" : "in";
    const n = (v) => (v === "" || v == null || !Number.isFinite(Number(v)) ? null : Number(v));
    s.data.profileName = p.name || "";
    s.data.profileId = p.id;
    ["fit", "build", "posture", "fitpref"].forEach((k) => { if (p[k]) s.data[k] = p[k]; });
    if (p.email) s.data.email = p.email;
    s.data.height = n(p.height);
    s.data.weight = n(p.weight);
    ALL.forEach((f) => { s.data[f.key] = n(p[f.key]); });
    s.data.notes = p.notes || "";
    return s;
  };

  /* ------------------------------------------------------------------------
     Progress saves itself (order mode): closing never loses anything
     ------------------------------------------------------------------------ */
  let draftTimer = 0;
  const saveDraft = () => {
    if (opts.mode !== "order" || !dialog.open) return;
    store.set(DRAFT, { unit: state.unit, step: state.step, visited: state.visited, done: state.done, data: { ...state.data, terms: false } });
    ui.saved.textContent = "Progress saved";
    clearTimeout(saveDraft.t);
    saveDraft.t = setTimeout(() => { if (ui.saved.textContent === "Progress saved") ui.saved.textContent = ""; }, 1800);
  };
  const saveDraftSoon = () => { clearTimeout(draftTimer); draftTimer = setTimeout(saveDraft, 400); };

  /* ------------------------------------------------------------------------
     Finish: the profile as the order and the account keep it
     ------------------------------------------------------------------------ */
  const exportProfile = () => {
    const d = state.data;
    const measurements = {};
    ALL.forEach((f) => { if (num(d[f.key]) != null) measurements[f.key] = d[f.key]; });
    return {
      profile_id: profileId(), profile_name: d.profileName || null, email: d.email || null,
      unit: state.unit, weight_unit: wLabel(), block: d.fit, height: num(d.height), weight: num(d.weight),
      build: d.build, posture: d.posture, fit_preference: d.fitpref, measurements, notes: d.notes || null,
      created_at: new Date().toISOString(),
    };
  };
  /* the shape My Measurements keeps (same keys as the account editor) */
  const toSaved = (id) => {
    const d = state.data;
    const s = (v) => (num(v) == null ? "" : String(v));
    const out = { id, name: d.profileName || "Untitled profile", fit: d.fit, unit: state.unit, height: s(d.height), weight: s(d.weight),
      build: d.build, posture: d.posture, fitpref: d.fitpref, email: d.email || "", notes: d.notes || "" };
    ALL.forEach((f) => { out[f.key] = s(d[f.key]); });
    return out;
  };
  const saveToAccount = () => {
    const list = store.get(PROFILES, []);
    const id = state.data.profileId && list.some((p) => p.id === state.data.profileId) ? state.data.profileId : String(Date.now());
    const i = list.findIndex((p) => p.id === id);
    if (i > -1) list[i] = toSaved(id); else list.push(toSaved(id));
    store.set(PROFILES, list);
    return id;
  };

  const finish = () => {
    const profile = exportProfile();
    if (opts.mode === "profile") {
      saveToAccount();
      dialog.close();
      opts.onComplete?.(profile);
      return;
    }
    if (state.data.saveProfile !== false) saveToAccount();
    clearTimeout(draftTimer);   /* nothing may write the draft back after this */
    store.drop(DRAFT);
    ui.next.disabled = true;
    ui.next.textContent = "Adding…";
    setTimeout(() => {
      ui.next.disabled = false;
      dialog.close();
      opts.onComplete?.(profile);
      state = fresh();
    }, reduceMotion ? 0 : 350);
  };

  /* ------------------------------------------------------------------------
     Open / close
     ------------------------------------------------------------------------ */
  const open = (o = {}) => {
    if (!dialog) build();
    opts = o;
    opener = o.opener || document.activeElement;
    if (o.mode === "profile") {
      state = o.profile ? fromSaved(o.profile) : fresh();
      if (o.profile) state.visited = [true, true, true, true, true];
    } else {
      const draft = store.get(DRAFT, null);
      state = fresh();
      if (draft && draft.data) {
        state.unit = draft.unit === "cm" ? "cm" : "in";
        state.step = Math.min(Math.max(0, draft.step | 0), STEPS.length - 1);
        state.visited = draft.visited || state.visited;
        state.done = draft.done || state.done;
        state.data = { ...state.data, ...draft.data };
      }
    }
    ui.saved.textContent = "";
    document.querySelectorAll("dialog[open]").forEach((d) => { if (d !== dialog && d.id !== "lookview" && d.id !== "consent") d.close(); });
    dialog.showModal();
    document.body.classList.add("is-locked");
    ensureBody();
    body?.resize();
    lastGood = {};
    syncBody();
    render(true);
  };
  const close = () => {
    if (opts.mode === "order") { clearTimeout(draftTimer); saveDraft(); }
    dialog.close();
  };
  const hasDraft = () => !!store.get(DRAFT, null);

  window.yltfMTO = { open, hasDraft, fields: ALL, labelFor: (k) => (BY_KEY[k] || {}).label || k };
})();
