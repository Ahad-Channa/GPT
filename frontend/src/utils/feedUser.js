// The live feed keeps its own copy of each user (name, picture). When the logged-in user
// changes the picture or the name, the feed rows of that user are patched at once.
// Returns the SAME array when nothing differs, so nothing is redrawn needlessly.
export function patchOwnFeedRows(rows, me) {
  const id = me && (me._id || me.id);
  if (!id || !Array.isArray(rows)) return rows;
  const avatarUrl = me.avatarUrl || '';
  let changed = false;
  const next = rows.map((tx) => {
    const user = tx && tx.userId;
    if (!user || typeof user !== 'object' || user._id !== id) return tx;
    const sameName = !me.displayName || user.displayName === me.displayName;
    if ((user.avatarUrl || '') === avatarUrl && sameName) return tx;
    changed = true;
    return { ...tx, userId: { ...user, avatarUrl, displayName: me.displayName || user.displayName } };
  });
  return changed ? next : rows;
}
