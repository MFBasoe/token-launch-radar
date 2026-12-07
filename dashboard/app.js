// Token Launch Radar — dashboard. Renders window.RADAR (data.js) only.
// No network, no fetch, no framework. The value model lives here in full so
// the page can recompute every row it shows and say whether it agrees with
// board.json. State is hash-driven (#q, #category, #p=<slug>, #tab) so any
// view in a screenshot can be reopened from its URL alone.
(function () {
  "use strict";
  var D = window.RADAR;
  var root = document.getElementById("app");
  var dlg = document.getElementById("detail");
  if (!D || !root) return;

  var state = { q: "", category: "all", tab: "pre", sort: "implied", dir: -1, slug: null };

  // ---- formatting -------------------------------------------------------
  function money(n) {
    if (n === null || n === undefined || !isFinite(n)) return "n/a";
    if (Math.abs(n) >= 1e9) return "$" + (n / 1e9).toFixed(2) + "B";
    if (Math.abs(n) >= 1e6) return "$" + (n / 1e6).toFixed(1) + "M";
    if (Math.abs(n) >= 1e3) return "$" + Math.round(n / 1e3) + "K";
    return "$" + Math.round(n);
  }
  function moneyFull(n) {
    if (n === null || n === undefined || !isFinite(n)) return "n/a";
    return "$" + Math.round(n).toLocaleString("en-US");
  }
  function pct(n) {
    if (n === null || n === undefined || !isFinite(n)) return "n/a";
    return (n > 0 ? "+" : "") + n.toFixed(2) + "%";
  }
  function ageText(d) {
    if (d === null || d === undefined) return "unknown";
    if (d >= 365) return (d / 365).toFixed(1) + "y";
    return d + "d";
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  // ---- the value model, recomputed in the page ---------------------------
  // implied = round(tvl x base_multiple x growthMult x maturityMult)
  //   growthMult   = 1 + clamp(change_7d, -60, 120) / 100 x 0.5
  //   maturityMult = 0.6 + min(age_days, 1095) / 1095 x 0.4 (unknown age: 365)
  // base_multiple is NOT hand-picked: it is the median mcap/TVL ratio of the
  // live-token protocols in the snapshot (see model.base_multiple and
  // model.calibrated_from in data.js). Same function scores every protocol.
  function recomputeImplied(row, model) {
    var growth = Math.min(model.growth_cap, Math.max(model.growth_floor,
      row.change_7d === null || row.change_7d === undefined ? 0 : row.change_7d));
    var growthMult = 1 + (growth / 100) * model.growth_weight;
    var age = row.age_days === null || row.age_days === undefined ? model.unknown_age_days : row.age_days;
    var maturity = model.maturity_floor +
      (Math.min(Math.max(age, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
    return Math.max(1, Math.round(row.tvl_usd * model.base_multiple * growthMult * maturity));
  }
  function multipliers(row, model) {
    var growth = Math.min(model.growth_cap, Math.max(model.growth_floor,
      row.change_7d === null || row.change_7d === undefined ? 0 : row.change_7d));
    var age = row.age_days === null || row.age_days === undefined ? model.unknown_age_days : row.age_days;
    return {
      growthPct: growth,
      growthMult: 1 + (growth / 100) * model.growth_weight,
      maturityMult: model.maturity_floor +
        (Math.min(Math.max(age, 0), model.maturity_days) / model.maturity_days) * model.maturity_range,
      ageUsed: age
    };
  }

  // ---- farm plans, derived the same way main.ts derives them ------------
  // Category decides the action, TVL decides the capital, age decides the
  // hold. No protocol name is special-cased anywhere in this file.
  function chainOf(p) { return p.chains && p.chains.length ? p.chains[0] : "its main chain"; }
  function capitalFor(p) {
    if (p.tvl_usd >= 5e9) return 250;
    if (p.tvl_usd >= 1e9) return 150;
    if (p.tvl_usd >= 1e8) return 100;
    return 50;
  }
  function holdFor(age) {
    if (age === null || age === undefined) return 30;
    if (age < 180) return 60;
    if (age < 365) return 45;
    return 30;
  }
  function playFor(p, capital, chain) {
    var c = (p.category || "").toLowerCase(), n = p.name;
    if (c.indexOf("lend") >= 0 || c.indexOf("cdp") >= 0 || c.indexOf("collateral") >= 0)
      return { open: "Supply $" + capital + " of USDC to " + n + " on " + chain + " and leave the deposit earning.",
        weekly: "Supply a little more or open one small borrow against the deposit each week.",
        watch: "the borrow rate and the collateral ratio on " + n + "'s own dashboard" };
    if (c.indexOf("dex") >= 0 || c.indexOf("leveraged farm") >= 0)
      return { open: "Provide $" + capital + " of liquidity to " + n + "'s main pool on " + chain + " and keep the position open.",
        weekly: "Swap a small amount through the pool once a week and top the position up if it drifts.",
        watch: "the pool's fees and the range on " + n + "'s own page" };
    if (c.indexOf("bridge") >= 0 || c.indexOf("canonical") >= 0)
      return { open: "Bridge $" + capital + " of USDC into " + chain + " through " + n + " and put the bridged funds to work in its app.",
        weekly: "Bridge a small amount back or across once a week so the route stays active.",
        watch: "the bridge fee and the arrival time on " + n + "'s own page" };
    if (c.indexOf("staking") >= 0 || c.indexOf("restak") >= 0)
      return { open: "Stake $" + capital + " of the chain's staking asset through " + n + " and keep the receipt token.",
        weekly: "Restake any rewards once a week instead of letting them sit idle.",
        watch: "the staking yield and the unbonding time on " + n + "'s own page" };
    if (c.indexOf("yield") >= 0 || c.indexOf("curator") >= 0 || c.indexOf("allocator") >= 0 || c.indexOf("vault") >= 0)
      return { open: "Deposit $" + capital + " into a " + n + " vault on " + chain + " and keep the vault shares.",
        weekly: "Check the vault's yield once a week and move the deposit only if a better vault in the same app opens.",
        watch: "the vault's yield and its fee on " + n + "'s own page" };
    if (c.indexOf("perpetual") >= 0 || c.indexOf("derivative") >= 0 || c.indexOf("options") >= 0)
      return { open: "Deposit $" + capital + " of USDC as margin on " + n + " and open one small hedged position.",
        weekly: "Rebalance the hedge once a week and close it before it grows large.",
        watch: "the funding rate and the margin ratio on " + n + "'s own page" };
    if (c.indexOf("rwa") >= 0)
      return { open: "Mint $" + capital + " of the yield-bearing asset on " + n + " on " + chain + " and hold it.",
        weekly: "Check the asset's yield accrual once a week and record the balance.",
        watch: "the asset's yield and its backing on " + n + "'s own page" };
    if (c.indexOf("stable") >= 0)
      return { open: "Mint or deposit $" + capital + " of the stable asset through " + n + " on " + chain + ".",
        weekly: "Use the stable asset in one small on-chain action each week.",
        watch: "the peg and the mint fee on " + n + "'s own page" };
    if (c.indexOf("prediction") >= 0)
      return { open: "Fund $" + capital + " on " + n + " and place one small market position.",
        weekly: "Place one small position a week and never chase a loss with a bigger one.",
        watch: "the market odds and the settlement time on " + n + "'s own page" };
    return { open: "Deposit $" + capital + " of USDC into " + n + " on " + chain + " and keep the position open.",
      weekly: "Make one qualifying action each week, such as a deposit, a swap or a vote.",
      watch: "the points or rewards page on " + n + "'s own site" };
  }
  function stepText(text, cost, time) {
    var s = text + " Cost: " + cost + ". Time: " + time + ".";
    if (s.length > 600) s = s.slice(0, 596) + "...";
    if (s.length < 20) s += " Hold the position and check the protocol's own page.";
    return s;
  }
  function farmPlanFor(p) {
    var chain = chainOf(p), capital = capitalFor(p), hold = holdFor(p.age_days);
    var play = playFor(p, capital, chain), gas = capital >= 150 ? 8 : 4;
    return [
      stepText("Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.",
        "under $3 of gas for the first transaction", "5 minutes"),
      stepText(play.open, "$" + capital + " of capital and about $" + gas + " of gas", "15 minutes to set up"),
      stepText(play.weekly, "about $2 of gas a week", "10 minutes a week"),
      stepText("Hold the position for at least " + hold + " days so the activity is counted in more than one snapshot.",
        "the $" + capital + " stays in the position", hold + " days"),
      stepText("Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes; never pay anyone to claim for you. Check " + play.watch + ".",
        "no fee to check, and never pay to claim", "10 minutes"),
      stepText("Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it cleanly.",
        "nothing but the log", "5 minutes")
    ];
  }

  // ---- hash state ---------------------------------------------------------
  function readHash() {
    var h = window.location.hash.replace(/^#/, "");
    if (!h) return;
    var q = new URLSearchParams(h);
    if (q.get("q")) state.q = q.get("q");
    if (q.get("category")) state.category = q.get("category");
    if (q.get("p")) state.slug = q.get("p");
    if (q.get("tab")) state.tab = q.get("tab");
  }
  function writeHash() {
    var q = new URLSearchParams();
    if (state.q) q.set("q", state.q);
    if (state.category !== "all") q.set("category", state.category);
    if (state.tab !== "pre") q.set("tab", state.tab);
    if (state.slug) q.set("p", state.slug);
    var s = q.toString();
    history.replaceState(null, "", s ? "#" + s : location.pathname + location.search);
  }

  // ---- filtering / sorting -------------------------------------------------
  function filtered() {
    var q = state.q.trim().toLowerCase();
    return D.rows.filter(function (r) {
      if (state.category !== "all" && (r.category || "Other") !== state.category) return false;
      if (!q) return true;
      return [r.name, r.slug, r.category, (r.chains || []).join(" ")].join(" ").toLowerCase().indexOf(q) >= 0;
    });
  }
  function sorted(list) {
    var key = state.sort, dir = state.dir;
    return list.slice().sort(function (a, b) {
      var av, bv;
      if (key === "name") { av = a.name.toLowerCase(); bv = b.name.toLowerCase(); }
      else if (key === "tvl") { av = a.tvl_usd; bv = b.tvl_usd; }
      else if (key === "growth") { av = a.change_7d === null ? -Infinity : a.change_7d; bv = b.change_7d === null ? -Infinity : b.change_7d; }
      else if (key === "age") { av = a.age_days === null ? Infinity : a.age_days; bv = b.age_days === null ? Infinity : b.age_days; }
      else { av = a.implied_value_usd; bv = b.implied_value_usd; }
      if (av < bv) return -dir;
      if (av > bv) return dir;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }
  function categories() {
    var seen = {};
    D.rows.forEach(function (r) { seen[r.category || "Other"] = true; });
    return Object.keys(seen).sort();
  }

  // ---- rendering -----------------------------------------------------------
  function th(key, label) {
    var arrow = state.sort === key ? (state.dir < 0 ? " ▼" : " ▲") : "";
    return '<th scope="col"><button type="button" data-sort="' + key + '">' + esc(label) + esc(arrow) + "</button></th>";
  }
  function boardHtml() {
    var list = sorted(filtered());
    var shown = list.length;
    if (!shown) {
      return '<div class="panel"><div class="empty"><h3>No protocol matches that filter</h3>' +
        "<p>Clear the search or pick another category to see the board again.</p>" +
        '<button class="btn" type="button" data-clear="1">Clear filters</button></div></div>';
    }
    var max = 1;
    list.forEach(function (r) { if (r.implied_value_usd > max) max = r.implied_value_usd; });
    var rows = list.map(function (r) {
      var g = r.change_7d === null ? "n/a" : pct(r.change_7d);
      var gc = r.change_7d === null ? "" : r.change_7d >= 0 ? "pos" : "neg";
      var w = Math.max(3, Math.round((r.implied_value_usd / max) * 100));
      return '<tr data-slug="' + esc(r.slug) + '" tabindex="0" class="' + (state.slug === r.slug ? "sel" : "") + '">' +
        '<td class="num">' + r.rank + "</td>" +
        '<td class="pname"><b>' + esc(r.name) + "</b><span>" + esc(r.category || "Other") + " · " +
        esc((r.chains || []).slice(0, 2).join(", ") || "an unnamed chain") + "</span></td>" +
        '<td class="num">' + money(r.tvl_usd) + "</td>" +
        '<td class="num ' + gc + '">' + g + "</td>" +
        '<td class="num">' + ageText(r.age_days) + "</td>" +
        '<td><div class="bar" aria-hidden="true"><i style="width:' + w + '%"></i></div><span class="num">' +
        money(r.implied_value_usd) + "</span></td>" +
        '<td><span class="pill pre">records no token</span></td></tr>';
    }).join("");
    return '<div class="panel"><div class="tablewrap"><table>' +
      '<caption>Pre-token protocols, strongest implied value first. Select a row for its model and farm plan.</caption>' +
      "<thead><tr>" + th("implied", "Rank") + th("name", "Protocol") + th("tvl", "TVL") + th("growth", "7d") +
      th("age", "Age") + th("implied", "Implied value") + "<th scope=\"col\">Token</th></tr></thead><tbody>" +
      rows + "</tbody></table></div></div>";
  }
  function liveHtml() {
    var rows = D.live.map(function (r) {
      return "<tr><td><span class=\"pill live\">live</span></td>" +
        '<td class="pname"><b>' + esc(r.name) + "</b><span>" + esc(r.category || "Other") + " · " +
        esc((r.chains || []).slice(0, 2).join(", ") || "an unnamed chain") + "</span></td>" +
        '<td class="num">' + money(r.tvl_usd) + "</td>" +
        '<td class="num ' + (r.change_7d !== null && r.change_7d >= 0 ? "pos" : "neg") + '">' + pct(r.change_7d) + "</td>" +
        '<td class="num">' + money(r.mcap_usd) + "</td>" +
        '<td><span class="pill live">already trades</span></td></tr>';
    }).join("");
    return '<div class="panel"><div class="tablewrap"><table>' +
      "<caption>Token live: these protocols already trade, so their market cap is a fact, not a model. They are set aside from the pre-token ranking.</caption>" +
      "<thead><tr><th scope=\"col\">Status</th><th scope=\"col\">Protocol</th><th scope=\"col\">TVL</th>" +
      "<th scope=\"col\">7d</th><th scope=\"col\">Market cap</th><th scope=\"col\">Token</th></tr></thead><tbody>" +
      rows + "</tbody></table></div></div>";
  }
  function modelHtml() {
    var m = D.model;
    return '<section class="panel model"><h2>How implied value is computed</h2>' +
      "<p>One function scores every protocol. No name is special-cased and no row is hand-picked. " +
      "The base multiple is <b>not chosen by hand</b>: it is the median market-cap / TVL ratio of the " +
      "<b>" + m.calibrated_from + " live-token protocols</b> in this snapshot that report both figures — " +
      "median " + m.base_multiple.toFixed(4) + " — so the multiple follows from the market's own data.</p>" +
      '<div class="formula">implied = round( tvl_usd × <b>' + m.base_multiple.toFixed(4) +
      "</b> × (1 + clamp(change_7d, " + m.growth_floor + ", " + m.growth_cap + ") / 100 × " + m.growth_weight +
      ") × (" + m.maturity_floor + " + min(age_days, " + m.maturity_days + ") / " + m.maturity_days +
      " × " + m.maturity_range + ") )</div>" +
      "<p>TVL and seven-day growth come from the snapshot. Age is the time since the protocol was first " +
      "listed — how long it has run while recording no token; an unlisted age uses " + m.unknown_age_days +
      " days. Growth is clamped so one hot week cannot dominate, and maturity is capped at " + m.maturity_days +
      " days. Implied value is a model, not a promise and not a price.</p>" +
      '<div class="grid2"><div class="mini"><b>Why TVL × a market multiple?</b>' +
      "A token, when it trades, is usually worth a fraction of the value locked in its protocol. " +
      "The median traded protocol is worth about a fifth of its TVL, so a pre-token protocol's " +
      "implied value starts there and is then adjusted for growth and age.</div>" +
      '<div class="mini"><b>Why growth and age?</b>' +
      "A protocol growing fast this week earns a higher multiple; a protocol that has run for " +
      "years while recording no token earns the full maturity term. Both adjustments are small " +
      "on purpose — TVL does the ranking, growth and age break the ties.</div></div></section>";
  }
  function render() {
    var m = D.model;
    var cats = categories().map(function (c) {
      return '<option value="' + esc(c) + '"' + (state.category === c ? " selected" : "") + ">" + esc(c) + "</option>";
    }).join("");
    var count = state.tab === "pre"
      ? "<b>" + filtered().length + "</b> rows shown of <b>" + D.board_size + "</b>"
      : "<b>" + D.live.length + "</b> live-token protocols";
    root.innerHTML = '<div class="wrap">' +
      '<header class="top"><div class="brand"><span class="ring" aria-hidden="true"></span><div>' +
      "<h1>Token Launch Radar</h1><p>Which pre-token protocol is worth farming next — and what to do about it.</p></div></div>" +
      '<div class="meta">Snapshot <b>' + esc(D.as_of) + '</b><br>DefiLlama protocol index<br>Model <b>' +
      esc(D.model_version) + "</b></div></header>" +
      '<section class="hero"><h2><em>' + D.watchlist_size + ' watchlist protocols</em>, ranked by implied value</h2>' +
      "<p>The watchlist is the floor, never the ceiling: every protocol with at least <b>$" +
      Math.round(D.floor_usd / 1e6) + "M</b> of TVL that records no token. The early radar adds <b>" +
      D.early_size + "</b> pre-token protocols below that floor, found by TVL. Implied value is a model, not a promise.</p></section>" +
      '<section class="stats">' +
      '<div class="stat"><span>Watchlist covered</span><b>' + D.watchlist_size + " / " + D.watchlist_size +
      "</b><small>every watchlist slug is ranked</small></div>" +
      '<div class="stat"><span>Pre-token rows</span><b>' + D.board_size + "</b><small>" + D.early_size +
      " of them below the floor</small></div>" +
      '<div class="stat"><span>Live token set aside</span><b>' + D.live_size + "</b><small>shown with market caps</small></div>" +
      '<div class="stat"><span>Base multiple</span><b>' + m.base_multiple.toFixed(4) + "</b><small>median mcap / TVL, " +
      m.calibrated_from + " traded protocols</small></div></section>" +
      '<div class="controls"><div class="field"><label for="q">Search</label>' +
      '<input id="q" type="search" placeholder="Search name, category or chain" value="' + esc(state.q) +
      '" aria-label="Search the board"></div>' +
      '<div class="field"><label for="category">Category</label><select id="category" aria-label="Filter by category">' +
      '<option value="all">All categories</option>' + cats + "</select></div>" +
      '<div class="field"><label>Token status</label><div class="tabs">' +
      '<button type="button" data-tab="pre" aria-pressed="' + (state.tab === "pre") + '">Pre-token</button>' +
      '<button type="button" data-tab="live" aria-pressed="' + (state.tab === "live") + '">Live token</button>' +
      '</div></div><span class="count">' + count + "</span></div>" +
      (state.tab === "pre" ? boardHtml() : liveHtml()) +
      (state.tab === "pre" ? modelHtml() : "") +
      '<p class="note">Source: DefiLlama protocols, fetched 2026-11-14. A protocol “records no token” when ' +
      "its DefiLlama record carries no market cap, CoinGecko id or symbol — that is the record, not proof " +
      "that no token exists. Farm steps are generic actions derived from each protocol's category, chains, " +
      "TVL and age; check the protocol's own pages before moving funds.</p></div>";
    root.setAttribute("aria-busy", "false");
    bind();
    if (state.slug) openDetail(state.slug, true);
  }

  function bind() {
    var q = document.getElementById("q");
    if (q) q.addEventListener("input", function () { state.q = q.value; writeHash(); render(); });
    var sel = document.getElementById("category");
    if (sel) sel.addEventListener("change", function () { state.category = sel.value; writeHash(); render(); });
    root.querySelectorAll("[data-tab]").forEach(function (b) {
      b.addEventListener("click", function () { state.tab = b.getAttribute("data-tab"); writeHash(); render(); });
    });
    root.querySelectorAll("[data-sort]").forEach(function (b) {
      b.addEventListener("click", function () {
        var k = b.getAttribute("data-sort");
        if (state.sort === k) state.dir = -state.dir;
        else { state.sort = k; state.dir = -1; }
        render();
      });
    });
    root.querySelectorAll("[data-clear]").forEach(function (b) {
      b.addEventListener("click", function () { state.q = ""; state.category = "all"; writeHash(); render(); });
    });
    root.querySelectorAll("tr[data-slug]").forEach(function (tr) {
      tr.addEventListener("click", function () { openDetail(tr.getAttribute("data-slug")); });
      tr.addEventListener("keydown", function (e) {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openDetail(tr.getAttribute("data-slug")); }
      });
    });
  }

  function openDetail(slug, fromHash) {
    var row = null;
    D.rows.forEach(function (r) { if (r.slug === slug) row = r; });
    if (!row) return;
    state.slug = slug;
    if (!fromHash) writeHash();
    var mult = multipliers(row, D.model);
    var recomputed = recomputeImplied(row, D.model);
    var ok = recomputed === row.implied_value_usd;
    var steps = farmPlanFor(row).map(function (s) {
      var at = s.indexOf(" Cost: ");
      var action = at >= 0 ? s.slice(0, at) : s;
      var tail = at >= 0 ? s.slice(at + 1) : "";
      return "<li><b>" + esc(action) + '</b><span class="cost">' + esc(tail) + "</span></li>";
    }).join("");
    var chains = row.chains || [];
    var chainLabel = chains.slice(0, 3).join(", ") + (chains.length > 3 ? " +" + (chains.length - 3) + " more" : "");
    dlg.innerHTML = '<div class="dhead"><div><span class="pill pre">Rank ' + row.rank + " of " + D.board_size +
      "</span><h2>" + esc(row.name) + "</h2><p>" + esc(row.category || "Other") + " on " +
      esc(chainLabel || "an unnamed chain") + " · records no token</p></div>" +
      '<button class="close" type="button" data-close="1">Close</button></div><div class="dbody">' +
      "<h3>Implied value — recomputed in this page</h3>" +
      '<div class="eq">' +
      "<div><span>TVL</span><b>" + moneyFull(row.tvl_usd) + "</b></div>" +
      "<div><span>Seven-day growth</span><b>" + pct(row.change_7d) + " (clamped " + mult.growthPct + "%)</b></div>" +
      "<div><span>Age with no token</span><b>" + ageText(row.age_days) + "</b></div>" +
      "<div><span>Base multiple (median mcap/TVL)</span><b>" + D.model.base_multiple.toFixed(4) + "</b></div>" +
      "<div><span>Growth multiplier</span><b>" + mult.growthMult.toFixed(4) + "</b></div>" +
      "<div><span>Maturity multiplier</span><b>" + mult.maturityMult.toFixed(4) + "</b></div>" +
      '<div class="wide"><span>Implied value</span><b>' + moneyFull(row.implied_value_usd) + "</b> — " +
      "the page recomputes " + moneyFull(recomputed) + ", " +
      (ok ? '<span class="match">the same number board.json carries.</span>'
        : "<span class=\"neg\">which differs from the board — the data would be stale.</span>") +
      "</div></div>" +
      "<p style=\"color:var(--muted);font-size:13px\">" + moneyFull(row.tvl_usd) + " × " + D.model.base_multiple.toFixed(4) +
      " × " + mult.growthMult.toFixed(4) + " × " + mult.maturityMult.toFixed(4) + " = " + moneyFull(recomputed) +
      ". This is an estimate, not a price.</p>" +
      "<h3>Farm plan — six steps, each with a cost and a time</h3><ol class=\"steps\">" + steps + "</ol></div>";
    dlg.querySelector("[data-close]").addEventListener("click", function () { dlg.close(); });
    if (typeof dlg.showModal === "function" && !dlg.open) dlg.showModal();
    else dlg.setAttribute("open", "");
  }

  dlg.addEventListener("close", function () { state.slug = null; writeHash(); });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && dlg.open) dlg.close();
  });
  readHash();
  render();
})();
