/* Shipping calculator preview: the plugin's rules (outfit packing, pricing order, ship dates,
   backup prices, PO Box rule, Cheapest / Fastest tags) run in the browser with sample prices. */
(function () {
  var root = document.querySelector('[data-sd]');
  if (!root) { return; }

  var $ = function (s) { return root.querySelector(s); };
  var money = function (n) { return n === 0 ? 'Free' : '$' + n.toFixed(2); };
  var usd = function (n) { return '$' + n.toFixed(2); };
  var addrForm = $('[data-sd-addr]');
  var setForm = $('[data-sd-set]');
  var bagEl = $('[data-sd-bag]');
  var pickEl = $('[data-sd-pick]');
  var optsEl = $('[data-sd-options]');
  var alertEl = $('[data-sd-alert]');
  var statusEl = $('[data-sd-status]');

  var ORIGIN = '95136';                 // ship-from ZIP (San Jose)
  var OUTFIT_LB = 1;                    // default folded outfit weight
  var FEDEX_BOX_TARE = 14.5 / 16;       // FedEx Large Box, empty
  var CUTOFF = 15;                      // last drop-off, 3 pm Pacific
  var SERVICES = [
    { id: 'USPS_PRIORITY', carrier: 'usps', name: 'USPS Priority Mail', base: 0, days: 2 },
    { id: 'FEDEX_2DAY', carrier: 'fedex', name: 'FedEx 2Day', base: 24, days: 2 },
    { id: 'FEDEX_2DAY_AM', carrier: 'fedex', name: 'FedEx 2Day A.M.', base: 29, days: 2 },
    { id: 'FEDEX_STANDARD_OVERNIGHT', carrier: 'fedex', name: 'FedEx Standard Overnight', base: 45, days: 1 },
    { id: 'FEDEX_PRIORITY_OVERNIGHT', carrier: 'fedex', name: 'FedEx Priority Overnight', base: 55, days: 1 },
    { id: 'FEDEX_FIRST_OVERNIGHT', carrier: 'fedex', name: 'FedEx First Overnight', base: 85, days: 1 },
    { id: 'UPS_GROUND', carrier: 'ups', name: 'UPS Ground', base: 10, days: 5 },
    { id: 'UPS_2ND_DAY_AIR', carrier: 'ups', name: 'UPS 2nd Day Air', base: 26, days: 2 }
  ];
  var NAMES = { usps: 'USPS', fedex: 'FedEx', ups: 'UPS' };

  var bag = [];
  var products = [];
  var chosen = 'USPS_PRIORITY';
  var bump = 0;           // "price goes up before payment"
  var lastOptions = [];

  /* ---------- dates: today or next business day after the cutoff; Sundays and holidays skipped ---------- */
  function pacificNow() {
    var p = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', hour12: false })
      .formatToParts(new Date()).reduce(function (o, x) { o[x.type] = x.value; return o; }, {});
    return { date: new Date(+p.year, +p.month - 1, +p.day), hour: +p.hour % 24 };
  }
  function holidays(y) {
    var nth = function (n, dow, m) {
      if (n > 0) { var d = new Date(y, m, 1); while (d.getDay() !== dow) { d.setDate(d.getDate() + 1); } d.setDate(d.getDate() + 7 * (n - 1)); return d; }
      var e = new Date(y, m + 1, 0); while (e.getDay() !== dow) { e.setDate(e.getDate() - 1); } return e;
    };
    var fixed = function (m, d) { var x = new Date(y, m, d); if (x.getDay() === 6) { x.setDate(d - 1); } if (x.getDay() === 0) { x.setDate(d + 1); } return x; };
    return [fixed(0, 1), nth(3, 1, 0), nth(3, 1, 1), nth(-1, 1, 4), fixed(5, 19), fixed(6, 4), nth(1, 1, 8), nth(2, 1, 9), fixed(10, 11), nth(4, 4, 10), fixed(11, 25)]
      .map(function (d) { return d.toDateString(); });
  }
  function businessDay(d) { return d.getDay() !== 0 && holidays(d.getFullYear()).indexOf(d.toDateString()) === -1; }
  function shipDate() {
    var now = pacificNow(), d = new Date(now.date);
    if (now.hour >= CUTOFF) { d.setDate(d.getDate() + 1); }
    while (!businessDay(d)) { d.setDate(d.getDate() + 1); }
    return d;
  }
  function addDays(d, n) { var x = new Date(d); while (n > 0) { x.setDate(x.getDate() + 1); if (businessDay(x)) { n--; } } return x; }
  var fmtDate = function (d) { return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }); };

  /* ---------- sample prices (stand-ins until the carrier accounts are connected) ---------- */
  function zone(to) { return Math.max(1, Math.min(8, 1 + Math.floor(Math.abs(+ORIGIN.slice(0, 3) - +to.slice(0, 3)) / 100))); }
  function carrierPrice(s, boxes, zip, set) {
    var z = zone(zip), total = 0, i;
    if (s.carrier === 'usps') {
      for (i = 0; i < boxes; i++) { total += set.box === 'flat' ? 19.30 : 8 + Math.ceil(OUTFIT_LB) * 1.10 + z * 0.85; }
    } else if (s.carrier === 'fedex') {
      var lb = OUTFIT_LB + FEDEX_BOX_TARE;
      for (i = 0; i < boxes; i++) { total += (set.fedex_rate === 'onerate' ? s.base + z : s.base + lb * 1.5 + z * 2) * 0.8; }
    } else {
      for (i = 0; i < boxes; i++) { total += (s.base + OUTFIT_LB * 1.4 + z * 1.8) * 0.85; }
      if (set.home) { total += 5 * 0.85; }
    }
    return Math.round((total + bump) * 100) / 100;
  }

  /* ---------- pricing rules, in the plugin's order ---------- */
  function applyRules(carrier, price, set, subtotal) {
    var steps = [['Carrier price', price, price]];
    if (set.handling > 0) { price += set.handling; steps.push(['Handling per order', set.handling, price]); }
    if (set.markup > 0) { var m = price * set.markup / 100; price += m; steps.push(['Markup ' + set.markup + '%', m, price]); }
    if (carrier === 'usps' && set.free_on && subtotal >= set.free_from) { steps.push(['Free shipping over ' + usd(set.free_from), -price, 0]); price = 0; }
    price = Math.round(price * 100) / 100;
    if (set.charm && price > 0) {
      var whole = Math.floor(price), c = price <= whole + 0.49 ? whole + 0.49 : whole + 0.99;
      if (c !== price) { steps.push(['Rounded to .49 / .99', c - price, c]); price = Math.round(c * 100) / 100; }
    }
    return { price: price, steps: steps };
  }

  function settings() {
    var f = setForm.elements, n = function (k) { return Math.max(0, parseFloat(f[k].value) || 0); };
    return {
      usps: f.usps.checked, fedex: f.fedex.checked, ups: f.ups.checked,
      box: f.box.value, fedex_rate: f.fedex_rate.value,
      handling: n('handling'), markup: n('markup'), free_from: n('free_from'), free_on: f.free_on.checked, charm: f.charm.checked,
      backup_std: n('backup_std'), backup_exp: n('backup_exp'),
      fedex_down: f.fedex_down.checked, all_down: f.all_down.checked, rise: f.rise.checked,
      home: addrForm.elements.home.checked
    };
  }

  /* ---------- the quote ---------- */
  function quote() {
    var set = settings();
    var zip = addrForm.elements.zip.value.replace(/\D/g, '');
    var street = addrForm.elements.street.value;
    var boxes = bag.reduce(function (n, i) { return n + i.qty; }, 0);
    var subtotal = bag.reduce(function (n, i) { return n + i.qty * i.price; }, 0);
    var notes = [];
    var zipOk = /^\d{5}(\d{4})?$/.test(zip);
    addrForm.elements.zip.setAttribute('aria-invalid', zipOk ? 'false' : 'true');
    $('[data-sd-zip-error]').hidden = zipOk;
    $('[data-sd-subtotal]').textContent = usd(subtotal);
    if (!boxes) { return { options: [], notes: ['Your bag is empty.'], subtotal: subtotal }; }
    if (!zipOk) { return { options: [], notes: [], subtotal: subtotal }; }
    zip = zip.slice(0, 5);

    var poBox = /\b(p\.?\s*o\.?\s*box|post\s*office\s*box)\b/i.test(street);
    if (poBox) { notes.push('PO Box address: only USPS can deliver here.'); }
    var ship = shipDate();
    var options = [];
    ['usps', 'fedex', 'ups'].forEach(function (c) {
      if (!set[c] || (poBox && c !== 'usps')) { return; }
      if (set.all_down || (c === 'fedex' && set.fedex_down)) { notes.push(NAMES[c] + ' did not answer, so its options are hidden.'); return; }
      SERVICES.filter(function (s) { return s.carrier === c; }).forEach(function (s) {
        var cp = carrierPrice(s, boxes, zip, set);
        var r = applyRules(c, cp, set, subtotal);
        options.push({ id: s.id, carrier: c, name: s.name, carrierPrice: cp, price: r.price, steps: r.steps, arrives: addDays(ship, s.days), source: 'live', boxes: boxes, tags: [] });
      });
    });
    if (!options.length) {
      if (set.all_down) { notes.push('Backup prices are shown, so checkout still works.'); }
      else if (!set.usps && !set.fedex && !set.ups) { notes.push('No carrier is switched on, so backup prices are shown.'); }
      [['BACKUP_STD', 'Standard Shipping', set.backup_std], ['BACKUP_EXP', 'Express Shipping', set.backup_exp]].forEach(function (b) {
        var r = applyRules('backup', b[2], set, subtotal);
        options.push({ id: b[0], carrier: 'backup', name: b[1], carrierPrice: b[2], price: r.price, steps: r.steps, arrives: null, source: 'backup', boxes: boxes, tags: [] });
      });
    }
    options.sort(function (a, b) { return a.price - b.price; });
    if (options.length > 1) {
      options[0].tags.push('Cheapest');
      var dated = options.filter(function (o) { return o.arrives; }).sort(function (a, b) { return a.arrives - b.arrives || a.price - b.price; });
      if (dated.length) { dated[0].tags.push('Fastest'); }
    }
    return { options: options, notes: notes, subtotal: subtotal, ship: ship };
  }

  /* ---------- render ---------- */
  function render(keepAlert) {
    var q = quote();
    lastOptions = q.options;
    if (!keepAlert) { alertEl.hidden = true; }
    statusEl.textContent = q.notes.join(' ');
    if (!q.options.some(function (o) { return o.id === chosen; })) {
      var pref = q.options.filter(function (o) { return o.id === 'USPS_PRIORITY'; })[0];
      chosen = (pref || q.options[0] || {}).id || '';
    }
    optsEl.innerHTML = '';
    q.options.forEach(function (o) {
      var label = document.createElement('label');
      label.className = 'choice';
      var meta = o.arrives ? 'Arrives ' + fmtDate(o.arrives) : 'Backup price, no delivery date';
      if (o.boxes > 1 && o.source === 'live') { meta += ' · ' + o.boxes + ' boxes'; }
      var rows = o.steps.map(function (s) {
        return '<tr><th scope="row">' + s[0] + '</th><td>' + (s[1] < 0 ? '−' : '+') + usd(Math.abs(s[1])) + '</td><td>' + usd(s[2]) + '</td></tr>';
      }).join('');
      label.innerHTML =
        '<input type="radio" name="sd-ship" value="' + o.id + '"' + (o.id === chosen ? ' checked' : '') + '>' +
        '<span class="choice__dot" aria-hidden="true"></span>' +
        '<span class="sd-opt__name">' + o.name + o.tags.map(function (t) { return '<span class="sd-tag">' + t + '</span>'; }).join('') + '</span>' +
        '<span class="sd-opt__price">' + money(o.price) + '</span>' +
        '<span class="sd-opt__meta">' + meta + '</span>' +
        '<details class="sd-how"><summary>How this price was made</summary><table><tbody>' + rows + '</tbody></table></details>';
      optsEl.appendChild(label);
    });
    var sel = q.options.filter(function (o) { return o.id === chosen; })[0];
    $('[data-sd-ship]').textContent = sel ? money(sel.price) : '—';
    $('[data-sd-total]').textContent = sel ? usd(q.subtotal + sel.price) : '—';
    $('[data-sd-place]').disabled = !sel;
  }

  function renderBag() {
    bagEl.innerHTML = '';
    if (!bag.length) { bagEl.innerHTML = '<li class="sd-empty">Your bag is empty. Add a piece below.</li>'; }
    bag.forEach(function (i, n) {
      var li = document.createElement('li');
      li.className = 'sd-item';
      li.innerHTML = '<img class="sd-item__img" src="' + i.thumb + '" alt="" width="72" height="90" loading="lazy">' +
        '<div><p class="sd-item__name">' + i.title + '</p><p class="sd-item__price">' + usd(i.price) + ' · 1 outfit per box</p></div>' +
        '<div class="sd-qty" role="group" aria-label="Quantity of ' + i.title + '">' +
        '<button type="button" data-qty="-1" data-i="' + n + '" aria-label="One less">−</button><output aria-live="polite">' + i.qty + '</output>' +
        '<button type="button" data-qty="1" data-i="' + n + '" aria-label="One more">+</button></div>';
      bagEl.appendChild(li);
    });
    render();
  }

  function add(p) {
    var hit = bag.filter(function (i) { return i.slug === p.slug; })[0];
    if (hit) { hit.qty++; } else { bag.push({ slug: p.slug, title: p.title, price: p.price, thumb: p.images[0].thumb, qty: 1 }); }
    renderBag();
  }

  /* ---------- events ---------- */
  bagEl.addEventListener('click', function (e) {
    var b = e.target.closest('[data-qty]');
    if (!b) { return; }
    var i = bag[+b.dataset.i];
    i.qty += +b.dataset.qty;
    if (i.qty <= 0) { bag.splice(+b.dataset.i, 1); }
    renderBag();
  });
  pickEl.addEventListener('click', function (e) {
    var b = e.target.closest('[data-slug]');
    if (b) { add(products.filter(function (p) { return p.slug === b.dataset.slug; })[0]); }
  });
  optsEl.addEventListener('change', function (e) { if (e.target.name === 'sd-ship') { chosen = e.target.value; render(true); } });
  addrForm.addEventListener('input', function () { render(); });
  addrForm.addEventListener('change', function () { render(); });
  addrForm.addEventListener('submit', function (e) { e.preventDefault(); });
  setForm.addEventListener('input', function () { bump = 0; render(); });
  setForm.addEventListener('change', function () { bump = 0; render(); });
  setForm.addEventListener('reset', function () { setTimeout(function () { bump = 0; render(); }, 0); });

  $('[data-sd-place]').addEventListener('click', function () {
    var sel = lastOptions.filter(function (o) { return o.id === chosen; })[0];
    if (!sel) { return; }
    if (settings().rise && !bump && sel.source === 'live') {
      bump = 5;
      render(true);
      var now = lastOptions.filter(function (o) { return o.id === chosen; })[0];
      alertEl.textContent = 'Shipping price updated: ' + sel.name + ' is now ' + money(now.price) + '. Please review and place your order again.';
    } else {
      alertEl.textContent = 'Order placed with ' + sel.name + ' at ' + money(sel.price) + '. This is a preview, so nothing was charged.';
    }
    alertEl.hidden = false;
  });

  /* tabs (phone and tablet) */
  var tabs = root.querySelectorAll('[data-sd-tab]');
  function showTab(name) {
    tabs.forEach(function (t) { var on = t.dataset.sdTab === name; t.setAttribute('aria-selected', on ? 'true' : 'false'); t.tabIndex = on ? 0 : -1; });
    root.dataset.view = name;
  }
  tabs.forEach(function (t) {
    t.addEventListener('click', function () { showTab(t.dataset.sdTab); });
    t.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { var o = t.dataset.sdTab === 'shop' ? 'owner' : 'shop'; showTab(o); root.querySelector('[data-sd-tab="' + o + '"]').focus(); }
    });
  });
  showTab('shop');

  /* products */
  fetch(new URL('assets/data/products.json?v=8740c359', document.baseURI)).then(function (r) { return r.json(); }).then(function (list) {
    products = list.filter(function (p) { return p.images && p.images.length && p.price > 0; });
    pickEl.innerHTML = products.slice(0, 12).map(function (p) {
      return '<li><button type="button" data-slug="' + p.slug + '"><img src="' + p.images[0].thumb + '" alt="" width="140" height="175" loading="lazy"><span>' + p.title + '</span><span>' + usd(p.price) + '</span></button></li>';
    }).join('');
    products.slice(0, 2).forEach(add);
  }).catch(function () { renderBag(); });
})();
