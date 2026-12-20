const $ = selector => document.querySelector(selector);
const form = $('#workload');
const field = key => form.elements.namedItem(key);
const path = location.pathname;
const formatter = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 });
const rupees = value => formatter.format(value);
const integer = value => value.toLocaleString('en-IN');
const hour = value => String(value).padStart(2, '0') + ':00';
const safe = value => String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const idPattern = /^(?:.*\/scenario\/)?([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})\/?$/i;
let config;
let current;
let recent = [];
try { recent = JSON.parse(localStorage.getItem('cloudwise-recent') || '[]'); } catch {}

async function api(url, data) {
  const response = await fetch(url, data === undefined ? {} : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data)
  });
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error);
  return payload;
}

function notice(message, error = false) {
  const node = $('#notice');
  node.hidden = !message;
  node.classList.toggle('error', error);
  node.textContent = message;
}

function setWorkload(workload) {
  for (const [key, value] of Object.entries(workload)) {
    const input = field(key);
    if (!input) continue;
    if (input.type === 'checkbox') input.checked = value;
    else input.value = Array.isArray(value) ? value.join(', ') : value;
  }
  $('#public-option').hidden = !field('campusOnly').checked;
  $('#template').value = Object.keys(config.templates).find(name =>
    config.templates[name].join(', ') === field('traffic').value) || '';
}

function readWorkload() {
  const workload = { name: field('name').value, traffic: field('traffic').value.trim().split(/[\s,]+/).map(Number) };
  for (const key of ['users', 'storageGb', 'dataOutGb']) workload[key] = field(key).valueAsNumber;
  for (const key of ['osControl', 'campusOnly', 'saasFit', 'sharedGovernance']) workload[key] = field(key).checked;
  workload.publicTier = workload.campusOnly && field('publicTier').checked;
  return workload;
}

function drawChart(canvas, lines, settings) {
  const draw = () => {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width) return;
    const ratio = devicePixelRatio || 1;
    canvas.width = width * ratio;
    canvas.height = height * ratio;
    const ctx = canvas.getContext('2d');
    ctx.scale(ratio, ratio);
    ctx.font = '11px system-ui';
    const left = settings.left ?? 39;
    const right = width - 36;
    const top = 8;
    const bottom = height - 25;
    const last = lines[0].values.length - 1;
    const max = Math.max(1, ...lines.flatMap(line => line.values));
    const interval = max <= 5 ? 1 : Math.ceil(max / 4);
    const ceiling = Math.ceil(max / interval) * interval;
    const x = index => left + index * (right - left) / last;
    const y = number => bottom - number * (bottom - top) / ceiling;
    ctx.textAlign = 'right';
    for (let value = 0; value <= ceiling; value += interval) {
      ctx.strokeStyle = '#dfe6f0';
      ctx.beginPath();
      ctx.moveTo(left, y(value));
      ctx.lineTo(right, y(value));
      ctx.stroke();
      ctx.fillStyle = '#53637b';
      ctx.fillText(settings.formatY(value), left - 5, y(value) + 4);
    }
    ctx.textAlign = 'center';
    for (const [index, label] of settings.ticks) ctx.fillText(label, x(index), height - 7);
    for (const index of settings.breaches || []) {
      ctx.fillStyle = '#fbe6e2';
      ctx.fillRect(x(index) - 2, top, 4, bottom - top);
    }
    for (const line of lines) {
      ctx.strokeStyle = line.color;
      ctx.lineWidth = 2.4;
      ctx.setLineDash(line.dash || []);
      ctx.beginPath();
      line.values.forEach((value, index) => index ? ctx.lineTo(x(index), y(value)) : ctx.moveTo(x(index), y(value)));
      ctx.stroke();
    }
  };
  draw();
  const observer = new ResizeObserver(() => {
    if (canvas.isConnected) draw();
    else observer.disconnect();
  });
  observer.observe(canvas);
}

