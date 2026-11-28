export function deliveryWindow(now = new Date()) {
  const date = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
  const today = date.toISOString().slice(0, 10);
  date.setUTCDate(date.getUTCDate() + 7);
  return { today, weekEnd: date.toISOString().slice(0, 10) };
}
