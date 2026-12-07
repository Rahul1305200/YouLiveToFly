/* You Live to Fly — bag, checkout and order received.
   Prototype: reads the bag kept by site.js (window.yltfCart). In the theme
   these pages are rendered by WooCommerce and this file only adds the
   field validation, payment switch and summary toggle. */
(() => {
  const page = document.body.dataset.page;
  const cart = window.yltfCart;
  const money = (n) => "$" + Number(n).toLocaleString("en-US", { maximumFractionDigits: 0 });
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const sum = (items) => items.reduce((s, i) => s + i.price * i.qty, 0);
  /* Custom Design Orders: a 50% deposit is due now, the balance later */
  const balance = (items) => items.reduce((s, i) => s + (i.custom ? i.price * i.qty - Math.round((i.price * i.qty) / 2) : 0), 0);
  const dueToday = (items) => sum(items) - balance(items);
  const meta = (i, cls) => (i.custom
    ? `<span class="${cls}">Custom Design Order</span><span class="${cls}">Profile: ${esc(i.custom.name || "")}</span>`
    : i.size ? `<span class="${cls}">Size ${esc(i.size)}</span>` : "");
  const showDeposit = (items, prefix) => {
    const bal = balance(items);
    document.querySelectorAll(`[data-${prefix}-deposit]`).forEach((row) => { row.hidden = bal === 0; });
    const due = document.querySelector(`[data-${prefix}-due]`);
    const rest = document.querySelector(`[data-${prefix}-balance]`);
    if (due) due.textContent = money(dueToday(items));
    if (rest) rest.textContent = money(bal);
  };
  const count = (items) => items.reduce((n, i) => n + i.qty, 0);

  const summaryItem = (i) => `
    <li class="summary-item">
      <span class="summary-item__figure"><img src="${esc(i.image)}" width="700" height="875" alt=""><span class="summary-item__qty" aria-label="Quantity ${i.qty}">${i.qty}</span></span>
      <span>${esc(i.title)}${meta(i, "summary-item__meta")}</span>
      <span class="summary-item__price">${money(i.price * i.qty)}</span>
    </li>`;

  /* Bag page ---------------------------------------------------------------- */
  if (page === "cart" && cart) {
    const full = document.querySelector("[data-bag-full]");
    const empty = document.querySelector("[data-bag-empty]");
    const list = document.querySelector("[data-bag-list]");
    cart.on((items) => {
      const n = count(items);
      document.querySelector("[data-bag-count]").textContent = n ? `(${n})` : "";
      full.hidden = n === 0;
      empty.hidden = n > 0;
      document.querySelector("[data-bag-subtotal]").textContent = money(sum(items));
      document.querySelector("[data-bag-total]").textContent = money(sum(items));
      showDeposit(items, "bag");
      list.innerHTML = items.map((i) => `
        <li class="bag-item" data-key="${esc(i.key)}">
          <a class="bag-item__figure" href="${esc(i.url)}"><img src="${esc(i.image)}" width="700" height="875" alt=""></a>
          <div class="bag-item__info">
            <a class="bag-item__name" href="${esc(i.url)}">${esc(i.title)}</a>
            ${meta(i, "bag-item__meta")}
            ${i.custom ? "" : `<span class="bag-item__meta">${money(i.price)} each</span>
            <div class="qty" role="group" aria-label="Quantity for ${esc(i.title)}">
              <button type="button" data-step="-1" aria-label="One less">&minus;</button>
              <output aria-live="polite">${i.qty}</output>
              <button type="button" data-step="1" aria-label="One more">+</button>
            </div>`}
          </div>
          <div class="bag-item__side">
            <span>${money(i.price * i.qty)}</span>
            <button class="cart-item__remove" type="button" data-remove>Remove</button>
          </div>
        </li>`).join("");
    });
    list.addEventListener("click", (e) => {
      const row = e.target.closest("[data-key]");
      if (!row) return;
      const item = cart.items().find((i) => i.key === row.dataset.key);
      if (!item) return;
      const step = e.target.closest("[data-step]");
      if (step) cart.setQty(item.key, item.qty + Number(step.dataset.step));
      if (e.target.closest("[data-remove]")) {
        row.classList.add("is-leaving");
        setTimeout(() => cart.setQty(item.key, 0), 240);
      }
    });
  }

  /* Checkout ----------------------------------------------------------------- */
  if (page === "checkout" && cart) {
    const form = document.querySelector("[data-checkout-form]");
    const errorBox = document.querySelector("[data-checkout-error]");
    const placeBtn = document.querySelector("[data-place-order]");

    /* PayPal finishes on PayPal, so the button says where it goes */
    let total = "";
    const label = () => {
      const paypal = form.querySelector("[data-pay]:checked")?.value === "paypal";
      placeBtn.textContent = paypal ? "Continue to PayPal" : total ? `Place order · ${total}` : "Place order";
    };

    cart.on((items) => {
      total = items.length ? money(dueToday(items)) : "";   /* what is paid now */
      document.querySelector("[data-co-list]").innerHTML = items.length
        ? items.map(summaryItem).join("")
        : `<li class="summary-item"><span></span><span>Your bag is empty.</span><span></span></li>`;
      const shown = money(sum(items));
      document.querySelector("[data-co-subtotal]").textContent = shown;
      document.querySelector("[data-co-total]").textContent = shown;
      document.querySelector("[data-co-total-top]").textContent = shown;
      showDeposit(items, "co");
      label();
    });

    /* summary starts folded on phones, open on desktop */
    const toggle = document.querySelector("[data-summary-toggle]");
    if (toggle && window.matchMedia("(max-width: 63.99rem)").matches) toggle.open = false;

    /* payment method panels */
    form.querySelectorAll("[data-pay]").forEach((radio) => radio.addEventListener("change", () => {
      form.querySelectorAll("[data-pay-panel]").forEach((p) => { p.hidden = p.dataset.payPanel !== radio.value; });
      label();
    }));

    /* light input formatting for card fields (Stripe's own fields replace these in the theme) */
    const cardNumber = form.querySelector("#card-number");
    cardNumber?.addEventListener("input", () => {
      cardNumber.value = cardNumber.value.replace(/\D/g, "").slice(0, 19).replace(/(\d{4})(?=\d)/g, "$1 ");
    });
    const expiry = form.querySelector("#card-expiry");
    expiry?.addEventListener("input", () => {
      const d = expiry.value.replace(/\D/g, "").slice(0, 4);
      expiry.value = d.length > 2 ? `${d.slice(0, 2)} / ${d.slice(2)}` : d;
    });

    /* coupon: checked by the store */
    document.querySelector("[data-coupon]")?.addEventListener("click", () => {
      const code = document.getElementById("coupon").value.trim();
      document.querySelector("[data-coupon-msg]").textContent = code
        ? "Coupon codes are checked by the store when you place your order."
        : "Please enter a coupon code.";
    });

    /* validation: errors appear on blur and on submit, next to the field */
    const rules = {
      email: (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) || "Please enter a valid email address.",
      phone: (v) => v.replace(/\D/g, "").length >= 10 || "Please enter a phone number with area code.",
      "first-name": (v) => !!v || "Please enter your first name.",
      "last-name": (v) => !!v || "Please enter your last name.",
      "address-1": (v) => !!v || "Please enter your street address.",
      city: (v) => !!v || "Please enter your town or city.",
      state: (v) => !!v || "Please choose a state.",
      postcode: (v) => /^\d{5}(-\d{4})?$/.test(v) || "Please enter a 5-digit ZIP code.",
      "card-number": (v) => v.replace(/\D/g, "").length >= 13 || "Please enter your card number.",
      "card-expiry": (v) => /^\d{2} \/ \d{2}$/.test(v) || "Please enter the expiry date as MM / YY.",
      "card-cvc": (v) => /^\d{3,4}$/.test(v) || "Please enter the 3 or 4 digit code.",
    };
    const usesCard = () => form.querySelector("[data-pay]:checked")?.value === "card";
    const check = (id) => {
      if (id.startsWith("card-") && !usesCard()) return true;
      const input = document.getElementById(id);
      const result = rules[id](input.value.trim());
      const msg = document.getElementById(`${id}-error`);
      const ok = result === true;
      msg.hidden = ok;
      msg.textContent = ok ? "" : result;
      if (id === "state") {
        input.closest("[data-dropdown]").classList.toggle("is-invalid", !ok);
      } else {
        input.toggleAttribute("aria-invalid", !ok);
        if (!ok) input.setAttribute("aria-invalid", "true");
      }
      return ok;
    };
    Object.keys(rules).forEach((id) => {
      const input = document.getElementById(id);
      if (!input) return;
      const ev = id === "state" ? "change" : "blur";
      input.addEventListener(ev, () => { if (input.value || input.hasAttribute("aria-invalid") || id === "state") check(id); });
      input.addEventListener("input", () => { if (input.getAttribute("aria-invalid") === "true") check(id); });
    });

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const items = cart.items();
      if (!items.length) {
        errorBox.hidden = false;
        errorBox.textContent = "Your bag is empty. Add a piece before placing an order.";
        errorBox.scrollIntoView({ behavior: "smooth", block: "center" });
        return;
      }
      const failed = Object.keys(rules).filter((id) => !check(id));
      if (failed.length) {
        errorBox.hidden = false;
        errorBox.textContent = failed.length === 1
          ? "Please check the highlighted field."
          : `Please check the ${failed.length} highlighted fields.`;
        const first = document.getElementById(failed[0]);
        const target = failed[0] === "state" ? first.closest("[data-dropdown]").querySelector("button") : first;
        target.scrollIntoView({ behavior: "smooth", block: "center" });
        target.focus({ preventScroll: true });
        return;
      }
      errorBox.hidden = true;
      placeBtn.disabled = true;
      placeBtn.textContent = "Placing order…";
      const order = {
        number: String(Math.floor(10000 + Math.random() * 89999)),
        date: new Date().toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" }),
        email: document.getElementById("email").value.trim(),
        payment: usesCard() ? "Credit Card Payment" : "PayPal",
        items,
        total: sum(items),
        paid: dueToday(items),
        balance: balance(items),
      };
      try {
        sessionStorage.setItem("yltf-order", JSON.stringify(order));
        /* the account's order history and saved address (prototype) */
        const v = (id) => document.getElementById(id).value.trim();
        const history = JSON.parse(localStorage.getItem("yltf-orders") || "[]");
        history.unshift({ ...order, status: "Processing" });
        localStorage.setItem("yltf-orders", JSON.stringify(history));
        localStorage.setItem("yltf-address", JSON.stringify({ first_name: v("first-name"), last_name: v("last-name"),
          address_1: v("address-1"), address_2: v("address-2"), city: v("city"), state: v("state"), postcode: v("postcode"), phone: v("phone") }));
      } catch (err) { /* storage unavailable */ }
      cart.clear();
      setTimeout(() => { location.href = "/YouLiveToFly/checkout-2/order-received/"; }, 600);
    });
  }

  /* Order received ------------------------------------------------------------ */
  if (page === "received") {
    let order = null;
    try { order = JSON.parse(sessionStorage.getItem("yltf-order") || "null"); } catch (err) { order = null; }
    const body = document.querySelector("[data-received-body]");
    const none = document.querySelector("[data-received-none]");
    if (!order) {
      none.hidden = false;
      document.querySelector("[data-received-title]").textContent = "Order received";
      return;
    }
    body.hidden = false;
    const set = (sel, v) => { document.querySelector(sel).textContent = v; };
    set("[data-r-number]", order.number);
    set("[data-r-date]", order.date);
    set("[data-r-email]", order.email);
    set("[data-r-total]", money(order.total));
    set("[data-r-total-2]", money(order.total));
    set("[data-r-payment]", order.payment);
    if (order.balance) {
      document.querySelectorAll("[data-r-deposit]").forEach((row) => { row.hidden = false; });
      set("[data-r-due]", money(order.paid));
      set("[data-r-balance]", money(order.balance));
    }
    document.querySelector("[data-r-list]").innerHTML = order.items.map(summaryItem).join("");
  }
})();
