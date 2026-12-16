const sameRow = (a, b) => a.status === b.status
  && a.amount === b.amount
  && a.userId?.displayName === b.userId?.displayName
  && a.userId?.avatarUrl === b.userId?.avatarUrl;

const timeOf = (row) => Date.parse(row.createdAt) || 0;

// Puts rows from the server into the rows already shown: new ones at their place
// (newest first), changed ones replaced. Returns `prev` itself if nothing changed.
export const mergeFeedRows = (prev, fresh) => {
  const rows = new Map(prev.map((row) => [row._id, row]));
  let changed = false;
  for (const row of fresh) {
    const old = rows.get(row._id);
    if (old && sameRow(old, row)) continue;
    rows.set(row._id, row);
    changed = true;
  }
  if (!changed) return prev;
  return [...rows.values()].sort((a, b) => timeOf(b) - timeOf(a));
};
