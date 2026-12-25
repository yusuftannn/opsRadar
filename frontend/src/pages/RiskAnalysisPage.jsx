import React from "react";
import { cheapestThreshold } from "../cost.js";

const pct = (value) => `${Math.round(value * 100)}%`;

export default function RiskAnalysisPage({ t, rows, metrics, onSelectOrder, gaps, simulate }) {
  const high = rows.filter((order) => order.level === "Yüksek").length;
  const averageRisk = rows.length ? rows.reduce((total, order) => total + order.risk, 0) / rows.length : 0;
  const importance = Object.entries(metrics?.importance || {}).sort((a, b) => b[1] - a[1]);
  const maxImportance = Math.max(0.01, ...importance.map(([, value]) => value));
  const priorityOrders = rows.filter((order) => order.level === "Yüksek").slice(0, 8);
  const featureLabels = {
    quantity: t.quantityFeature,
    supplier_delay_rate: t.supplierDelayFeature,
    workload: t.workloadFeature,
    distance_km: t.distanceFeature,
    promised_days: t.promisedDaysFeature,
  };

  return <>
    <section className="cards">
      <article><small>{t.reviewed}</small><strong>{rows.length}</strong><span>{t.reviewedHint}</span></article>
      <article><small>{t.highRisk}</small><strong className="orange">{high}</strong><span>{t.highHint}</span></article>
      <article><small>{t.averageRisk}</small><strong>{pct(averageRisk)}</strong><span>{t.averageHint}</span></article>
      <article><small>{t.topDriver}</small><strong className="driver-value">{importance.length ? featureLabels[importance[0][0]] || importance[0][0] : "—"}</strong><span>{t.topDriverHint}</span></article>
    </section>
    <section className="analysis-grid">
      <div className="panel">
        <div className="panel-head"><div><h2>{t.modelDrivers}</h2><p>{t.modelDriversHint}</p></div></div>
        {importance.length ? <div className="importance-list">
          {importance.map(([feature, value]) => <div className="importance-row" key={feature}>
            <span>{featureLabels[feature] || feature}</span>
            <div className="importance-track"><span style={{ width: `${(value / maxImportance) * 100}%` }} /></div>
            <strong>{pct(value)}</strong>
          </div>)}
        </div> : <p className="empty">{t.noModelDrivers}</p>}
        <p className="disclaimer">{t.importanceDisclaimer}</p>
      </div>
      <div className="panel">
        <div className="panel-head"><div><h2>{t.priorityQueue}</h2><p>{t.priorityQueueHint}</p></div><span className="pill">{high} {t.orderCount}</span></div>
        {priorityOrders.length ? <div className="priority-list">
          {priorityOrders.map((order) => <button className="priority-item" key={order.order_id} onClick={() => onSelectOrder(order)}>
            <span><strong>{order.order_id}</strong><small>{order.order_date}</small></span><b>{pct(order.risk)}</b>
          </button>)}
        </div> : <p className="empty">{t.noHighRisk}</p>}
      </div>
    </section>
    {rows.length > 0 && <section className="analysis-grid diagnostics">
      <Scenario rows={rows} simulate={simulate} t={t} />
      <div className="panel">
        <div className="panel-head"><div><h2>{t.gapTitle}</h2><p>{t.gapHint}</p></div></div>
        <div className="importance-list">
          {Object.entries(gaps || {}).sort((a,b) => b[1] - a[1]).map(([field, gap]) =>
            <div className="importance-row" key={field}>
              <span>{featureLabels[field]}</span>
              <div className="importance-track"><span style={{ width: gap * 100 + "%" }} /></div>
              <strong>{pct(gap)}</strong>
            </div>)}
        </div>
        <p className="disclaimer">{t.gapNote} ({metrics.train_rows} / {rows.length})</p>
      </div>
    </section>}
    {metrics?.diagnostics && <Diagnostics report={metrics.diagnostics} rows={rows}
      t={t} labels={featureLabels} onSelectOrder={onSelectOrder} />}
  </>;
}

