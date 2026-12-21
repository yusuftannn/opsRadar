import React, { useState } from "react";
import { deliveryWindow } from "../deliveryDates.js";

const pageSize = 15;
const pct = (risk) => `${Math.round(risk * 100)}%`;

function OrderTable({ t, title, description, headers, items, emptyMessage, renderRow, children }) {
  const [page, setPage] = useState(1);
  const pageCount = Math.ceil(items.length / pageSize);
  const currentPage = Math.min(page, pageCount || 1);
  const start = (currentPage - 1) * pageSize;

  return <section className="panel orders">
    <div className="panel-head">
      <div><h2>{title}</h2><p>{description}</p></div>
      <span className="pill">{items.length} {t.orderCount}</span>
    </div>
    {children}
    {items.length ? <div className="table-wrap interventions-table">
      <table>
        <thead><tr>{headers.map((header) => <th key={header} scope="col">{header}</th>)}</tr></thead>
        <tbody>{items.slice(start, start + pageSize).map(renderRow)}</tbody>
      </table>
    </div> : <p className="empty">{emptyMessage}</p>}
    {pageCount > 1 && <nav className="schedule-pagination" aria-label={title}>
      <button disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}>{t.previousPage}</button>
      <span aria-live="polite">{currentPage} / {pageCount}</span>
      <button disabled={currentPage === pageCount} onClick={() => setPage(currentPage + 1)}>{t.nextPage}</button>
    </nav>}
  </section>;
}

export default function InterventionsPage({ t, rows, riskChanges, getFollowUp, onSelectOrder, onTrack, onView }) {
  const { today, weekEnd } = deliveryWindow();
  const queue = rows
    .filter((order) => order.level === "Yüksek" && getFollowUp(order)?.status !== "resolved")
    .map((order) => ({ order, date: order.delivery_date }))
    .filter(({ date }) => date < weekEnd)
    .sort((a, b) => a.date.localeCompare(b.date) || b.order.risk - a.order.risk);

  const missing = queue.map(item => item.order).filter(order => !getFollowUp(order));
  return <div className="interventions">
    <OrderTable
      t={t} title={t.interventionQueue} description={t.interventionQueueHint}
      headers={[t.order, t.expectedDelivery, t.riskScore, t.orderActions]}
      items={queue} emptyMessage={t.emptyInterventionQueue}
      renderRow={({ order, date }) => <tr key={order.order_id}>
        <td data-label={t.order}><b>{order.order_id}</b></td>
        <td data-label={t.expectedDelivery}>{date}{date < today && <small>{t.pastDeliveryDates}</small>}</td>
        <td data-label={t.riskScore}>{pct(order.risk)}</td>
        <td className="row-actions"><button onClick={() => onSelectOrder(order)}>{t.inspect}</button>
          {getFollowUp(order) ? <button onClick={onView}>{getFollowUp(order).owner || t.tracked} ↗</button>
            : <button onClick={() => onTrack([order])}>+ {t.watchOrder}</button>}</td>
      </tr>}
    >
      {!!queue.length && <div className="task-tools">
        {!!missing.length && <button onClick={() => onTrack(missing)}>{t.trackQueue} ({missing.length})</button>}
        <button onClick={onView}>{t.watchlist} ↗</button>
      </div>}
    </OrderTable>
    <OrderTable
      t={t} title={t.riskChanges} description={t.riskChangesHint}
      headers={[t.order, t.riskTransition, t.previousRiskScore, t.riskScore, t.orderActions]}
      items={riskChanges ?? []} emptyMessage={riskChanges ? t.noRiskChanges : t.riskChangesUnavailable}
      renderRow={({ order, previous, enteredHighRisk }) => <tr key={order.order_id}>
        <td data-label={t.order}><b>{order.order_id}</b></td>
        <td data-label={t.riskTransition}>{enteredHighRisk ? t.enteredHighRisk : t.leftHighRisk}</td>
        <td data-label={t.previousRiskScore}>{pct(previous.risk)}</td>
        <td data-label={t.riskScore}>{pct(order.risk)}</td>
        <td className="row-actions"><button onClick={() => onSelectOrder(order)}>{t.inspect}</button></td>
      </tr>}
    />
  </div>;
}
