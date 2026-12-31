// Chart-only PDF report for the package currently on screen.
// jsPDF is fetched on first click only, so normal page loads stay unchanged.
(() => {
  const JSPDF_URL = "https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js";

  const INK = [23, 23, 23];
  const MUTED = [90, 90, 90];
  const PAPER = [255, 255, 255];
  const PANEL = [255, 174, 92];
  const ACCENT = [61, 199, 245];

  // Landscape A4: time series read better wide, and each view gets its own page.
  const PAGE = { width: 297, height: 210, margin: 14, footer: 196 };
  const LEFT = PAGE.margin;
  const RIGHT = PAGE.width - PAGE.margin;
  const WIDTH = RIGHT - LEFT;

  const CHART = { width: 1920, height: 915 };
  const CHART_RATIO = CHART.width / CHART.height;
  const CAPTION_Y = PAGE.margin + 40;

  const button = document.getElementById("download-report");
  const statusEl = document.getElementById("report-status");
  if (!button || !statusEl) return;

  const isoDay = d => new Date(d).toISOString().slice(0, 10);
  const num = n => Number(n).toLocaleString("en-US");

  /* ---------- typography helpers ---------- */

  function mono(doc, size, style = "normal") {
    doc.setFont("courier", style);
    doc.setFontSize(size);
  }

  function sans(doc, size, style = "normal") {
    doc.setFont("helvetica", style);
    doc.setFontSize(size);
  }

  // Shrinks the font until the text fits the given width.
  function fitFont(doc, value, maxWidth, size, family = "helvetica", style = "bold") {
    doc.setFont(family, style);
    doc.setFontSize(size);
    let current = size;
    while (current > 5.5 && doc.getTextWidth(value) > maxWidth) {
      current -= 0.5;
      doc.setFontSize(current);
    }
  }

  /* ---------- page sections ---------- */

  function drawHeader(doc, snap, label, generated) {
    const top = PAGE.margin;

    doc.setFillColor(...PANEL);
    doc.setDrawColor(...INK);
    doc.setLineWidth(0.6);
    doc.rect(LEFT, top, WIDTH, 29, "FD");

    doc.setFillColor(...ACCENT);
    doc.rect(LEFT + 6, top + 9, 8, 8, "F");

    doc.setTextColor(...INK);
    mono(doc, 6.4, "bold");
    doc.setCharSpace(0.6);
    doc.text("NPM DOWNLOAD REPORT", LEFT + 19, top + 14);
    doc.setCharSpace(0);

    fitFont(doc, snap.name, WIDTH - 110, 17);
    doc.text(snap.name, LEFT + 6, top + 23);

    mono(doc, 7, "bold");
    doc.setCharSpace(0.4);
    doc.text(label.toUpperCase(), RIGHT - 6, top + 14, { align: "right" });
    doc.setCharSpace(0);
    mono(doc, 6.4);
    doc.text(isoDay(generated), RIGHT - 6, top + 21, { align: "right" });
  }

  // Opening page: the headline figures, before any chart.
  function drawSummaryPage(doc, snap, generated) {
    drawHeader(doc, snap, "Summary", generated);

    const metaY = PAGE.margin + 42;
    mono(doc, 6.4, "bold");
    doc.setTextColor(...MUTED);
    doc.setCharSpace(0.5);
    doc.text("FIRST RELEASED", LEFT, metaY);
    doc.setCharSpace(0);
    sans(doc, 13, "bold");
    doc.setTextColor(...INK);
    doc.text(isoDay(snap.created), LEFT, metaY + 7);

    if (!snap.stats) return;

    const tiles = [
      { label: "Total downloads", value: num(snap.stats.total), note: `${num(snap.stats.days)} days recorded` },
      { label: "Last 30 days", value: num(snap.stats.last30), note: `to ${snap.stats.lastDay}` },
      { label: "Peak day", value: num(snap.stats.peak), note: snap.stats.peakDay },
      { label: "Daily average", value: num(snap.stats.average), note: "across all days" }
    ];

    const gap = 5;
    const tileW = (WIDTH - gap) / 2;
    const tileH = 54;
    const rowGap = 6;
    const gridTop = PAGE.margin + 58;

    tiles.forEach((tile, index) => {
      const x = LEFT + (index % 2) * (tileW + gap);
      const y = gridTop + Math.floor(index / 2) * (tileH + rowGap);

      doc.setFillColor(...PAPER);
      doc.setDrawColor(...INK);
      doc.setLineWidth(0.5);
      doc.rect(x, y, tileW, tileH, "FD");
      doc.setFillColor(...ACCENT);
      doc.rect(x, y, tileW, 3, "F");

      doc.setTextColor(...INK);
      fitFont(doc, tile.value, tileW - 12, 36);
      doc.text(tile.value, x + 6, y + 32);

      mono(doc, 7, "bold");
      doc.setCharSpace(0.4);
      doc.text(tile.label.toUpperCase(), x + 6, y + 42);
      doc.setCharSpace(0);

      mono(doc, 6.4);
      doc.setTextColor(...MUTED);
      doc.text(tile.note, x + 6, y + 48);
    });
  }

  function drawCaption(doc, view) {
    sans(doc, 12, "bold");
    doc.setTextColor(...INK);
    doc.text(`Downloads ${view.label.toLowerCase()}`, LEFT, CAPTION_Y);

    mono(doc, 6.6, "bold");
    doc.setTextColor(...MUTED);
    doc.setCharSpace(0.3);
    doc.text((view.range || "").toUpperCase(), RIGHT, CAPTION_Y, { align: "right" });
    doc.setCharSpace(0);
  }

  function drawChart(doc, image) {
    const top = CAPTION_Y + 5;
    const height = WIDTH / CHART_RATIO;

    doc.setDrawColor(...INK);
    doc.setLineWidth(0.5);
    doc.rect(LEFT, top, WIDTH, height, "S");
    doc.addImage(image, "PNG", LEFT + 0.7, top + 0.7, WIDTH - 1.4, height - 1.4);
  }

  function drawMissingChart(doc, message) {
    const top = CAPTION_Y + 5;
    doc.setDrawColor(...INK);
    doc.setLineWidth(0.4);
    doc.rect(LEFT, top, WIDTH, 42, "S");

    mono(doc, 8.5);
    doc.setTextColor(...MUTED);
    doc.text(message, LEFT + WIDTH / 2, top + 23, { align: "center" });
  }

  function drawViewPage(doc, snap, view, image, generated) {
    drawHeader(doc, snap, view.label, generated);
    drawCaption(doc, view);
    if (image) {
      drawChart(doc, image);
    } else {
      drawMissingChart(doc, `${view.label} data is not available for this package.`);
    }
  }

  function stampFooters(doc) {
    const pages = doc.getNumberOfPages();
    for (let page = 1; page <= pages; page++) {
      doc.setPage(page);
      doc.setDrawColor(...INK);
      doc.setLineWidth(0.3);
      doc.line(LEFT, PAGE.footer, RIGHT, PAGE.footer);

      mono(doc, 5.8, "bold");
      doc.setTextColor(...MUTED);
      doc.setCharSpace(0.3);
      doc.text("NPM-STATS.JS.ORG", LEFT, PAGE.footer + 4);
      doc.text(`PAGE ${page} OF ${pages}`, RIGHT, PAGE.footer + 4, { align: "right" });
      doc.setCharSpace(0);
    }
  }

  function createReport(doc, snap, images) {
    const generated = new Date();
    doc.setProperties({
      title: `${snap.name} download report`,
      subject: "npm package download statistics",
      creator: "npm-stats.js.org"
    });

    drawSummaryPage(doc, snap, generated);

    snap.views.forEach(view => {
      doc.addPage();
      drawViewPage(doc, snap, view, images[view.id], generated);
    });

    stampFooters(doc);
  }

  /* ---------- library loading, status and file name ---------- */

  let library = null;

  function loadLibrary() {
    if (window.jspdf && window.jspdf.jsPDF) return Promise.resolve(window.jspdf.jsPDF);
    if (library) return library;
    library = new Promise((resolve, reject) => {
      const tag = document.createElement("script");
      tag.src = JSPDF_URL;
      tag.async = true;
      tag.onload = () => (window.jspdf && window.jspdf.jsPDF)
        ? resolve(window.jspdf.jsPDF)
        : reject(new Error("The PDF library did not load."));
      tag.onerror = () => {
        library = null;
        reject(new Error("Could not load the PDF library. Check your connection and try again."));
      };
      document.head.append(tag);
    });
    return library;
  }

  let statusTimer;
  function setStatus(message, sticky) {
    statusEl.textContent = message;
    clearTimeout(statusTimer);
    if (message && !sticky) {
      statusTimer = setTimeout(() => { statusEl.textContent = ""; }, 6000);
    }
  }

  function fileName(name) {
    const clean = name.replace(/^@/, "").replace(/[^a-z0-9._-]+/gi, "-");
    return `npm-stats-${clean}-${isoDay(new Date())}.pdf`;
  }

  async function drawCharts(snap) {
    const images = {};
    for (const view of snap.views) {
      if (!view.ready) continue;
      images[view.id] = await window.npmStatsApp.renderChartImage(view.id, CHART.width, CHART.height);
    }
    return images;
  }

  async function download() {
    const app = window.npmStatsApp;
    const snap = app && app.snapshot();
    if (!snap || !snap.views.length) {
      setStatus("Search for a package first.", true);
      return;
    }

    button.disabled = true;
    button.setAttribute("aria-busy", "true");
    setStatus("Building your PDF…", true);

    try {
      const JsPDF = await loadLibrary();
      const images = await drawCharts(snap);
      const doc = new JsPDF({ unit: "mm", format: "a4", orientation: "landscape", compress: true });
      createReport(doc, snap, images);
      doc.save(fileName(snap.name));
      setStatus(`Saved ${snap.name} charts.`);
    } catch (error) {
      setStatus((error && error.message) || "The report could not be generated. Try again.", true);
    } finally {
      button.disabled = false;
      button.removeAttribute("aria-busy");
    }
  }

  button.addEventListener("click", download);
})();