function legend(lines) {
  return '<div class="legend">' + lines.map(line =>
    '<span class="key" style="--key:' + line.color + '">' + line.name + '</span>').join('') + '</div>';
}

function renderSimulation() {
  const model = current.simulations[$('#scale').value];
  const breaches = model.breachHours.length ? model.breachHours.map(hour).join(', ') : 'None';
  const misses = model.targetMissHours.length ? model.targetMissHours.map(hour).join(', ') : 'None';
  const lines = [
    { name: 'Fixed at peak', color: '#73829a', dash: [5, 4], values: model.needed.map(() => model.peak) },
    { name: 'Instances needed', color: '#3159d6', values: model.needed },
    { name: 'Instances serving', color: '#008d7a', values: model.actual }
  ];
  $('#scale-results').innerHTML =
    '<div class="metrics"><div class="metric"><strong>' + model.wastePercent + '%</strong><small>Fixed capacity waste</small></div>' +
    '<div class="metric"><strong>' + rupees(model.savings) + '</strong><small>Simulated monthly compute savings</small></div>' +
    '<div class="metric"><strong>' + model.breachHours.length + '</strong><small>SLA breach hours</small></div></div>' +
    '<canvas class="chart" id="scale-chart" role="img" aria-label="Instances needed, serving and fixed at peak by hour. Hourly values follow."></canvas>' +
    legend(lines) + '<p class="warn"><strong>SLA breach hours</strong> · ' + breaches + '</p>' +
    '<p class="detail">70% utilization target missed · ' + misses + '<br>Demand-matched compute savings · ' + rupees(model.demandMatchedSavings) + '</p>' +
    '<details><summary>Hourly data</summary><div class="table-wrap"><table><thead><tr><th>Hour</th><th>Req/s</th><th>Needed</th><th>Serving</th><th>Fixed peak</th><th>SLA breach</th></tr></thead><tbody>' +
    model.needed.map((value,index) => '<tr><th scope="row">' + hour(index) + '</th><td>' + current.workload.traffic[index] +
      '</td><td>' + value + '</td><td>' + model.actual[index] + '</td><td>' + model.peak + '</td><td>' +
      (model.breachHours.includes(index) ? 'Yes' : 'No') + '</td></tr>').join('') + '</tbody></table></div></details>';
  drawChart($('#scale-chart'), lines, { formatY: integer, ticks: [0,6,12,18,23].map(value => [value, hour(value)]), breaches: model.breachHours });
}

function renderBonus({ mixed, breakEven }) {
  const end = breakEven.month === null ? 36 : Math.max(36, breakEven.month);
  const steps = 12;
  const months = Array.from({ length: steps + 1 }, (_, index) => Math.round(index * end / steps));
  const lines = [
    { name: breakEven.cloud, color: '#3159d6', values: months.map(month => month * breakEven.cloudMonthly) },
    { name: 'On-premise', color: '#008d7a', values: months.map(month => breakEven.upfront + month * breakEven.running) }
  ];
  $('#bonus').innerHTML = '<h3>Reserved + on-demand</h3><p class="detail">' + mixed.reservedInstances + ' reserved ' + mixed.size +
    ' VMs with up to ' + mixed.peakOnDemandInstances + ' on-demand at peak. Estimated total <strong>' + rupees(mixed.total) +
    '/month</strong> at demand-matched capacity.</p><h3>On-premise break-even</h3><p class="detail">' +
    (breakEven.month === null ? 'On-premise stays more expensive under this workload.' :
      'On-premise first becomes cheaper in month <strong>' + integer(breakEven.month) + '</strong>.') +
    ' Compared with ' + breakEven.cloud + '.</p><canvas id="break-chart" class="chart" role="img" aria-label="Cumulative cloud and on-premise costs by month"></canvas>' + legend(lines);
  const compact = new Intl.NumberFormat('en-IN', { notation: 'compact', maximumFractionDigits: 1 });
  drawChart($('#break-chart'), lines, { left: 56, formatY: value => '₹' + compact.format(value), ticks: [0, 4, 8, 12].map(index => [index, 'M' + compact.format(months[index])]) });
}

