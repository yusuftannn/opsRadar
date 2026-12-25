export function cheapestThreshold(trials, miss, alarm) {
  if (![miss, alarm].every(value => Number.isFinite(value) && value > 0 && value <= 1e9)) return null;
  return trials.reduce((best, trial) => {
    const cost = trial.missed * miss + trial.false_alarms * alarm;
    if (!best || cost < best.cost || (cost === best.cost && trial.missed < best.missed))
      return { ...trial, cost };
    return best;
  }, null);
}
