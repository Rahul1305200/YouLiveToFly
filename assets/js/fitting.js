/* ==========================================================================
   Fitting room (/fitting-room/)
   Choose a piece from the rack, add a photo (camera or upload), try it on.
   The preview is made on this device by assets/fitting/fit.mjs (MediaPipe
   pose and clothing masks, loaded only when first needed); the photo never
   leaves the browser. ?product=<slug> brings a piece along.
   An AI engine can replace `engine.fit` later with the same inputs:
   the photo (Blob), the piece image URL, its kind and its id.
   ========================================================================== */
(() => {
  const root = document.querySelector("[data-fit]");
  if (!root) return;

  const $ = (s, el = root) => el.querySelector(s);
  const $$ = (s, el = root) => [...el.querySelectorAll(s)];
  const money = (n) => "$" + Number(n).toLocaleString("en-US", { maximumFractionDigits: 0 });
  const KIND_NAME = { tops: "Top", bottoms: "Bottoms", "one-pieces": "Dress or set" };
  const ADVICE = {
    tops: "Stand facing the camera in good light, with your shoulders and waist in the photo.",
    bottoms: "Take a full-length photo, facing the camera, with your hips, knees and feet in the photo.",
    "one-pieces": "Take a full-length photo, facing the camera, from your shoulders to your knees or feet.",
  };

  /* the engine: on this device, loaded on first use */
  const engine = {
    mod: null,
    async fit(photo, piece) {
      if (!this.mod) this.mod = await import(new URL("assets/fitting/fit.mjs", document.baseURI).href);
      return this.mod.fit(photo, new URL(piece.img, document.baseURI).href, piece.kind, String(piece.id));
    },
  };

  /* elements */
  const stage = $("[data-mirror-stage]");
  const pieceImg = $("[data-mirror-piece]");
  const photoImg = $("[data-mirror-photo]");
  const resultImg = $("[data-mirror-result]");
  const video = $("[data-mirror-video]");
  const hint = $("[data-mirror-hint]");
  const busy = $("[data-mirror-busy]");
  const busyText = $("[data-mirror-busy-text]");
  const cam = $("[data-mirror-cam]");
  const compare = $("[data-mirror-compare]");
  const status = $("[data-mirror-status]");
  const goBtn = $("[data-fit-go]");
  const after = $("[data-fit-after]");
  const rack = $("[data-rack]");

  const state = { pieces: [], piece: null, photo: null, photoUrl: null, result: null, stream: null, facing: "user", busy: false };

  const setStage = (s) => { stage.dataset.state = s; };
  const say = (msg, error = false) => { status.textContent = msg || ""; status.classList.toggle("is-error", error); };
  const ready = () => { goBtn.disabled = !(state.piece && state.photo) || state.busy; };

  const show = (what) => {
    pieceImg.hidden = what !== "piece";
    photoImg.hidden = what !== "photo";
    resultImg.hidden = what !== "result";
    video.hidden = what !== "camera";
    cam.hidden = what !== "camera";
    compare.hidden = what !== "result";
    setStage(what);
  };

  /* The piece --------------------------------------------------------------- */
  const choose = (piece, { scroll = false } = {}) => {
    state.piece = piece;
    state.result = null;
    after.hidden = true;
    $("[data-fit-piece]").href = piece.url;
    $("[data-fit-piece-img]").src = piece.img;
    $("[data-fit-piece-name]").textContent = piece.title;
    $("[data-fit-piece-price]").textContent = money(piece.price);
    $("[data-fit-piece-kind]").textContent = KIND_NAME[piece.kind] || "";
    $("[data-fit-advice]").textContent = ADVICE[piece.kind] || ADVICE.tops;
    $("[data-fit-buy]").href = piece.url;
    pieceImg.src = piece.img;
    pieceImg.alt = piece.title;
    $$(".rack__btn").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.slug === piece.slug)));
    if (!state.stream) show(state.photo ? "photo" : "piece");
    say(state.photo ? `Ready to try on ${piece.title}.` : "");
    ready();
    const url = new URL(location.href);
    url.searchParams.set("product", piece.slug);
    history.replaceState(null, "", url);
    if (scroll) root.querySelector(".fit__room").scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const renderRack = () => {
    rack.innerHTML = state.pieces.map((p) => `
      <li class="rack__item" data-kind="${p.kind}">
        <button class="rack__btn" type="button" aria-pressed="false" data-slug="${p.slug}">
          <span class="rack__figure"><img src="${p.img}" width="700" height="875" alt="" loading="lazy" decoding="async"></span>
          <span class="rack__name">${p.title.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]))}</span>
          <span class="rack__price">${money(p.price)}</span>
        </button>
      </li>`).join("");
  };
  rack.addEventListener("click", (e) => {
    const b = e.target.closest(".rack__btn");
    if (!b) return;
    const piece = state.pieces.find((p) => p.slug === b.dataset.slug);
    if (piece) choose(piece, { scroll: true });
  });
  $$("[data-rack-filter]").forEach((f) => f.addEventListener("click", () => {
    $$("[data-rack-filter]").forEach((x) => x.setAttribute("aria-pressed", String(x === f)));
    const k = f.dataset.rackFilter;
    $$(".rack__item").forEach((li) => { li.hidden = k !== "all" && li.dataset.kind !== k; });
  }));

  /* Your photo ---------------------------------------------------------------- */
  const usePhoto = (blob) => {
    if (state.photoUrl) URL.revokeObjectURL(state.photoUrl);
    state.photo = blob;
    state.photoUrl = URL.createObjectURL(blob);
    state.result = null;
    after.hidden = true;
    photoImg.src = state.photoUrl;
    show("photo");
    say(state.piece ? `Ready to try on ${state.piece.title}.` : "Choose a piece from the rack.");
    ready();
  };

  $("[data-fit-file]").addEventListener("change", (e) => {
    const f = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!f) return;
    if (!/^image\//.test(f.type)) { say("Please choose a photo (JPEG, PNG or HEIC).", true); return; }
    stopCamera();
    usePhoto(f);
  });

  const stopCamera = () => {
    if (state.stream) state.stream.getTracks().forEach((t) => t.stop());
    state.stream = null;
    video.srcObject = null;
  };
  const startCamera = async () => {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      say("This browser cannot use the camera here. Upload a photo instead.", true);
      return;
    }
    try {
      stopCamera();
      state.stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: state.facing, width: { ideal: 1280 }, height: { ideal: 1600 } }, audio: false,
      });
      video.srcObject = state.stream;
      video.classList.toggle("is-front", state.facing === "user");
      await video.play();
      show("camera");
      say("Step back until your shoulders and waist are in the frame, then take the photo.");
      $("[data-cam-shoot]").focus({ preventScroll: true });
    } catch (err) {
      stopCamera();
      show(state.photo ? "photo" : "piece");
      say(err && err.name === "NotAllowedError"
        ? "Camera access was not allowed. Allow it in your browser, or upload a photo instead."
        : "The camera could not start. Upload a photo instead.", true);
    }
  };
  $("[data-fit-camera]").addEventListener("click", startCamera);
  $("[data-cam-close]").addEventListener("click", () => { stopCamera(); show(state.photo ? "photo" : "piece"); say(""); });
  $("[data-cam-flip]").addEventListener("click", () => { state.facing = state.facing === "user" ? "environment" : "user"; startCamera(); });
  $("[data-cam-shoot]").addEventListener("click", () => {
    if (!video.videoWidth) return;
    const c = document.createElement("canvas");
    c.width = video.videoWidth;
    c.height = video.videoHeight;
    const ctx = c.getContext("2d");
    if (state.facing === "user") { ctx.translate(c.width, 0); ctx.scale(-1, 1); }   /* keep what the mirror showed */
    ctx.drawImage(video, 0, 0);
    stopCamera();   /* the camera is released as soon as the photo is taken */
    c.toBlob((b) => { if (b) usePhoto(b); }, "image/jpeg", 0.92);
  });

  /* Try it on ----------------------------------------------------------------- */
  goBtn.addEventListener("click", async () => {
    if (!state.piece || !state.photo || state.busy) return;
    state.busy = true;
    ready();
    busy.hidden = false;
    busyText.textContent = engine.mod ? "Fitting the piece" : "Preparing the fitting room";
    say("");
    try {
      const t = setTimeout(() => { busyText.textContent = "Fitting the piece"; }, 1800);
      const url = await engine.fit(state.photo, state.piece);
      clearTimeout(t);
      state.result = url;
      resultImg.src = url;
      resultImg.alt = `You wearing the ${state.piece.title}`;
      show("result");
      after.hidden = false;
      say(`${state.piece.title} on you. Hold the button on the picture to compare with your photo.`);
    } catch (err) {
      show("photo");
      say((err && err.message) || "This piece could not be fitted to this photo. Try another photo.", true);
    } finally {
      busy.hidden = true;
      state.busy = false;
      ready();
    }
  });

  /* compare: hold to see your own photo */
  const comparing = (on) => {
    if (stage.dataset.state !== "result") return;
    stage.classList.toggle("is-comparing", on);
    photoImg.hidden = !on;
    compare.setAttribute("aria-pressed", String(on));
    compare.textContent = on ? "Your photo" : "Hold to see your photo";
  };
  compare.addEventListener("pointerdown", (e) => { e.preventDefault(); comparing(true); });
  ["pointerup", "pointerleave", "pointercancel"].forEach((ev) => compare.addEventListener(ev, () => comparing(false)));
  compare.addEventListener("keydown", (e) => { if (e.key === " " || e.key === "Enter") { e.preventDefault(); comparing(true); } });
  compare.addEventListener("keyup", () => comparing(false));

  $("[data-fit-save]").addEventListener("click", () => {
    if (!state.result) return;
    const a = document.createElement("a");
    a.href = state.result;
    a.download = `you-live-to-fly-${state.piece.slug}.jpg`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  });

  window.addEventListener("pagehide", stopCamera);

  /* Load the rack ------------------------------------------------------------ */
  Promise.all([
    fetch("assets/data/products.json?v=8740c359").then((r) => r.json()),
    fetch("assets/data/fit-kinds.json?v=f5bdbef9").then((r) => r.json()),
  ]).then(([products, kinds]) => {
    state.pieces = products
      .filter((p) => kinds[String(p.id)] && p.images && p.images[0])
      .map((p) => ({ id: p.id, slug: p.slug, title: p.title, price: p.price, url: p.url,
        img: p.images[0].thumb || p.images[0].file, kind: kinds[String(p.id)] }));
    renderRack();
    const want = new URLSearchParams(location.search).get("product");
    choose(state.pieces.find((p) => p.slug === want) || state.pieces.find((p) => p.kind === "tops") || state.pieces[0]);
  }).catch(() => say("The rack could not be loaded. Please reload the page.", true));
})();
