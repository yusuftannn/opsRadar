import { deadline, taskReport } from "../tasks.js";
import React, { useState } from "react";

export default function WatchlistPage({ t, rows, onSelectOrder, onRemove, getFollowUp, onUpdate, today }) {
  const [filter, setFilter] = useState("allTasks");
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState(null);
  if (!rows.length) {
    return <section className="panel"><p className="empty">{t.watchlistEmpty}</p></section>;
  }


  const filters = ["allTasks", "overdue", "dueToday", "unassigned", "resolved"];
  const counts = Object.fromEntries(filters.map(key => [key, 0]));
  const visible = rows.filter(order => {
    const task = getFollowUp(order);
    const groups = ["allTasks", deadline(task, today)];
    if (task.status === "resolved") groups.push("resolved");
    else if (!task.owner?.trim()) groups.push("unassigned");
    for (const group of groups) if (group) counts[group]++;
    return editing === order || groups.includes(filter) && [order.order_id, task.owner || ""].some(value =>
      String(value).toLocaleLowerCase(document.documentElement.lang || "tr")
        .includes(query.trim().toLocaleLowerCase(document.documentElement.lang || "tr")));
  });

  function download() {
    const blob = new Blob([taskReport(visible, getFollowUp, t)], { type: "text/csv;charset=utf-8" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = "radar-" + today + ".csv";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }

  return <section className="panel orders">
    <div className="task-tools">
      {filters.map(key => <button key={key} aria-pressed={filter === key}
        onClick={() => { setFilter(key); setQuery(""); }}>
        {key === "resolved" ? t.followUpResolved : t[key]} · {counts[key]}
      </button>)}
    </div>
    <div className="task-tools">
      <input type="search" aria-label={t.taskSearch} placeholder={t.taskSearch}
        value={query} onChange={event => setQuery(event.target.value)} />
      <button disabled={!visible.length} onClick={download}>{t.exportCsv} ({visible.length})</button>
    </div>
    {!visible.length && <p className="empty">{t.noTasks}</p>}
    <div className="table-wrap watchlist-table">
      <table>
        <thead><tr><th>{t.order}</th><th>{t.riskScore}</th><th>{t.followUpStatus}</th><th>{t.owner} / {t.due}</th><th>{t.followUpNote}</th><th colSpan="2">{t.orderActions}</th></tr></thead>
        <tbody>{visible.map((order) => {
          const task = getFollowUp(order);
          const { status, note, owner = "", due = "" } = task;
          const warning = deadline(task, today);
          return (
            <tr key={order.order_id}>
              <td data-label={t.order}><b>{order.order_id}</b><small>{order.order_date}</small></td>
              <td data-label={t.riskScore}>{Math.round(order.risk * 100)}%</td>
              <td data-label={t.followUpStatus}>
                <select aria-label={`${order.order_id} · ${t.followUpStatus}`} value={status}
                  onChange={(event) => onUpdate(order, { status: event.target.value })}>
                  <option value="pending">{t.followUpPending}</option>
                  <option value="inProgress">{t.followUpInProgress}</option>
                  <option value="resolved">{t.followUpResolved}</option>
                </select>
              </td>
              <td data-label={t.owner + " / " + t.due}>
                <div className="task-fields">
                  <input onFocus={() => setEditing(order)} onBlur={() => setEditing(null)} value={owner} placeholder={t.owner} maxLength={80}
                    aria-label={order.order_id + " · " + t.owner}
                    onChange={event => onUpdate(order, { owner: event.target.value })} />
                  <input type="date" value={due} aria-label={order.order_id + " · " + t.due}
                    onChange={event => onUpdate(order, { due: event.target.value })} />
                  {warning && <strong className={warning}>{t[warning]}</strong>}
                </div>
              </td>
              <td data-label={t.followUpNote}>
                <textarea className="follow-up-note" rows={2} maxLength={500}
                  aria-label={`${order.order_id} · ${t.followUpNote}`}
                  value={note} onChange={(event) => onUpdate(order, { note: event.target.value })} />
              </td>
              <td className="row-actions"><button onClick={() => onSelectOrder(order)}>{t.inspect}</button></td>
              <td className="row-actions"><button aria-label={`${order.order_id} – ${t.unwatchOrder}`} onClick={() => onRemove(order)}>{t.unwatchOrder}</button></td>
            </tr>
          );
        })}</tbody>
      </table>
    </div>
  </section>;
}
