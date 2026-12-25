import React, { useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import "./styles/app.css";
import { messages } from "./i18n.js";
import OverviewPage from "./pages/OverviewPage.jsx";
import RiskAnalysisPage from "./pages/RiskAnalysisPage.jsx";
import DeliveryPlanPage from "./pages/DeliveryPlanPage.jsx";
import TrendsPage from "./pages/TrendsPage.jsx";
import SegmentsPage from "./pages/SegmentsPage.jsx";
import CorporatePage from "./pages/CorporatePage.jsx";
import WatchlistPage from "./pages/WatchlistPage.jsx";
import InterventionsPage from "./pages/InterventionsPage.jsx";
import { addMissing, deadline } from "./tasks.js";
import { deliveryWindow } from "./deliveryDates.js";

const watchlistStorageKey = "operasyon-radar-watchlist";
const orderKey = (order) => JSON.stringify([order.order_id, order.order_date]);
const emptyOrders = [];
const defaultFollowUp = { status: "pending", note: "" };

function compareRisk(previousOrders, nextOrders) {
  const previousByKey = new Map(previousOrders.map((order) => [orderKey(order), order]));
  return nextOrders.flatMap((order) => {
    const previous = previousByKey.get(orderKey(order));
    if (!previous || (previous.level === "Yüksek") === (order.level === "Yüksek")) return [];
    return [{ order, previous, enteredHighRisk: order.level === "Yüksek" }];
  }).sort((a, b) => Number(b.enteredHighRisk) - Number(a.enteredHighRisk) || b.order.risk - a.order.risk);
}

function readWatchlist() {
  try {
    const saved = JSON.parse(localStorage.getItem(watchlistStorageKey));
    const entries = Array.isArray(saved) ? saved : [];
    return new Map(entries.map((entry) =>
      typeof entry === "string" ? [entry, defaultFollowUp] : entry,
    ));
  } catch {
    return new Map();
  }
}

async function api(path, options, language) {
  const fallback = messages[language].apiError;
  let response;
  let body;
  try {
    response = await fetch("/api" + path, options);
    body = await response.json();
  } catch {
    throw new Error(fallback);
  }
  if (!response.ok)
    throw new Error(
      typeof body?.detail === "string" ? body.detail : fallback,
    );
  return body;
}

function App() {
  const [language, setLanguage] = useState(() =>
      localStorage.getItem("operasyon-radar-language") === "en" ? "en" : "tr",
    ),
    [data, setData] = useState(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(true),
    [page, setPage] = useState("overview"),
    [menuOpen, setMenuOpen] = useState(false),
    [filter, setFilter] = useState("all"),
    [query, setQuery] = useState(""),
    [dateFrom, setDateFrom] = useState(""),
    [dateTo, setDateTo] = useState(""),
    [sortBy, setSortBy] = useState("risk"),
    [selected, setSelected] = useState(null);
  const [watchlist, setWatchlist] = useState(readWatchlist);
  const [riskChanges, setRiskChanges] = useState(null);
  const t = messages[language];

  useEffect(() => {
    localStorage.setItem(watchlistStorageKey, JSON.stringify([...watchlist]));
  }, [watchlist]);

  function isWatched(order) {
    return watchlist.has(orderKey(order));
  }

  function getFollowUp(order) {
    return watchlist.get(orderKey(order));
  }

  function toggleWatch(order) {
    const key = orderKey(order);
    setWatchlist((previous) => {
      const next = new Map(previous);
      if (next.has(key)) next.delete(key);
      else next.set(key, defaultFollowUp);
      return next;
    });
  }

  function updateFollowUp(order, changes) {
    const key = orderKey(order);
    setWatchlist((previous) => {
      if (!previous.has(key)) return previous;
      const next = new Map(previous);
      next.set(key, { ...previous.get(key), ...changes });
      return next;
    });
  }

  useEffect(() => {
    localStorage.setItem("operasyon-radar-language", language);
    document.documentElement.lang = language;
  }, [language]);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const trigger = document.querySelector(".mobile-menu-toggle");
    const desktop = window.matchMedia("(min-width: 761px)");
    const close = () => setMenuOpen(false);
    desktop.addEventListener("change", close);
    document.querySelector(".close-menu").focus();
    function closeOnEscape(event) {
      if (event.key === "Escape") setMenuOpen(false);
    }
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      window.removeEventListener("keydown", closeOnEscape);
      desktop.removeEventListener("change", close);
      trigger.focus({ preventScroll: true });
    };
  }, [menuOpen]);

  async function refresh(compareWithCurrent = false) {
    const nextData = await api("/dashboard", undefined, language);
    setRiskChanges(compareWithCurrent && data ? compareRisk(data.orders, nextData.orders) : null);
    setData(nextData);
    setSelected(null);
  }

  useEffect(() => {
    run(() => refresh());
  }, []);

  async function run(action) {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  function upload(event, path, preserve = false) {
    const file = event.target.files[0];
    event.target.value = "";
    if (!file) return;
    run(async () => {
      const body = new FormData();
      body.append("file", file);
      const options = { method: "POST", body };
      if (path === "/orders") {
        path += "?mode=" + (preserve ? "merge" : "replace");
        const preview = await api(path + "&preview=true&expected=" + data.revision, options, language);
        const distribution = [ "high", "medium", "low" ]
          .map(level => t[level] + " " + preview[level]).join(" · ");
        const changes = ["added", "updated", "removed", "unchanged", "outside_range"]
          .map(key => t[key] + " " + preview[key]).join("\n");
        const message = (preserve ? t.confirmMerge : t.confirmOrders)
          .replace("{current}", preview.current).replace("{count}", preview.count);
        if (!window.confirm([file.name, changes, distribution, message].join("\n\n"))) return;
        path += "&expected=" + preview.revision;
      } else {
        const effect = preserve ? t.rescoreOrders : t.clearOrders;
        if (!window.confirm([file.name, effect + " (" + data.orders.length + ")", t.confirmTraining].join("\n\n"))) return;
        path += "?keep_orders=" + preserve + "&expected=" + data.revision;
      }
      await api(path, options, language);
      await refresh(true);
    });
  }

  const rows = data?.orders || emptyOrders;
  const watchedRows = useMemo(() => watchlist.size ? rows.filter(isWatched) : emptyOrders, [rows, watchlist]);
  const [today, setToday] = useState(() => deliveryWindow().today);
  useEffect(() => {
    const timer = setInterval(() => setToday(deliveryWindow().today), 60000);
    return () => clearInterval(timer);
  }, []);
  const overdue = watchedRows.filter(order => deadline(getFollowUp(order), today) === "overdue").length;
  const shown = useMemo(() => rows.filter(
    (order) =>
      (filter === "all" || order.level === ({ high: "Yüksek", medium: "Orta", low: "Düşük" }[filter])) &&
      (!dateFrom || order.order_date >= dateFrom) &&
      (!dateTo || order.order_date <= dateTo) &&
      order.order_id.toLowerCase().includes(query.trim().toLowerCase()),
  ).sort((a, b) => {
    if (sortBy === "date-newest") return b.order_date.localeCompare(a.order_date);
    if (sortBy === "date-oldest") return a.order_date.localeCompare(b.order_date);
    if (sortBy === "order-id") return a.order_id.localeCompare(b.order_id);
    return b.risk - a.risk;
  }), [rows, filter, dateFrom, dateTo, query, sortBy]);
  const pageTitles = {
    overview: [t.eyebrow, t.title, t.subtitle],
    analysis: [t.analysisEyebrow, t.analysisTitle, t.analysisSubtitle],
    schedule: [t.scheduleEyebrow, t.scheduleTitle, t.scheduleSubtitle],
    trends: [t.trendsEyebrow, t.trendsTitle, t.trendsSubtitle],
    segments: [t.segmentsEyebrow, t.segmentsTitle, t.segmentsSubtitle],
    watchlist: [t.workspace, t.watchlist, t.watchlistSubtitle],
    interventions: [t.workspace, t.interventions, t.interventionsSubtitle],
    corporate: [t.corporateEyebrow, t.corporateTitle, t.corporateSubtitle],
    about: [t.aboutEyebrow, t.aboutTitle, t.aboutSubtitle],
    contact: [t.contactEyebrow, t.contactTitle, t.contactSubtitle],
    privacy: [t.privacyEyebrow, t.privacyTitle, t.privacySubtitle],
    terms: [t.termsEyebrow, t.termsTitle, t.termsSubtitle],
  }[page];
  const isCorporatePage = ["corporate", "about", "contact", "privacy", "terms"].includes(page);

  function navigate(nextPage) {
    window.scrollTo(0, 0);
    setPage(nextPage);
    setMenuOpen(false);
    setSelected(null);
  }

  function openOrder(order) {
    setSelected(order);
    setPage("overview");
  }

  return (
    <div className="shell">
      <aside id="page-sidebar" className={menuOpen ? "sidebar sidebar-open" : "sidebar"} aria-label={t.pageNavigation}>
        <button className="close-menu" onClick={() => setMenuOpen(false)} aria-label={t.closeMenu}>×</button>
        <div className="brand"><span className="logo">◎</span> operasyon<span>radar</span></div>
        <div className="language-switch" role="group" aria-label={language === "en" ? "Language" : "Dil"}>
          <button className={language === "tr" ? "selected" : ""} onClick={() => setLanguage("tr")} aria-pressed={language === "tr"}>TR</button>
          <button className={language === "en" ? "selected" : ""} onClick={() => setLanguage("en")} aria-pressed={language === "en"}>EN</button>
        </div>
        <div className="workspace">{t.workspace}</div>
        <nav className="sidebar-nav" aria-label={t.pageNavigation}>
          <button className={`nav ${page === "overview" ? "active" : ""}`} aria-current={page === "overview" ? "page" : undefined} onClick={() => navigate("overview")}>◫ {t.overview}</button>
          <button className={`nav ${page === "analysis" ? "active" : ""}`} aria-current={page === "analysis" ? "page" : undefined} onClick={() => navigate("analysis")}>↗ {t.risks}</button>
          <button className={`nav ${page === "schedule" ? "active" : ""}`} aria-current={page === "schedule" ? "page" : undefined} onClick={() => navigate("schedule")}>▦ {t.deliveryPlan}</button>
          <button className={`nav ${page === "trends" ? "active" : ""}`} aria-current={page === "trends" ? "page" : undefined} onClick={() => navigate("trends")}>⌁ {t.trends}</button>
          <button className={`nav ${page === "segments" ? "active" : ""}`} aria-current={page === "segments" ? "page" : undefined} onClick={() => navigate("segments")}>▤ {t.segments}</button>
          <button className={`nav ${page === "watchlist" ? "active" : ""}`} aria-current={page === "watchlist" ? "page" : undefined} onClick={() => navigate("watchlist")}>☆ {t.watchlist} {overdue > 0 && <span className="late-count" title={t.overdue} aria-label={t.overdue}>{overdue}</span>}</button>
          <button className={`nav ${page === "interventions" ? "active" : ""}`} aria-current={page === "interventions" ? "page" : undefined} onClick={() => navigate("interventions")}>✓ {t.interventions}</button>
        </nav>
        <nav className="sidebar-nav" aria-label={t.corporateNavigation}>
          <button className={`nav ${isCorporatePage ? "active" : ""}`} aria-current={isCorporatePage ? "page" : undefined} onClick={() => navigate("corporate")}>◎ {t.corporate}</button>
        </nav>
        <div className="aside-note">{t.local}<br /><strong>React + Python + Ollama</strong></div>
      </aside>
      {menuOpen && <button className="sidebar-backdrop" aria-label={t.closeMenu} onClick={() => setMenuOpen(false)} />}
      <main inert={menuOpen}>
        <header>
          <div className="page-heading">
            <button
              className="mobile-menu-toggle"
              aria-label={menuOpen ? t.closeMenu : t.openMenu}
              aria-expanded={menuOpen}
              aria-controls="page-sidebar"
              onClick={() => setMenuOpen(!menuOpen)}
            >
              <span className="menu-icon" aria-hidden="true"><span /><span /><span /></span>
            </button>
            <div>
              <small>{pageTitles[0]}</small>
              <h1>{pageTitles[1]}</h1>
              <p>{pageTitles[2]}</p>
            </div>
          </div>
          <div className="header-actions">
            <div className="language-switch mobile-language" role="group" aria-label={language === "en" ? "Language" : "Dil"}>
              <button className={language === "tr" ? "selected" : ""} onClick={() => setLanguage("tr")} aria-pressed={language === "tr"}>TR</button>
              <button className={language === "en" ? "selected" : ""} onClick={() => setLanguage("en")} aria-pressed={language === "en"}>EN</button>
            </div>
            {!isCorporatePage && <button disabled={busy || !data} onClick={() => run(async () => {
              if (!window.confirm(t.confirmDemo)) return;
              await api("/demo?expected=" + data.revision, { method: "POST" }, language);
              await refresh();
            })}>{t.refreshDemo}</button>}
          </div>
        </header>
        {error && <div role="alert" className="error">{error}</div>}
        {busy && <div role="status" className="notice">{data ? t.busy : t.loadingDashboard}</div>}
        {!isCorporatePage && !data && !busy && (
          <button onClick={() => run(() => refresh())}>{t.retryDashboard}</button>
        )}
        {!isCorporatePage && data && <>
          <div className="notice">
            {data.metrics.source === "sentetik demo" ? t.syntheticNotice : t.csvNotice} {t.calibration}
          </div>
          {page === "overview" && <OverviewPage
            t={t} rows={rows} shown={shown} filter={filter} setFilter={setFilter}
            data={data} busy={busy} language={language} selected={selected}
            setSelected={setSelected}
            run={run} api={api} upload={upload}
            undoOrders={() => run(async () => {
              await api("/orders/undo?expected=" + data.revision, { method: "POST" }, language);
              await refresh(true);
            })}
            query={query} setQuery={setQuery}
            dateFrom={dateFrom} setDateFrom={setDateFrom} dateTo={dateTo} setDateTo={setDateTo}
            sortBy={sortBy} setSortBy={setSortBy}
            isWatched={isWatched} onToggleWatch={toggleWatch}
          />}
          {page === "analysis" && <RiskAnalysisPage key={data?.revision} t={t} rows={rows} metrics={data?.metrics}
            gaps={data?.distribution_gaps} simulate={values => api("/scenario", {
              method: "POST", headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ ...values, expected: data.revision }),
            }, language)} onSelectOrder={openOrder} />}
          {page === "schedule" && <DeliveryPlanPage t={t} rows={rows} onSelectOrder={openOrder} busy={busy} language={language} run={run} api={api} />}
          {page === "trends" && <TrendsPage t={t} rows={rows} />}
          {page === "segments" && <SegmentsPage t={t} rows={rows} onSelectOrder={openOrder} />}
          {page === "watchlist" && <WatchlistPage
            t={t} rows={watchedRows} onSelectOrder={openOrder} onRemove={toggleWatch}
            getFollowUp={getFollowUp} onUpdate={updateFollowUp} today={today}
          />}
          {page === "interventions" && <InterventionsPage
            onTrack={orders => setWatchlist(previous => addMissing(previous, orders, orderKey, defaultFollowUp))}
            onView={() => navigate("watchlist")}
            t={t} rows={rows} riskChanges={riskChanges} getFollowUp={getFollowUp} onSelectOrder={openOrder}
          />}
        </>}
        {isCorporatePage && <CorporatePage page={page} t={t} onNavigate={navigate} />}
        <footer>{t.footer}</footer>
      </main>
    </div>
  );
}

createRoot(document.getElementById("root")).render(<App />);
