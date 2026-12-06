// Token Radar dashboard (no network, no framework).
// Reads window.RADAR from ../data.js: the ranked board, the live-token
// list and the model constants. Board rank is by implied value; this
// page's default sort is the composite score S, with value and expected
// upside as alternatives. Views are driven by the query string so a
// screenshot can open one directly:
//   ?view=board&sort=score|value|upside&cat=<category>&watchlist=1&q=<text>
//   ?view=detail&slug=<slug>   ?view=live   ?view=how

(function () {
  var R = window.RADAR;
  if (!R) { document.body.textContent = 'No radar data (data.js did not load).'; return; }
  var rows = R.rows;
  var params = new URLSearchParams(location.search);

  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function fmt(n) { return '$' + Math.round(n).toLocaleString('en-US'); }
  function fmtShort(n) {
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(1) + 'B';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (n >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
    return fmt(n);
  }
  function fmtSigned(n) {
    var sign = n < 0 ? '\u2212' : '';
    var a = Math.abs(n);
    return sign + '$' + (a < 100 ? a.toFixed(2) : Math.round(a).toLocaleString('en-US'));
  }
  function ageLabel(row) { return row.age_days === null ? 'unknown' : row.age_days + 'd'; }
  function $(id) { return document.getElementById(id); }

  // ---- header meta -------------------------------------------------------
  $('meta').textContent =
    'Snapshot ' + R.as_of + ' \u00b7 ' + R.board_size + ' rows (' + R.watchlist_size +
    ' watchlist + ' + R.early_size + ' early) \u00b7 ' + R.live_size +
    ' live tokens set aside \u00b7 model ' + R.model_version;

  // ---- board -------------------------------------------------------------
  var sortSel = $('sort'), catSel = $('cat'), wlBox = $('watchlist'), qInput = $('q');
  var cats = [];
  rows.forEach(function (r) { if (cats.indexOf(r.category) === -1) cats.push(r.category); });
  cats.sort().forEach(function (c) {
    var o = document.createElement('option'); o.value = c; o.textContent = c; catSel.appendChild(o);
  });
  if (params.get('sort')) sortSel.value = params.get('sort');
  if (params.get('cat')) catSel.value = params.get('cat');
  if (params.get('watchlist')) wlBox.checked = true;
  if (params.get('q')) qInput.value = params.get('q');

  function visibleRows() {
    var q = qInput.value.trim().toLowerCase();
    var list = rows.filter(function (r) {
      if (catSel.value && r.category !== catSel.value) return false;
      if (wlBox.checked && !r.watchlist) return false;
      if (q && r.name.toLowerCase().indexOf(q) === -1 && r.slug.indexOf(q) === -1) return false;
      return true;
    });
    var mode = sortSel.value;
    list.sort(function (a, b) {
      if (mode === 'value') return b.implied_value_usd - a.implied_value_usd || b.score - a.score || (a.slug < b.slug ? -1 : 1);
      if (mode === 'upside') return b.expected_upside_usd - a.expected_upside_usd || b.implied_value_usd - a.implied_value_usd || (a.slug < b.slug ? -1 : 1);
      return b.score - a.score || b.implied_value_usd - a.implied_value_usd || (a.slug < b.slug ? -1 : 1);
    });
    return list;
  }

  function renderBoard() {
    var list = visibleRows();
    $('count').textContent = 'Showing ' + list.length + ' of ' + rows.length + ' rows';
    var html = '';
    list.forEach(function (r) {
      html += '<tr><td class="num">' + r.rank + '</td>' +
        '<td><a href="#" data-slug="' + esc(r.slug) + '">' + esc(r.name) + '</a>' +
        (r.watchlist ? '<span class="badge">WATCHLIST</span>' : '') +
        '<br><span class="tag">' + esc(r.slug) + ' \u00b7 ' + esc(r.category) + '</span></td>' +
        '<td class="num mono">' + fmtShort(r.implied_value_usd) + '</td>' +
        '<td class="num mono">' + r.score.toFixed(2) + '</td>' +
        '<td class="num mono">' + r.launch_score.toFixed(2) + '</td>' +
        '<td class="num mono">' + fmtShort(r.tvl_usd) + '</td>' +
        '<td class="num">' + ageLabel(r) + '</td>' +
        '<td class="num">' + r.chains.length + '</td>' +
        '<td class="num mono">$' + r.farm.capital + ' \u00b7 ' + r.farm.holdDays + 'd</td></tr>';
    });
    document.querySelector('#board tbody').innerHTML = html || '<tr><td colspan="9">No rows match the filter.</td></tr>';
  }

  // ---- detail ------------------------------------------------------------
  function renderDetail(slug) {
    var r = null;
    rows.forEach(function (x) { if (x.slug === slug) r = x; });
    var box = $('detail');
    if (!r) { box.innerHTML = '<p>Unknown protocol: ' + esc(slug) + '</p>'; return; }
    var f = r.farm;
    var steps = r.farm_steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('');
    var flags = r.risk_flags.length
      ? r.risk_flags.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('')
      : '<li>None of the four risk flags applies.</li>';
    var rewards = [0, 100, 500, 2000];
    var scenarios = [
      { label: 'Low', lo: 0, hi: 0.05 },
      { label: 'Base', lo: 0.05, hi: 0.15 },
      { label: 'High', lo: 0.15, hi: 0.3 },
    ];
    var scenRows = rewards.map(function (rw) {
      var cells = scenarios.map(function (sc) {
        var netLo = rw * sc.lo - f.gasCostHigh - f.oppCost4;
        var netHi = rw * sc.hi - f.gasCostLow - f.oppCost4;
        return '<td>' + fmtSigned(netLo) + ' to ' + fmtSigned(netHi) + '</td>';
      }).join('');
      return '<tr><td>' + fmt(rw) + '</td>' + cells + '</tr>';
    }).join('');
    box.innerHTML =
      '<h2>' + esc(r.name) + (r.watchlist ? '<span class="badge">WATCHLIST</span>' : '') + '</h2>' +
      '<p class="tag">' + esc(r.slug) + ' \u00b7 ' + esc(r.category) + ' \u00b7 rank #' + r.rank + ' by implied value \u00b7 score S ' + r.score.toFixed(3) + '</p>' +
      '<div class="card"><h3>Implied value</h3><dl class="kv">' +
      '<dt>Implied value</dt><dd><b>' + fmt(r.implied_value_usd) + '</b> &mdash; the modelled token market cap if issued today. Not a protocol valuation, FDV or price.</dd>' +
      '<dt>Plausible band</dt><dd>' + fmt(r.band_low_usd) + ' \u2013 ' + fmt(r.band_high_usd) + ' (multiplicative interval; the multiple&rsquo;s interquartile range spans ~24&times;, so the band, not the point, is what a reader should use).</dd>' +
      '<dt>TVL</dt><dd>' + fmt(r.tvl_usd) + '</dd>' +
      '<dt>Category multiple</dt><dd>' + r.multiple.toFixed(2) + '&times; (' + esc(r.multiple_tier) + ' tier &mdash; model assumption, anchored to the pooled median 0.205)</dd>' +
      '<dt>Growth</dt><dd>' + (r.growth_known ? r.growth_pct.toFixed(2) + '%' : 'unknown \u2014 treated as the week&rsquo;s median \u22128.23%, flagged') + ' &rarr; growth factor ' + r.growth_mult.toFixed(4) + '</dd>' +
      '<dt>Maturity</dt><dd>' + (r.age_known ? 'age ' + r.age_days + ' days' : 'age unknown \u2014 365-day fallback, flagged low-confidence') + ' &rarr; maturity factor ' + r.maturity_mult.toFixed(4) + '</dd>' +
      '<dt>Chains</dt><dd>' + r.chains.map(esc).join(', ') + ' (plan acts on the first: ' + esc(r.chain) + ')</dd>' +
      '</dl></div>' +
      '<div class="card"><h3>Launch score L = ' + r.launch_score.toFixed(3) + ' (a SCORE, never a probability)</h3><dl class="kv">' +
      '<dt>Formula</dt><dd>L = 0.50&middot;p<sub>cat</sub> + 0.20&middot;f<sub>age</sub> + 0.10&middot;f<sub>size</sub> + 0.10&middot;f<sub>growth</sub> + 0.10&middot;f<sub>chains</sub></dd>' +
      '<dt>Category prevalence</dt><dd>p<sub>cat</sub> = ' + r.launch_p_cat.toFixed(3) + ' (smoothed toward the global prior 0.549, &alpha; = 10)</dd>' +
      '<dt>Age factor</dt><dd>' + r.launch_f_age.toFixed(2) + ' (hump-shaped: the 365&ndash;730 day window scores highest)</dd>' +
      '<dt>Size factor</dt><dd>' + r.launch_f_size.toFixed(3) + ' (compressed log-TVL)</dd>' +
      '<dt>Growth factor</dt><dd>' + r.launch_f_growth.toFixed(3) + ' (re-centred on the week&rsquo;s median \u22128.23%)</dd>' +
      '<dt>Chains factor</dt><dd>' + r.launch_f_chains.toFixed(3) + ' (' + r.chains.length + ' chains, capped at 8)</dd>' +
      '</dl></div>' +
      '<div class="card"><h3>Composite score S = ' + r.score.toFixed(3) + '</h3><dl class="kv">' +
      '<dt>Formula</dt><dd>S = 0.25&middot;L + 0.25&middot;V + 0.20&middot;U + 0.10&middot;C + 0.10&middot;F + 0.10&middot;R</dd>' +
      '<dt>Value V</dt><dd>' + r.score_v.toFixed(3) + ' (from implied value, log scale)</dd>' +
      '<dt>Expected upside U</dt><dd>' + r.score_u.toFixed(3) + ' (from L &times; implied value = ' + fmt(r.expected_upside_usd) + ')</dd>' +
      '<dt>Evidence C</dt><dd>' + r.score_c.toFixed(3) + ' (age ' + (r.age_known ? 'known' : 'unknown') + ', growth ' + (r.growth_known ? 'present' : 'missing') + ', ' + esc(r.multiple_tier) + '-comp tier)</dd>' +
      '<dt>Feasibility F</dt><dd>' + r.score_f.toFixed(3) + ' (can a reader act on this from public on-chain verbs? Not expected profit.)</dd>' +
      '<dt>Risk R</dt><dd>' + r.score_r.toFixed(3) + '</dd>' +
      '</dl><p>Risk flags:</p><ul>' + flags + '</ul></div>' +
      '<div class="card"><h3>Farm plan &mdash; $' + f.capital + ' on ' + esc(f.chain) + ', hold ' + f.holdDays + ' days</h3>' +
      '<ol class="steps">' + steps + '</ol></div>' +
      '<div class="card"><h3>What it costs</h3><dl class="kv">' +
      '<dt>Capital deposited</dt><dd>$' + f.capital + '.00 (USDC, single position; at risk, not a cost)</dd>' +
      '<dt>Gas</dt><dd>' + f.txLow + '&ndash;' + f.txHigh + ' transactions on ' + esc(f.chain) + ' at ' + esc(f.gasText) + ' each = $' + f.gasCostLow.toFixed(2) + '&ndash;$' + f.gasCostHigh.toFixed(2) + ' (ASSUMPTION &mdash; check live before any transaction)</dd>' +
      '<dt>Opportunity cost</dt><dd>$' + f.oppCost4.toFixed(2) + ' at the 4% p.a. benchmark (ASSUMPTION); $' + f.oppCost8.toFixed(2) + ' at the 8% sensitivity</dd>' +
      '<dt>Protocol / swap fees</dt><dd>Unknown &mdash; named, not numbered; read on the protocol&rsquo;s page before confirming</dd>' +
      '<dt>Active time</dt><dd>About ' + f.activeMinutes + ' minutes across the ' + f.holdDays + '-day hold</dd>' +
      '</dl></div>' +
      '<div class="card"><h3>Allocation scenarios &mdash; illustrative, not predictions</h3>' +
      '<p>The chance of receiving any allocation is <b>unknowable</b> from this snapshot, so no point estimate is given. Planning ranges only: low 0&ndash;5%, base 5&ndash;15%, high 15&ndash;30%. P = 0 is always in the range. <span class="warn">Rewards are not guaranteed.</span></p>' +
      '<table class="scen"><thead><tr><th>Reward if allocated</th><th>Low (0&ndash;5%)</th><th>Base (5&ndash;15%)</th><th>High (15&ndash;30%)</th></tr></thead><tbody>' + scenRows + '</tbody></table>' +
      '<p class="note">Net = reward &times; allocation chance &minus; gas &minus; opportunity cost (4% benchmark), at the range endpoints. The $0 row is the honest baseline: farming costs money for certain and may return money with unknown probability.</p></div>';
  }

  // ---- live --------------------------------------------------------------
  function renderLive() {
    var html = '';
    R.live.forEach(function (r, i) {
      html += '<tr><td class="num">' + (i + 1) + '</td><td>' + esc(r.name) +
        '<br><span class="tag">' + esc(r.slug) + ' \u00b7 ' + esc(r.category) + (r.symbol ? ' \u00b7 ' + esc(r.symbol) : '') + '</span></td>' +
        '<td class="num mono">' + fmtShort(r.mcap_usd) + '</td>' +
        '<td class="num mono">' + fmtShort(r.tvl_usd) + '</td>' +
        '<td class="num">' + r.chains.length + '</td></tr>';
    });
    document.querySelector('#live tbody').innerHTML = html;
  }

  // ---- how ---------------------------------------------------------------
  function renderHow() {
    var m = R.meta;
    $('how').innerHTML =
      '<div class="card"><h3>The model in one paragraph</h3>' +
      '<p>Every pre-token protocol gets an <b>implied value</b> (TVL &times; category multiple &times; growth factor &times; maturity factor), a <b>launch score L</b> (category prevalence, age, size, growth, chains) and a <b>composite score S</b> (0.25L + 0.25V + 0.20U + 0.10C + 0.10F + 0.10R). The board ranks by implied value; S orders ties, sets this page&rsquo;s default sort and the farm priority. A farm plan names the action, the capital, the hold and the cost. Nothing here predicts whether or when a token is issued.</p></div>' +
      '<div class="card"><h3>Assumptions (A1&ndash;A14)</h3><ol class="assume">' +
      '<li><b>A1 &mdash; Pre-token</b>: a protocol whose record carries no token (symbol, gecko_id and mcap all null). Say it &ldquo;records no token&rdquo;, never that it has none.</li>' +
      '<li><b>A2 &mdash; Base multiple 0.25&times; (baseline)</b>: the starter&rsquo;s round number, slightly above the pooled mcap/TVL median 0.205. The entry uses category tiers instead (A3).</li>' +
      '<li><b>A3 &mdash; Category tiers</b>: high 0.30 (Lending, Dexs), mid 0.20, low 0.12 (Risk Curators, Onchain Capital Allocator, &hellip;), default 0.15 &mdash; anchored to the pooled median 0.205. Prevalence is a launch-likelihood proxy, not a value multiple.</li>' +
      '<li><b>A4 &mdash; Growth</b>: 7-day change clamped to [&minus;60, +120]%, re-centred on the week&rsquo;s median &minus;8.23%, weight 0.5, factor clamped to [0.70, 1.60]. The +4,448% maximum is an artifact.</li>' +
      '<li><b>A5 &mdash; Maturity</b>: 0.80 + 0.20 &times; min(age, 1095)/1095; unknown age falls back to 365 days, flagged low-confidence.</li>' +
      '<li><b>A6 &mdash; Age is tracking start</b>: listed_at is when DefiLlama began tracking, a lower bound on age with unknown lag; never an event time.</li>' +
      '<li><b>A7 &mdash; Chains</b>: chain count does not enter the value model; the plan acts on chains[0] and names it, so the reader can substitute the real main chain.</li>' +
      '<li><b>A8 &mdash; Capital bands</b>: ' + esc(m.capital_bands) + '</li>' +
      '<li><b>A9 &mdash; Hold</b>: ' + esc(m.hold_rule) + '</li>' +
      '<li><b>A10 &mdash; Gas (ASSUMPTION)</b>: ' + esc(m.gas_note) + '</li>' +
      '<li><b>A11 &mdash; Opportunity cost (ASSUMPTION)</b>: 4% p.a. benchmark, 8% sensitivity. Under $2 in every band/hold combination at 4%.</li>' +
      '<li><b>A12 &mdash; Allocation (UNKNOWABLE)</b>: ' + esc(m.allocation_note) + '</li>' +
      '<li><b>A13 &mdash; Rewards (ILLUSTRATIVE)</b>: ' + esc(m.reward_note) + '</li>' +
      '<li><b>A14 &mdash; No other data</b>: no revenue, fees, users, funding or social data exists in the snapshot; any model claiming to use them invents data.</li>' +
      '</ol></div>' +
      '<div class="card"><h3>Constants (same as the program&rsquo;s MODEL)</h3><dl class="kv">' +
      '<dt>Global prior p0 / smoothing &alpha;</dt><dd>' + m.prior_p0 + ' / ' + m.smooth_alpha + '</dd>' +
      '<dt>Median weekly growth</dt><dd>' + m.median_growth_pct + '%</dd>' +
      '<dt>Log-TVL centre</dt><dd>' + m.log_tvl_centre + '</dd>' +
      '<dt>Category tiers</dt><dd>high ' + m.tiers.high + ' &middot; mid ' + m.tiers.mid + ' &middot; low ' + m.tiers.low + ' &middot; default ' + m.tiers.def + '</dd>' +
      '<dt>S weights</dt><dd>L ' + m.weights.l + ' &middot; V ' + m.weights.v + ' &middot; U ' + m.weights.u + ' &middot; C ' + m.weights.c + ' &middot; F ' + m.weights.f + ' &middot; R ' + m.weights.r + '</dd>' +
      '</dl><p class="note">Sensitivity: the top of the board is stable to &plusmn;0.05 changes in any single weight; the gaps between adjacent top-five S values are 0.016&ndash;0.048, within the sensitivity range &mdash; no gap below ~0.05 should be read as a confident ordering.</p></div>' +
      '<div class="card"><h3>Limits, stated plainly</h3><ul>' +
      '<li>L is a resemblance score, not a probability. No calibrated launch probability is possible from this snapshot: there are no outcomes, no launch dates and no history.</li>' +
      '<li>U (expected upside) is L &times; implied value. It is not a payout forecast and must never be rendered as &ldquo;expected airdrop $X&rdquo;.</li>' +
      '<li>F is farming feasibility (can a reader act on this?), not profitability. No gas, points or reward data exists in the file.</li>' +
      '<li>The score is frozen at 2026-11-14, like everything else in this entry.</li>' +
      '</ul></div>';
  }

  // ---- view switching ----------------------------------------------------
  var views = ['board', 'detail', 'live', 'how'];
  function show(view, slug) {
    views.forEach(function (v) { $('view-' + v).hidden = v !== view; });
    document.querySelectorAll('nav button').forEach(function (b) {
      b.classList.toggle('active', b.dataset.view === view || (view === 'detail' && b.dataset.view === 'board'));
    });
    if (view === 'board') renderBoard();
    if (view === 'detail') renderDetail(slug);
    if (view === 'live') renderLive();
    if (view === 'how') renderHow();
    window.scrollTo(0, 0);
  }
  document.querySelectorAll('nav button').forEach(function (b) {
    b.addEventListener('click', function () { show(b.dataset.view); });
  });
  document.querySelector('#board tbody').addEventListener('click', function (e) {
    var a = e.target.closest('a[data-slug]');
    if (a) { e.preventDefault(); show('detail', a.dataset.slug); }
  });
  $('back').addEventListener('click', function (e) { e.preventDefault(); show('board'); });
  [sortSel, catSel, wlBox, qInput].forEach(function (el) {
    el.addEventListener('input', renderBoard);
    el.addEventListener('change', renderBoard);
  });

  var startView = params.get('view') || 'board';
  if (startView === 'detail') show('detail', params.get('slug') || rows[0].slug);
  else if (views.indexOf(startView) !== -1) show(startView);
  else show('board');
})();