const shapes = {
  estimator: 'M4 3h16v18H4z M8 7h8 M8 11h1m3 0h1m3 0h.1 M8 15h1m3 0h1m3 0h.1',
  compare: 'M3 6h7v14H3z M14 3h7v17h-7z',
  book: 'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
  save: 'M6 3h12v18l-6-4-6 4z',
  reset: 'M3 4v6h6 M3 10a9 9 0 1 1 2 8',
  settings: 'M3 7h4m4 0h10M3 17h10m4 0h4 M7 5h4v4H7z M13 15h4v4h-4z',
  chart: 'M4 20V10m8 10V4m8 16v-7',
  table: 'M3 4h18v16H3z M3 10h18 M3 15h18 M10 10v10',
  arrow: 'M4 12h16m-6-6 6 6-6 6',
  check: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0 M8 12l3 3 5-6',
  server: 'M3 4h18v6H3z M3 14h18v6H3z M7 7h1m-1 10h1',
  lock: 'M5 10h14v11H5z M8 10V7a4 4 0 0 1 8 0v3 M12 14v3',
  layers: 'M2 7l10-5 10 5-10 5z M2 12l10 5 10-5 M2 17l10 5 10-5',
  app: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  building: 'M3 21h18M5 21V5l10-2v18m0-12h4v12 M9 8h2m-2 4h2m-2 4h2',
  pulse: 'M2 12h5L10 4l4 16 3-8h5'
};

function icon(name) {
  return '<svg aria-hidden="true" viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d="' + shapes[name] + '"/></svg>';
}

function setupIcons() {
  const controls = ['nav a:first-child','nav a:nth-child(2)','nav a:last-child','#save','#reset','.inputs h2','#chart-view','#table-view','#rec-title','#scale-title'];
  const names = ['estimator','compare','book','save','reset','settings','chart','table','check','pulse'];
  controls.forEach((selector, index) => $(selector).insertAdjacentHTML('afterbegin', icon(names[index])));
  $('.inputs .primary').insertAdjacentHTML('beforeend', icon('arrow'));
  for (const key of ['storageGb','dataOutGb']) {
    field(key).parentElement.classList.add('unit');
    field(key).insertAdjacentHTML('afterend', '<span>GB</span>');
  }
}

function drawCloud() {
  const ctx = $('#cloud-art').getContext('2d');
  ctx.scale(2,2);
  ctx.lineJoin = 'round';
  function paint(path, fill, stroke, width = 1) {
    const shape = new Path2D(path);
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fill(shape);
    }
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = width;
      ctx.stroke(shape);
    }
  }
  for (let offset = -200; offset < 220; offset += 28) {
    paint('M0 ' + offset + 'l300 150 M300 ' + offset + 'l-300 150', null, '#d8e6ff', .7);
  }
  paint('M0 130l61-30 90 44 101-50 48 24 M28 158l48-24 M215 133l65 33', null, '#8cb5ff', 1.5);
  for (const [x,y] of [[61,100],[252,94],[28,158],[280,166]]) {
    ctx.beginPath();
    ctx.arc(x,y,3.5,0,Math.PI*2);
    ctx.fillStyle = '#4988fa';
    ctx.fill();
  }
  for (let layer = 0; layer < 3; layer++) {
    ctx.save();
    ctx.translate(150, 128 - 17 * layer);
    paint('M-77 0v10q0 3 5 6L-6 48q6 3 12 0l66-32q5-3 5-6V0Z', layer === 1 ? '#2b68ec' : '#98bbff','#5288f2');
    paint('M0 37V49L72 16q5-3 5-6V0Z',layer === 1 ? '#164cc4' : '#578ef5');
    paint('M-72 -5L-6 -37q6-3 12 0L72-5q10 5 0 10L6 37q-6 3-12 0L-72 5q-10-5 0-10Z',layer === 2 ? '#f9fcff' : '#c9deff','#689fff');
    paint('M-62 14l14 7 M-43 23l3 1.5',null,'white',2.6);
    ctx.restore();
  }
  const cloud = 'M119 103C87 103 87 62 110 58C111 20 164 10 177 45C198 38 214 55 211 72C234 82 222 103 205 103Z';
  for (let i=11;i>=0;i--) {
    ctx.save();
    ctx.translate(i,-i*.5);
    paint(cloud,i ? '#649cff' : '#ffffff','#397bef',1.5);
    ctx.restore();
  }
  paint('M140 75l11 10 20-24',null,'#2669eb',5);
}

