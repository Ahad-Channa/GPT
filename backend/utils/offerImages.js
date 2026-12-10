// Pictures of the offers behind a list of transactions, for the history lists.
// Returned once per offer ({ offerId: image }) because stored cover images are
// data URLs: repeating them on every row would bloat the response.
// Display only; a failure never breaks the list itself.
const mongoose = require('mongoose');

const OFFER_TYPES = new Set(['offer_reward', 'custom_offer_reward', 'direct_offer_reward']);

const isImage = (value) => typeof value === 'string' && /^(https?:\/\/|\/|data:image\/)/i.test(value);
const pickImage = (offer) => [offer.coverImage, offer.icon].find(isImage) || null;

function offerIdsOf(transactions) {
  const ids = new Set();
  for (const tx of transactions || []) {
    if (!OFFER_TYPES.has(tx?.transactionType) || !tx.sourceId) continue;
    const id = String(tx.sourceId);
    if (mongoose.Types.ObjectId.isValid(id)) ids.add(id);
  }
  return [...ids];
}

async function getOfferImages(transactions, models) {
  const ids = offerIdsOf(transactions);
  if (!ids.length) return {};
  const sources = models || [
    require('../models/DirectOffer'),
    require('../models/CustomOffer'),
    require('../models/GoodpickOffer'),
  ];
  try {
    const results = await Promise.all(
      sources.map((Model) => Model.find({ _id: { $in: ids } }).select('coverImage icon').lean()),
    );
    const images = {};
    for (const offer of results.flat()) {
      const image = pickImage(offer);
      if (image) images[String(offer._id)] = image;
    }
    return images;
  } catch (error) {
    console.error('[offerImages] Could not load offer pictures:', error.message);
    return {};
  }
}

module.exports = { getOfferImages, offerIdsOf };
