const $ = id => document.getElementById(id);
const DAY = 864e5;
const fmt = n => n.toLocaleString();
const iso = d => new Date(d).toISOString().slice(0, 10);
let data, chart, view = "daily";

async function getJSON(url, tries = 4) {
  const res = await fetch(url);
  if (res.status === 429 && tries > 0) {
    await new Promise(r => setTimeout(r, (5 - tries) * 2000));
    return getJSON(url, tries - 1);
  }
  if (!res.ok) {
    throw new Error(res.status === 404 ? "Package not found. Check the spelling."
      : res.status === 429 ? "npm is rate limiting you. Wait a minute and try again."
      : "npm returned error " + res.status + ".");
  }
  return res.json();
}

// The API returns at most about 18 months per request, so fetch in chunks.
async function getDaily(name, from) {
  const days = [];
  const end = Date.now() - DAY;
  for (let start = from; start <= end; start += 540 * DAY) {
    const stop = Math.min(start + 539 * DAY, end);
    $("status").textContent = `Loading downloads from ${iso(start)}…`;
    const part = await getJSON(`https://api.npmjs.org/downloads/range/${iso(start)}:${iso(stop)}/${name}`);
    days.push(...part.downloads);
  }
  return days;
}

async function load(name) {
  const meta = await getJSON("https://registry.npmjs.org/" + name.replace("/", "%2F"));
  const created = Date.parse(meta.time.created);
  const from = Math.max(created, Date.parse("2015-01-10"));
  const daily = await getDaily(name, Date.parse(iso(from)));

  let versions = null;
  try {
    const v = await getJSON(`https://api.npmjs.org/versions/${name.replace("/", "%2F")}/last-week`);
    versions = Object.entries(v.downloads)
      .map(([version, count]) => ({ version, count, date: meta.time[version] }))
      .sort((a, b) => b.count - a.count);
  } catch (e) { console.warn(e); }

  const months = {};
  for (const d of daily) {
    const m = d.day.slice(0, 7);
    months[m] = (months[m] || 0) + d.downloads;
  }
  return { name, created, daily, months: Object.entries(months), versions };
}

function rowsFor(v) {
  return {
    daily: () => data.daily.map(d => [d.day, d.downloads]),
    monthly: () => data.months,
    versions: () => (data.versions || []).map(v => [v.version, v.date ? iso(v.date) : "", v.count])
  }[v]();
}

// Column headers plus rows in display order (newest first for the date views).
function tableModel(rows) {
  return {
    heads: view === "versions" ? ["Version", "Released", "Downloads (7 days)"]
      : [view === "daily" ? "Day" : "Month", "Downloads"],
    rows: view === "versions" ? rows : [...rows].reverse()
  };
}

function render() {
  const rows = rowsFor(view);
  const { heads, rows: tableRows } = tableModel(rows);

  $("note").textContent = {
    daily: data.created < Date.parse("2015-01-10")
      ? "npm has no download data before 10 January 2015."
      : "Every day since the first release.",
    monthly: "The first and current months may be partial.",
    versions: data.versions
      ? "Last 7 days only: npm does not publish all-time totals per version. The chart shows the top 20."
      : "Version data could not be loaded. Try searching again."
  }[view];

  document.querySelector("thead").innerHTML = "<tr>" + heads.map(h => `<th>${h}</th>`).join("") + "</tr>";
  document.querySelector("tbody").innerHTML = tableRows.map(r =>
    "<tr>" + r.map(c => `<td>${typeof c === "number" ? fmt(c) : c}</td>`).join("") + "</tr>").join("");

  chart?.destroy();
  chart = buildChart($("chart"), view);
}

// One chart spec per view, shared by the on-page chart and the PDF charts so
// the two can never drift apart.
function chartSpec(v) {
  const rows = rowsFor(v);
  const points = v === "versions" ? rows.slice(0, 20) : rows;
  return {
    type: v === "daily" ? "line" : "bar",
    labels: points.map(r => r[0]),
    values: points.map(r => r[r.length - 1])
  };
}

function buildChart(target, v, print = false) {
  const spec = chartSpec(v);
  const css = getComputedStyle(document.documentElement);
  const color = k => css.getPropertyValue(k).trim();
  const tickFont = print ? { size: 21, weight: 700, family: "JetBrains Mono, monospace" } : undefined;

  return new Chart(target, {
    type: spec.type,
    data: {
      labels: spec.labels,
      datasets: [{
        label: "Downloads",
        data: spec.values,
        backgroundColor: color("--accent"),
        borderColor: color("--line"),
        borderWidth: print ? 2 : 1,
        pointRadius: 0
      }]
    },
    options: {
      maintainAspectRatio: false,
      animation: false,
      responsive: !print,
      devicePixelRatio: print ? 1 : undefined,
      layout: { padding: print ? { top: 12, right: 12, bottom: 8, left: 4 } : 0 },
      interaction: { mode: "index", intersect: false },
      plugins: { legend: { display: false } },
      scales: {
        x: {
          ticks: { color: color("--muted"), maxTicksLimit: v === "versions" ? 20 : 10, font: tickFont, padding: print ? 8 : 3 },
          grid: { display: false }
        },
        y: {
          beginAtZero: true,
          ticks: {
            color: color("--muted"),
            font: tickFont,
            padding: print ? 8 : 3,
            callback: n => Intl.NumberFormat("en", { notation: "compact" }).format(n)
          },
          grid: { color: print ? "#DDDDDD" : color("--line"), lineWidth: print ? 1.5 : 1 }
        }
      }
    }
  });
}

