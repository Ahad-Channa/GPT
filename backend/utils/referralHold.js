// An affiliate (referral) earning has exactly the same hold as the offer earning
// it comes from: no hold on the offer = credited at once; a 60-day hold on the
// offer = the same end date on the affiliate earning. The date is copied from the
// offer, never calculated again, so both are released on the same day. If the
// offer is charged back, the existing cascade reverses the affiliate earning too.
const referralHoldFromOffer = (offerTx, now = new Date()) => {
  const holdUntil = offerTx?.holdUntil ? new Date(offerTx.holdUntil) : null;
  const held = offerTx?.status === 'hold' && holdUntil && !Number.isNaN(holdUntil.getTime()) && holdUntil > now;
  return held
    ? { status: 'hold', holdUntil }
    : { status: 'completed', holdUntil: null };
};

// Whole days left until the hold ends (at least 1 while it is running).
const holdDaysLeft = (holdUntil, now = new Date()) => (
  holdUntil ? Math.max(1, Math.ceil((new Date(holdUntil).getTime() - now.getTime()) / 86400000)) : 0
);

module.exports = { holdDaysLeft, referralHoldFromOffer };
