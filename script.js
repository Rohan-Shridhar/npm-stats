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

function render() {
  const rows = {
    daily: () => data.daily.map(d => [d.day, d.downloads]),
    monthly: () => data.months,
    versions: () => (data.versions || []).map(v => [v.version, v.date ? iso(v.date) : "", v.count])
  }[view]();

  $("note").textContent = {
    daily: data.created < Date.parse("2015-01-10")
      ? "npm has no download data before 10 January 2015."
      : "Every day since the first release.",
    monthly: "The first and current months may be partial.",
    versions: data.versions
      ? "Last 7 days only: npm does not publish all-time totals per version. The chart shows the top 20."
      : "Version data could not be loaded. Try searching again."
  }[view];

  const heads = view === "versions" ? ["Version", "Released", "Downloads (7 days)"]
    : [view === "daily" ? "Day" : "Month", "Downloads"];
  document.querySelector("thead").innerHTML = "<tr>" + heads.map(h => `<th>${h}</th>`).join("") + "</tr>";
  const list = view === "versions" ? rows : [...rows].reverse();
  document.querySelector("tbody").innerHTML = list.map(r =>
    "<tr>" + r.map(c => `<td>${typeof c === "number" ? fmt(c) : c}</td>`).join("") + "</tr>").join("");

  const points = view === "versions" ? rows.slice(0, 20) : rows;
  const css = getComputedStyle(document.documentElement);
  const color = k => css.getPropertyValue(k).trim();
  chart?.destroy();
  chart = new Chart($("chart"), {
    type: view === "daily" ? "line" : "bar",
    data: {
      labels: points.map(r => r[0]),
      datasets: [{ label: "Downloads", data: points.map(r => r[r.length - 1]),
        backgroundColor: color("--accent"), borderColor: color("--accent"), borderWidth: 1, pointRadius: 0 }]
    },
    options: {
      maintainAspectRatio: false,
      animation: false,
      interaction: { mode: "index", intersect: false },
      plugins: { legend: { display: false } },
      scales: {
        x: { ticks: { color: color("--muted"), maxTicksLimit: view === "versions" ? 20 : 10 }, grid: { display: false } },
        y: { beginAtZero: true, ticks: { color: color("--muted"), callback: v => Intl.NumberFormat("en", { notation: "compact" }).format(v) }, grid: { color: color("--line") } }
      }
    }
  });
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
    $("status").textContent = "";
    render();
  } catch (err) {
    $("status").textContent = err.message;
  } finally {
    $("go").disabled = false;
  }
});

document.querySelector("nav").addEventListener("click", e => {
  const v = e.target.dataset.view;
  if (!v) return;
  view = v;
  document.querySelectorAll("nav button").forEach(b => b.setAttribute("aria-pressed", b === e.target));
  render();
});