function previewTraffic() {
  const values = readWorkload().traffic;
  const bars = $('#traffic-bars');
  if (values.length !== 24 || values.some(value => !Number.isFinite(value) || value < 0)) {
    bars.textContent = 'Enter 24 valid hourly values.';
    return;
  }
  const peak = Math.max(...values);
  bars.innerHTML = values.map((value,index) =>
    '<span title="' + hour(index) + ' · ' + value + ' req/s" style="height:' +
    (100 * value / (peak || 1)) + '%"></span>').join('');
  bars.setAttribute('aria-label', 'Peak traffic ' + peak + ' requests per second');
}

function renderEstimate(result) {
  current = result;
  $('#rec-title').innerHTML = icon('check') + 'Recommended plan';
  const { recommendation: rec, costs } = result;
  const plan = costs.find(row => row.name === result.breakEven.cloud);
  $('#recommendation').innerHTML =
    '<h3>' + plan.name + ' <span>on</span> ' + rec.deployment.toLowerCase() + ' cloud</h3>' +
    '<div class="price">' + rupees(plan.total) + '<small>/ month</small></div>' +
    '<p>' + rec.serviceReason + ' ' + rec.deploymentReason + '</p>';
  $('#scale').value = rec.service === 'IaaS' ? 'iaas' : 'paas';
  renderCosts();
  previewTraffic();
  renderSimulation();
  renderBonus(result);
  $('#save').disabled = false;
}

function renderCosts() {
  const { costs, breakEven } = current;
  const icons = ['server','lock','layers','app','building'];
  const chart = $('#chart-view').getAttribute('aria-pressed') === 'true';
  const highest = Math.max(...costs.map(row => row.total));
  const headings = chart ? ['Relative monthly cost'] : ['Compute','Storage','Transfer'];
  $('#costs').innerHTML = '<table><thead><tr><th>Option</th>' +
    headings.concat('Total').map(label => '<th class="num">' + label + '</th>').join('') +
    '</tr></thead><tbody>' + costs.map((row,index) => {
      const recommended = row.name === breakEven.cloud;
      const breakdown = chart
        ? '<td class="bar"><div><span style="width:' + (100 * row.total / highest) + '%"></span></div></td>'
        : [row.compute,row.storage,row.transfer].map(amount => '<td class="num">' + rupees(amount) + '</td>').join('');
      return '<tr class="' + (recommended ? 'chosen' : '') + '"><th scope="row">' +
        '<div class="option">' + icon(icons[index]) + '<div>' + row.name +
        (recommended ? ' <span class="pick" title="Recommended">' + icon('check') + '</span>' : '') +
        '<small>' + row.detail + '</small></div></div></th>' + breakdown +
        '<td class="num total">' + rupees(row.total) + '</td></tr>';
    }).join('') + '</tbody></table>';
}

function showShare(id) {
  const url = location.origin + '/scenario/' + id;
  $('#share').innerHTML = '<a href="' + safe(url) + '">Open saved scenario</a> <button class="secondary" type="button" id="copy">Copy link</button>';
  $('#share').hidden = false;
  $('#copy').onclick = async () => {
    try { await navigator.clipboard.writeText(url); notice('Scenario link copied.'); }
    catch { notice('Copy this scenario link: ' + url); }
  };
}

