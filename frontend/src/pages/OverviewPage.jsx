import React, { useEffect, useRef, useState } from "react";
import { signalKeys } from "../i18n.js";
import { csvCell } from "../csv.js";

const pct = (value) => `${Math.round(value * 100)}%`;
const pageSize = 25;

export default function OverviewPage({
  t, rows, shown, filter, setFilter, data, busy, language, selected,
  setSelected, run, api, upload, undoOrders, query,
  setQuery, dateFrom, setDateFrom, dateTo, setDateTo, sortBy, setSortBy,
  isWatched, onToggleWatch,
}) {
  const [briefResult, setBriefResult] = useState(null);
  const [keepOrders, setKeepOrders] = useState(false);
  const [orderResult, setOrderResult] = useState(null);
  const brief = briefResult?.rows === rows && briefResult.language === language
    ? briefResult.output : null;
  const explanation = selected && orderResult?.order === selected && orderResult.language === language
    ? orderResult.output : null;
  const [pagination, setPagination] = useState(null);
  const inspectRef = useRef(null);
  const detailRef = useRef(null);
  const activeFilters = query || dateFrom || dateTo || filter !== "all" || sortBy !== "risk";

  function resetFilters() {
    setQuery("");
    setDateFrom("");
    setDateTo("");
    setFilter("all");
    setSortBy("risk");
  }

  function showDetail() {
    detailRef.current.focus({ preventScroll: true });
    detailRef.current.scrollIntoView({ block: "start" });
  }

  useEffect(() => {
    if (selected) showDetail();
  }, [selected]);

  const tableRef = useRef(null);
  const orderPage = pagination?.orders === shown ? pagination.page : 1;
  const pageCount = Math.ceil(shown.length / pageSize);
  const firstIndex = (orderPage - 1) * pageSize;
  const visibleOrders = shown.slice(firstIndex, firstIndex + pageSize);

  useEffect(() => {
    if (tableRef.current) tableRef.current.scrollTop = 0;
  }, [shown, orderPage]);

  const levels = [
    { key: "high", value: "Yüksek", className: "high" },
    { key: "medium", value: "Orta", className: "medium" },
    { key: "low", value: "Düşük", className: "low" },
  ];
  const distribution = levels.map((level) => ({
    ...level,
    count: rows.filter((order) => order.level === level.value).length,
  }));
  const signalCounts = shown.flatMap((order) => order.signals).reduce((counts, signal) => {
    counts[signal] = (counts[signal] || 0) + 1;
    return counts;
  }, {});
  const signalStats = Object.entries(signalCounts).sort((a, b) => b[1] - a[1]);
  const maxSignalCount = Math.max(1, ...signalStats.map(([, count]) => count));
  const high = rows.filter((order) => order.level === "Yüksek").length;
  const averageRisk = rows.length ? rows.reduce((total, order) => total + order.risk, 0) / rows.length : 0;

  function exportRows() {
    const columns = [
      "order_id", "order_date", "risk", "level", "quantity",
      "supplier_delay_rate", "workload", "distance_km", "promised_days", "signals",
    ];
    const csv = [columns, ...shown.map((order) => columns.map((column) =>
      column === "signals" ? order.signals.join(" | ") : order[column],
    ))]
      .map((line) => line.map(csvCell).join(","))
      .join("\r\n");
    const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `operasyon-radar-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  return <>
    <section className="cards">
      <article><small>{t.reviewed}</small><strong>{rows.length}</strong><span>{t.reviewedHint}</span></article>
      <article><small>{t.highRisk}</small><strong className="orange">{high}</strong><span>{t.highHint}</span></article>
      <article><small>{t.averageRisk}</small><strong>{pct(averageRisk)}</strong><span>{t.averageHint}</span></article>
      <article><small>{t.rocAuc}</small><strong>{data ? data.metrics.roc_auc.toFixed(2) : "—"}</strong><span>{t.rocHint}</span></article>
    </section>
    <section className="panel ai-brief">
      <div className="panel-head">
        <div><h2>{t.aiBrief}</h2><p>{t.aiBriefHint}</p></div>
        <button disabled={busy || !rows.length} onClick={() => run(async () => {
          const output = await api("/brief?lang=" + language, { method: "POST" }, language);
          setBriefResult({ rows, language, output });
        })}>{t.generateBrief}</button>
      </div>
      {brief && <div className="explanation"><small>{brief.source === "ollama" ? t.briefOllama : t.briefFallback}</small><p>{brief.text}</p></div>}
    </section>
    <section className="insights">
      <div className="panel distribution">
        <div className="panel-head">
          <div><h2>{t.riskDistribution}</h2><p>{t.distributionHint}</p></div>
          <span className="pill">{rows.length} {t.orderCount}</span>
        </div>
        <div className="distribution-list">
          {distribution.map((level) => (
            <button
              className={`distribution-item ${filter === level.key ? "active" : ""}`}
              key={level.key}
              onClick={() => setFilter(filter === level.key ? "all" : level.key)}
              aria-pressed={filter === level.key}
            >
              <span className={`distribution-mark ${level.className}`} />
              <span>{t[level.key]}</span>
              <strong>{level.count}</strong>
              <span className="distribution-track"><span className={level.className} style={{ width: `${rows.length ? (level.count / rows.length) * 100 : 0}%` }} /></span>
            </button>
          ))}
        </div>
      </div>
      <div className="panel signal-summary">
        <div className="panel-head">
          <div><h2>{t.signalFrequency}</h2><p>{t.signalFrequencyHint}</p></div>
          <span className="pill">{shown.length} {t.matchingOrders}</span>
        </div>
        {signalStats.length ? <div className="signal-stats">
          {signalStats.map(([signal, count]) => (
            <div className="signal-stat" key={signal}>
              <span>{t[signalKeys[signal]] || signal}</span>
              <div className="signal-stat-track"><span style={{ width: `${(count / maxSignalCount) * 100}%` }} /></div>
              <strong>{count}</strong>
            </div>
          ))}
        </div> : <p className="empty">{t.noSignalMatches}</p>}
      </div>
    </section>
    <div className="grid">
      <section className="panel orders">
        <div className="panel-head">
          <div><h2>{t.orderRadar}</h2><p>{t.sortHint}</p></div>
          <div className="results-tools">
            {activeFilters && <button onClick={resetFilters}>{t.resetFilters}</button>}
            <span className="pill" role="status">{shown.length} / {rows.length} {t.orderCount}</span>
          </div>
        </div>
        <div className="filters">
          <label className="filter-field search-filter"><span>{t.search}</span><input aria-label={t.search} type="search" placeholder={t.searchPlaceholder} value={query} onChange={(event) => setQuery(event.target.value)} /></label>
          <label className="filter-field risk-filter"><span>{t.riskFilter}</span><select aria-label={t.riskFilter} value={filter} onChange={(event) => setFilter(event.target.value)}>
            {["all", "high", "medium", "low"].map((value) => <option key={value} value={value}>{t[value]}</option>)}
          </select></label>
          <label className="filter-field date-filter date-from"><span>{t.dateFrom}</span><input aria-label={t.dateFrom} type="date" value={dateFrom} max={dateTo || undefined} onChange={(event) => setDateFrom(event.target.value)} /></label>
          <label className="filter-field date-filter date-to"><span>{t.dateTo}</span><input aria-label={t.dateTo} type="date" value={dateTo} min={dateFrom || undefined} onChange={(event) => setDateTo(event.target.value)} /></label>
          <label className="filter-field sort-filter"><span>{t.sortOrders}</span><select aria-label={t.sortOrders} value={sortBy} onChange={(event) => setSortBy(event.target.value)}>
            <option value="risk">{t.sortRisk}</option><option value="date-newest">{t.sortNewest}</option><option value="date-oldest">{t.sortOldest}</option><option value="order-id">{t.sortOrderId}</option>
          </select></label>
          <button className="export filter-export" disabled={!shown.length} onClick={exportRows}>{t.exportCsv}</button>
        </div>
        <div className="table-wrap" ref={tableRef} tabIndex={-1}>
          <table>
            <thead><tr><th>{t.order}</th><th>{t.distance}</th><th>{t.riskScore}</th><th>{t.level}</th><th /></tr></thead>
            <tbody>{visibleOrders.map((order) => (
              <tr key={order.order_id} className={selected === order ? "current-order" : undefined}>
                <td data-label={t.order}><b>{order.order_id}</b><small>{order.order_date}</small></td>
                <td data-label={t.distance}>{order.distance_km} km</td>
                <td data-label={t.riskScore}><div className="risk"><div className="track"><div style={{ width: pct(order.risk) }} /></div>{pct(order.risk)}</div></td>
                <td data-label={t.level}><span className={`badge ${order.level === "Yüksek" ? "high" : order.level === "Orta" ? "medium" : "low"}`}>{t[order.level === "Yüksek" ? "high" : order.level === "Orta" ? "medium" : "low"]}</span></td>
                <td className="row-actions"><button disabled={busy} onClick={(event) => {
                  inspectRef.current = event.currentTarget;
                  if (selected === order) showDetail();
                  else setSelected(order);
                }}>{t.inspect}</button></td>
              </tr>
            ))}</tbody>
          </table>
          {!shown.length && <p className="empty">{t.notFound}</p>}
        </div>
        {pageCount > 1 && <nav className="schedule-pagination" aria-label={t.orderRadar}>
          <button disabled={orderPage === 1} onClick={() => setPagination({ orders: shown, page: orderPage - 1 })}>{t.previousPage}</button>
          <span aria-live="polite">{firstIndex + 1}–{firstIndex + visibleOrders.length} / {shown.length}</span>
          <button disabled={orderPage === pageCount} onClick={() => setPagination({ orders: shown, page: orderPage + 1 })}>{t.nextPage}</button>
        </nav>}
      </section>
      <section className="panel detail" ref={detailRef} tabIndex={-1} aria-label={t.insight}>
        {selected && <button className="back-orders" onClick={() => (inspectRef.current?.isConnected ? inspectRef.current : tableRef.current).focus()}>↑ {t.orderRadar}</button>}
        <small className="accent">{t.insight}</small>
        <h2>{selected?.order_id || t.discover}</h2>
        {selected ? <>
          <div className="big-risk">{pct(selected.risk)}<span>{t.modelRisk}</span></div>
          <button onClick={() => onToggleWatch(selected)}>
            {isWatched(selected) ? t.unwatchOrder : t.watchOrder}
          </button>
          <h3>{t.operationalData}</h3>
          <dl className="facts">
            <div><dt>{t.quantity}</dt><dd>{selected.quantity} {t.units}</dd></div>
            <div><dt>{t.supplierDelayRate}</dt><dd>{pct(selected.supplier_delay_rate)}</dd></div>
            <div><dt>{t.workload}</dt><dd>{pct(selected.workload)}</dd></div>
            <div><dt>{t.distance}</dt><dd>{selected.distance_km} km</dd></div>
            <div><dt>{t.promisedDays}</dt><dd>{selected.promised_days} {t.days}</dd></div>
          </dl>
          <h3>{t.signals}</h3>
          <p className="muted">{t.signalDisclaimer}</p>
          {selected.signals.map((signal) => <div className="signal" key={signal}>{t[signalKeys[signal]] || signal}</div>)}
          <button className="primary" disabled={busy} onClick={() => run(async () => {
            const path = "/explain/" + encodeURIComponent(selected.order_id) + "?lang=" + language;
            const output = await api(path, { method: "POST" }, language);
            setOrderResult({ order: selected, language, output });
          })}>{t.explain}</button>
          {explanation && <div className="explanation"><small>{explanation.source === "ollama" ? t.ollamaComment : t.noOllama}</small><p>{explanation.text}</p></div>}
        </> : <><div className="radar">◎</div><p>{t.chooseOrder}</p></>}
      </section>
    </div>
    <section className="panel training">
      <div>
        <h2>{t.dataToModel}</h2>
        <p>{t.trainingHint}</p>
        <div className="actions">
          <select aria-label={t.uploadTraining} disabled={busy} value={String(keepOrders)} onChange={event => setKeepOrders(event.target.value === "true")}>
            <option value="false">{t.clearOrders}</option>
            <option value="true">{t.rescoreOrders}</option>
          </select>
          <label className={busy ? "disabled" : ""}>{t.uploadTraining}<input disabled={busy} type="file" accept=".csv" onChange={(event) => upload(event, "/train", keepOrders)} /></label>
          <label className={busy ? "disabled" : ""}>{t.mergeOrders}<input disabled={busy} type="file" accept=".csv" onChange={(event) => upload(event, "/orders", true)} /></label>
          <label className={busy ? "disabled" : ""}>{t.uploadOrders}<input disabled={busy} type="file" accept=".csv" onChange={(event) => upload(event, "/orders")} /></label>
          {data?.can_undo && <button disabled={busy} onClick={undoOrders}>{t.undoOrders}</button>}
          <a href="/api/template/training">{t.trainingExample}</a>
          <a href="/api/template/orders">{t.ordersExample}</a>
        </div>
      </div>
      {data && <div className="metrics">
        <span>{t.trainTest} <b>{data.metrics.train_rows} / {data.metrics.test_rows}</b></span>
        <span>{t.accuracy} <b>{pct(data.metrics.accuracy)} / {pct(data.metrics.baseline_accuracy)}</b></span>
        <span>{t.precisionRecall} <b>{pct(data.metrics.precision)} / {pct(data.metrics.recall)}</b></span>
        <span>{t.brier} <b>{data.metrics.brier.toFixed(3)}</b></span>
      </div>}
    </section>
  </>;
}
