import { csvCell } from "./csv.js";

export function deadline(task, today) {
  if (!task.due || task.status === "resolved") return null;
  if (task.due < today) return "overdue";
  return task.due === today ? "dueToday" : null;
}

export function addMissing(previous, orders, keyOf, initial) {
  const next = new Map(previous);
  for (const order of orders) {
    const key = keyOf(order);
    if (!next.has(key)) next.set(key, { ...initial });
  }
  return next;
}

export function taskReport(rows, getTask, t) {
  const labels = { pending: t.followUpPending, inProgress: t.followUpInProgress, resolved: t.followUpResolved };
  const records = rows.map(order => {
    const task = getTask(order);
    return [order.order_id, order.order_date, order.delivery_date, Math.round(order.risk * 100) + "%",
      labels[task.status], task.owner || "", task.due || "", task.note];
  });
  return "\uFEFF" + [[t.order, t.orderDate, t.expectedDelivery, t.riskScore, t.followUpStatus, t.owner, t.due, t.followUpNote],
    ...records].map(row => row.map(csvCell).join(",")).join("\r\n");
}
