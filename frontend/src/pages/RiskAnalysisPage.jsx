import React from "react";

const pct = (value) => `${Math.round(value * 100)}%`;

export default function RiskAnalysisPage({ t, rows, metrics, onSelectOrder }) {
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
    {metrics?.diagnostics && <Diagnostics report={metrics.diagnostics} rows={rows}
      t={t} labels={featureLabels} onSelectOrder={onSelectOrder} />}
  </>;
}

function Diagnostics({ report, rows, t, labels, onSelectOrder }) {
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
