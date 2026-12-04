const express = require('express');
const router = express.Router();
const CustomOffer = require('../models/CustomOffer');
const CustomOfferSubmission = require('../models/CustomOfferSubmission');
const { verifyToken } = require('../middlewares/authMiddleware');
const User = require('../models/User');

// The old admin "Featured Offers" (custom offers) are retired; Direct Offers
// replace them. Users only get the ones they already had approved, so their
// completed history stays. Stored data is not touched.
router.get('/', verifyToken, async (req, res) => {
  try {
    const user = await User.findOne({ firebaseUid: req.user.uid }).select('_id').lean();
    if (!user) return res.status(200).json({ success: true, offers: [] });

    const submissions = await CustomOfferSubmission.find({ userId: user._id, status: 'approved' })
      .select('offerId status adminNote')
      .lean();
    const subMap = {};
    for (const s of submissions) {
      if (s.offerId) subMap[s.offerId.toString()] = s;
    }

    const ids = Object.keys(subMap);
    const offers = ids.length > 0 ? await CustomOffer.find({ _id: { $in: ids } }).lean() : [];

    res.status(200).json({
      success: true,
      offers: offers.map(offer => {
        const sub = subMap[offer._id.toString()];
        return { ...offer, submissionStatus: sub.status, adminNote: sub.adminNote };
      }),
    });
  } catch (error) {
    console.error('[/api/custom-offers] Error:', error);
    res.status(500).json({ success: false, error: 'Failed to fetch offers' });
  }
});

// Starting or submitting proof for a retired custom offer is no longer possible.
const offerRetired = (req, res) => res.status(410).json({ success: false, error: 'Offer no longer available' });

router.post('/:id/start', verifyToken, offerRetired);
router.post('/:id/submit', verifyToken, offerRetired);

module.exports = router;