function scenarioId(value) {
  const match = idPattern.exec(value.trim());
  if (!match) throw new Error('Enter a saved scenario link or ID in each field.');
  return match[1].toLowerCase();
}

function renderComparison(left, right) {
  const rows = [
    ['Monthly users', integer(left.workload.users), integer(right.workload.users)],
    ['Peak traffic (req/s)', integer(Math.max(...left.workload.traffic)), integer(Math.max(...right.workload.traffic))],
    ['Storage (GB)', integer(left.workload.storageGb), integer(right.workload.storageGb)],
    ['Data out (GB)', integer(left.workload.dataOutGb), integer(right.workload.dataOutGb)],
    ['Service model', left.recommendation.service, right.recommendation.service],
    ['Deployment model', left.recommendation.deployment, right.recommendation.deployment],
    ...left.costs.map((cost,index) => [cost.name + ' / month', rupees(cost.total), rupees(right.costs[index].total)]),
    ['PaaS SLA breach hours', left.simulations.paas.breachHours.length, right.simulations.paas.breachHours.length],
    ['IaaS SLA breach hours', left.simulations.iaas.breachHours.length, right.simulations.iaas.breachHours.length]
  ];
  const target = $('#compare-results');
  target.innerHTML = '<div class="table-wrap"><table><thead><tr><th>Measure</th><th>' + safe(left.workload.name) +
    '</th><th>' + safe(right.workload.name) + '</th></tr></thead><tbody>' + rows.map(([name,a,b]) =>
    '<tr><th scope="row">' + safe(name) + '</th><td>' + safe(a) + '</td><td>' + safe(b) + '</td></tr>').join('') + '</tbody></table></div>';
  target.hidden = false;
}

function showRules() {
  const { rates, rules } = config;
  $('#rules-body').innerHTML = '<h2>Recommendation rules</h2><ol>' + rules.map(rule => '<li>' + safe(rule) + '</li>').join('') +
    '</ol><p>Campus residency takes priority over community governance. The five pricing rows are reference options. ' +
    'A workload with campus residency or OS-level control needs a compatible product and deployment before it can run.</p>' +
    '<h2>Capacity and billing assumptions</h2><ul>' +
    '<li>Required instances = max(' + rates.minimum + ', ceil(requests/sec ÷ (capacity × ' + rates.utilization + '))). A day starts with one running instance and repeats for ' + rates.daysPerMonth + ' days.</li>' +
    '<li>Scale-up uses the previous hour’s demand and takes ' + rates.scaleUpDelay + ' hour. PaaS can add ' + rates.paas.scaleUpStep + ' instance per hour. Scale-down is immediate. An SLA breach means traffic exceeds the running instances’ full throughput. We also report misses of the utilization target.</li>' +
    '<li>Fixed capacity waste is unused target-sized instance-hours divided by fixed peak instance-hours. Savings compare fixed and simulated compute bills. Lower spend may include hours with unmet demand, so we also report demand-matched savings.</li>' +
    '<li>Each IaaS row chooses the cheapest single VM size for that plan. On-demand and PaaS use the simulated counts. Reserved and campus options provision for peak. The mixed option sizes from required counts and assumes the peak capacity is available when needed.</li>' +
    '<li>Every row uses the same storage and transfer prices for comparison. On-premise monthly cost amortizes hardware. The break-even chart counts hardware up front and assumes the same workload and price each month, with no replacement, financing, taxes or migration costs.</li></ul>';
}

