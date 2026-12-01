// A tiny window event: "the user's earnings changed" (a reward was credited or
// charged back). The notification poller fires it, and anything that shows
// earnings-based progress (the header Daily Bonus bar) refetches on it, so the
// bar updates without a page reload.
export const EARNINGS_CHANGED_EVENT = 'taskmint:earnings-changed';

// Notification types that change today's earnings progress.
export const EARNINGS_CHANGE_NOTIFICATION_TYPES = new Set([
  'offer_reward',
  'direct_offer_reward',
  'custom_offer_approved',
  'chargeback',
]);

export const emitEarningsChanged = () => {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new Event(EARNINGS_CHANGED_EVENT));
};