function Scenario({ rows, simulate, t }) {
  const [id, setId] = React.useState(rows[0].order_id);
  const [result, setResult] = React.useState(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const order = rows.find(row => row.order_id === id);
  async function submit(event) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    setResult(null);
    try {
      setResult(await simulate({ order_id: id, workload: Number(fields.get("workload")),
        promised_days: Number(fields.get("promised_days")), distance_km: Number(fields.get("distance_km")) }));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  return <form className="panel" onSubmit={submit} onChange={() => { setResult(null); setError(""); }}>
    <div className="panel-head"><div><h2>{t.scenarioTitle}</h2><p>{t.scenarioHint}</p></div></div>
    <select disabled={busy} value={id} aria-label={t.scenarioTitle} onChange={event => setId(event.target.value)}>
      {rows.map(row => <option key={row.order_id} value={row.order_id}>{row.order_id}</option>)}
    </select>
    <div className="risk-inputs" key={id}>
      {[["workload", t.workload + " (0–1)"], ["distance_km", t.distance + " (km)"], ["promised_days", t.scenarioDays]].map(([name, label]) =>
        <label key={name}>{label}<input name={name} required disabled={busy} type="number" step="any"
          min="0" max={name === "workload" ? 1 : undefined} defaultValue={order[name]} /></label>)}
    </div>
    <button disabled={busy}>{busy ? t.busy : t.simulate}</button>
    {error && <p role="alert">{error}</p>}
    {result && <div className="metrics" role="status">
      <span>{t.riskScore}<b>{(order.risk*100).toFixed(2)}% → {(result.risk*100).toFixed(2)}%</b></span>
      <span>{t.deliveryDates}<b>{order.delivery_date} → {result.delivery_date}</b></span>
      {result.outside_range.length > 0 && <p>{t.outside_range}</p>}
    </div>}
  </form>;
}

function Diagnostics({ report, rows, t, labels, onSelectOrder }) {
  const [miss, setMiss] = React.useState("5");
  const [alarm, setAlarm] = React.useState("1");
  const best = cheapestThreshold(report.thresholds, Number(miss), Number(alarm));
  const [threshold, setThreshold] = React.useState(65);
  const [limit, setLimit] = React.useState(5);
  const trial = report.thresholds.find(item => item.percent === threshold);
  const alerts = rows.filter(order => order.risk >= threshold / 100).length;
  const outside = React.useMemo(() => rows.filter(order => order.outside_range?.length), [rows]);

  return <>
    <section className="analysis-grid diagnostics">
      <div className="panel">
        <div className="panel-head">
          <div><h2>{t.alertTrial}</h2><p>{t.trialHint}</p></div>
          <output className="pill" htmlFor="trial-threshold">{threshold}%</output>
        </div>
        <input type="range" id="trial-threshold" aria-label={t.alertTrial} aria-valuetext={threshold + "%"}
          min="5" max="100" step="5" value={threshold} onChange={event => setThreshold(Number(event.target.value))} />
        <div className="metrics" aria-live="polite">
          <span>{t.openAlerts}<b>{alerts} / {rows.length}</b></span>
          <span>{t.caughtLate}<b>{trial.hits}</b></span>
          <span>{t.missedLate}<b>{trial.missed}</b></span>
          <span>{t.falseAlerts}<b>{trial.false_alarms}</b></span>
        </div>
        <p className="disclaimer">{t.costHint}</p>
        <div className="risk-inputs">
          <label>{t.missCost}<input type="number" min="0" step="any" value={miss} onChange={e => setMiss(e.target.value)} /></label>
          <label>{t.alarmCost}<input type="number" min="0" step="any" value={alarm} onChange={e => setAlarm(e.target.value)} /></label>
        </div>
        {best ? <>
          <p>{t.costComparison} {(trial.missed * miss + trial.false_alarms * alarm).toFixed(2)} → {best.cost.toFixed(2)}</p>
          <button onClick={() => setThreshold(best.percent)}>{t.tryBest} {best.percent}%</button>
        </> : <p role="alert">{t.invalidCost}</p>}
      </div>
      <div className="panel">
        <div className="panel-head"><div><h2>{t.bandTitle}</h2><p>{t.bandHint}</p></div></div>
        <table aria-label={t.bandTitle}>
          <thead><tr><th>{t.bandScore}</th><th>{t.bandSize}</th><th>{t.bandMean}</th><th>{t.bandActual}</th></tr></thead>
          <tbody>{report.bands.map(band => <tr key={band.lower}>
            <td>{band.lower}–{band.lower < 80 ? "<" : ""}{band.lower + 20}%</td>
            <td>{band.count}</td><td>{band.count ? pct(band.predicted) : "—"}</td>
            <td><b>{band.count ? pct(band.observed) : "—"}</b></td>
          </tr>)}</tbody>
        </table>
      </div>
    </section>
    {rows.length > 0 && <section className="panel diagnostics">
      <div className="panel-head"><div><h2>{t.rangeTitle}</h2><p>{t.rangeHint}</p></div>
        <span className="pill">{outside.length} / {rows.length}</span></div>
      {outside.length ? <div className="priority-list">
        {outside.slice(0, limit).map(order => <button className="priority-item" key={order.order_id}
          onClick={() => onSelectOrder(order)}>
          <span><strong>{order.order_id}</strong>
            {order.outside_range.map(field => <small key={field}>
              {labels[field]} {order[field]} ({report.ranges[field].join(" – ")})
            </small>)}
          </span><b>{pct(order.risk)}</b>
        </button>)}
        {outside.length > limit && <button onClick={() => setLimit(limit + 20)}>{t.rangeMore}</button>}
      </div> : <p className="empty">{t.rangeEmpty}</p>}
    </section>}
  </>;
}