async function initialize() {
  setupIcons();
  config = await api('/api/config');
  const active = path === '/compare' || path === '/rules' ? path : '/';
  document.querySelectorAll('nav a').forEach(link => {
    if (link.getAttribute('href') === active) link.setAttribute('aria-current', 'page');
  });
  if (path === '/rules') {
    $('#rules-page').hidden = false;
    showRules();
    return;
  }
  if (path === '/compare') {
    $('#compare-page').hidden = false;
    $('#saved-list').innerHTML = recent.map(item => '<option value="' + safe(item.id) + '" label="' + safe(item.name) + '"></option>').join('');
    $('#compare-form').onsubmit = async event => {
      event.preventDefault();
      const button = event.currentTarget.querySelector('button');
      const data = new FormData(event.currentTarget);
      button.disabled = true;
      $('#compare-results').hidden = true;
      notice('Loading scenarios…');
      try {
        const results = await Promise.all(['left', 'right'].map(key => api('/api/scenarios/' + scenarioId(data.get(key)))));
        renderComparison(...results);
        notice('');
      } catch (error) { notice(error.message, true); }
      finally { button.disabled = false; }
    };
    return;
  }
  $('#estimator').hidden = false;
  drawCloud();
  for (const view of [$('#table-view'), $('#chart-view')]) {
    view.onclick = () => {
      $('#table-view').setAttribute('aria-pressed', view.id === 'table-view');
      $('#chart-view').setAttribute('aria-pressed', view.id === 'chart-view');
      if (current) renderCosts();
    };
  }
  $('#edit').onclick = () => {
    const editor = $('#editor');
    editor.hidden = !editor.hidden;
    $('#edit').setAttribute('aria-expanded', !editor.hidden);
    $('#edit').textContent = editor.hidden ? 'Edit values' : 'Done';
    if (!editor.hidden) field('traffic').focus();
  };
  form.onreset = () => queueMicrotask(() => {
    setWorkload({traffic:config.templates['College ERP']});
    if (!$('#editor').hidden) $('#edit').click();
    form.requestSubmit();
  });
  form.oninput = () => {
    $('#save').disabled = true;
    $('#share').hidden = true;
    notice('');
    $('#rec-title').innerHTML = icon('check') + 'Previous estimate · Update to refresh';
  };
  for (const name of Object.keys(config.templates)) $('#template').add(new Option(name, name));
  setWorkload({ traffic: config.templates['College ERP'] });
  $('#template').onchange = event => {
    const template = event.target.value;
    if (!template) {
      if ($('#editor').hidden) $('#edit').click();
      return;
    }
    field('traffic').value = config.templates[template].join(', ');
    field('name').value = template;
    previewTraffic();
  };
  field('traffic').oninput = () => { $('#template').value = ''; previewTraffic(); };
  field('campusOnly').onchange = () => { $('#public-option').hidden = !field('campusOnly').checked; };
  $('#scale').onchange = () => { if (current) renderSimulation(); };
  form.onsubmit = async event => {
    event.preventDefault();
    const button = form.querySelector('button[type=submit]');
    button.disabled = true;
    $('#save').disabled = true;
    $('#share').hidden = true;
    notice('');
    try {
      const result = await api('/api/estimate', readWorkload());
      renderEstimate(result);
      notice('');
      if (matchMedia('(max-width: 760px)').matches) $('.recommendation').scrollIntoView();
    }
    catch (error) { notice(error.message, true); }
    finally { button.disabled = false; }
  };
  $('#save').onclick = async () => {
    const button = $('#save');
    button.disabled = true;
    const { workload } = current;
    try {
      const { id } = await api('/api/scenarios', workload);
      recent = [{ id, name: workload.name }, ...recent].slice(0, 12);
      try { localStorage.setItem('cloudwise-recent', JSON.stringify(recent)); } catch {}
      showShare(id);
      notice('Scenario saved.');
    } catch (error) { notice(error.message, true); }
    finally { button.disabled = false; }
  };
  if (path.startsWith('/scenario/')) {
    try {
      const id = scenarioId(path);
      const result = await api('/api/scenarios/' + id);
      setWorkload(result.workload);
      renderEstimate(result);
      showShare(id);
    } catch (error) { notice(error.message, true); }
  } else {
    renderEstimate(await api('/api/estimate', readWorkload()));
  }
}

initialize().catch(error => notice(error.message || 'CloudWise could not start.', true));