// Draws any view at print resolution off-screen and returns a flat PNG,
// so the PDF can carry all three charts while the page keeps showing one.
async function renderChartImage(v, width, height, background = "#FFFFFF") {
  const holder = document.createElement("div");
  holder.setAttribute("aria-hidden", "true");
  holder.style.cssText = `position:absolute;left:-10000px;top:0;width:${width}px;height:${height}px;overflow:hidden;pointer-events:none;`;

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  holder.append(canvas);
  document.body.append(holder);

  let instance;
  try {
    instance = buildChart(canvas, v, true);
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));

    const flat = document.createElement("canvas");
    flat.width = width;
    flat.height = height;
    const ctx = flat.getContext("2d");
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(canvas, 0, 0);
    return flat.toDataURL("image/png");
  } finally {
    instance?.destroy();
    holder.remove();
  }
}


$("search").addEventListener("submit", async e => {
  e.preventDefault();
  const name = $("pkg").value.trim().toLowerCase();
  if (!name) return;
  $("go").disabled = true;
  $("results").hidden = true;
  $("status").textContent = "Looking up the package…";
  try {
    data = await load(name);
    const total = data.daily.reduce((s, d) => s + d.downloads, 0);
    $("name").textContent = data.name;
    const npmPath = data.name.split("/").map((part, i) =>
      i === 0 && part.startsWith("@") ? "@" + encodeURIComponent(part.slice(1)) : encodeURIComponent(part)
    ).join("/");
    $("npm-link").href = "https://www.npmjs.com/package/" + npmPath;
    $("npm-link").setAttribute("aria-label", `View ${data.name} on npm`);
    const summary = $("summary");
    summary.textContent = `First released ${iso(data.created)}. `;
    const count = document.createElement("span");
    count.className = "downloads-count";
    count.textContent = fmt(total);
    summary.append(count, " downloads recorded.");
    $("results").hidden = false;
    $("default-packages").hidden = true;
    $("status").textContent = "";
    render();
  } catch (err) {
    $("status").textContent = err.message;
  } finally {
    $("go").disabled = false;
  }
});

$("default-packages").addEventListener("click", e => {
  const pkg = e.target.closest(".default-pkg")?.dataset.pkg;
  if (!pkg || $("go").disabled) return;
  $("pkg").value = pkg;
  $("search").requestSubmit();
});

document.querySelector("nav").addEventListener("click", e => {
  const v = e.target.dataset.view;
  if (!v) return;
  view = v;
  document.querySelectorAll("nav button").forEach(b => b.setAttribute("aria-pressed", b === e.target));
  render();
});

const VIEW_NAMES = { daily: "Per day", monthly: "Per month", versions: "Per version" };

// Headline figures for the report, derived from the daily series.
function summaryStats() {
  const daily = data.daily;
  if (!daily.length) return null;
  const total = daily.reduce((sum, d) => sum + d.downloads, 0);
  const peak = daily.reduce((a, b) => (b.downloads > a.downloads ? b : a), daily[0]);
  return {
    total,
    last30: daily.slice(-30).reduce((sum, d) => sum + d.downloads, 0),
    lastDay: daily[daily.length - 1].day,
    peak: peak.downloads,
    peakDay: peak.day,
    average: Math.round(total / daily.length),
    days: daily.length
  };
}

function viewRange(v) {
  const rows = rowsFor(v);
  if (!rows.length) return "No data";
  if (v === "versions") {
    const count = Math.min(rows.length, 20);
    return `Last 7 days, top ${count} ${count === 1 ? "version" : "versions"}`;
  }
  return `${rows[0][0]} to ${rows[rows.length - 1][0]}`;
}

// Read-only view of the loaded package, consumed by report.js to build the PDF.
window.npmStatsApp = {
  snapshot() {
    if (!data) return null;
    return {
      name: data.name,
      created: data.created,
      stats: summaryStats(),
      views: Object.keys(VIEW_NAMES).map(id => ({
        id,
        label: VIEW_NAMES[id],
        range: viewRange(id),
        ready: id !== "versions" || !!data.versions
      }))
    };
  },
  renderChartImage
};

