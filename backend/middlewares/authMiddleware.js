const admin = require('../config/firebase');
const User = require('../models/User');

const verifyToken = async (req, res, next) => {
  const token = req.headers.authorization?.split('Bearer ')[1];

  if (!token) {
    return res.status(401).json({ success: false, error: 'Unauthorized: No token provided' });
  }

  try {
    // Determine if Firebase placeholder is used in dev to bypass hard auth lock
    if (process.env.FIREBASE_PROJECT_ID === 'your-project-id') {
      req.user = { uid: 'dev-mock-uid', email: 'dev@mock.local', name: 'Dev Mock' };
      return next();
    }

    const decodedToken = await admin.auth().verifyIdToken(token);
    
    // Check if user is banned or blocked by fraud system
    const userRecord = await User.findOne({ firebaseUid: decodedToken.uid });
    if (userRecord && userRecord.role !== 'admin' && !userRecord.fraudExempt && (userRecord.isBanned || userRecord.fraudStatus === 'blocked')) {
      return res.status(403).json({
        success: false,
        error: userRecord.banReason === 'auto_multi_account'
          ? 'Your account has been suspended for violating our Terms of Service (multiple accounts detected).'
          : (userRecord.isBanned
              ? 'Forbidden: Account has been banned'
              : 'Access denied: Account is blocked due to security violations'),
        isBanned: userRecord.isBanned,
        banReason: userRecord.banReason || (userRecord.isBanned ? 'manual_admin' : 'fraud_blocked'),
        isBlocked: userRecord.fraudStatus === 'blocked',
      });
    }

    // Enforce 2FA verification if enabled
    if (userRecord && userRecord.twoFactorEnabled) {
      const is2FAExempt = /\/(sync|setup-2fa|confirm-2fa|verify-2fa|disable-2fa)$/.test(req.originalUrl || req.path);
      if (!is2FAExempt) {
        const twoFactorToken = req.headers['x-two-factor-token'];
        if (!twoFactorToken) {
          return res.status(401).json({ success: false, code: 'TWO_FACTOR_REQUIRED', error: 'Two-factor authentication required.' });
        }
        const { verifyTwoFactorToken } = require('../utils/twoFactorUtils');
        const verifiedPayload = verifyTwoFactorToken(twoFactorToken);
        if (!verifiedPayload || verifiedPayload.uid !== decodedToken.uid) {
          return res.status(401).json({ success: false, code: 'TWO_FACTOR_REQUIRED', error: 'Invalid or expired two-factor token.' });
        }
      }
    }

    if (userRecord && (!userRecord.lastIp || !userRecord.lastCountry)) {
      const { resolveClientGeo } = require('../utils/geoIp');
      resolveClientGeo(req).then(({ ip, country }) => {
        User.updateOne(
          { _id: userRecord._id },
          {
            $set: {
              ...(!userRecord.lastIp ? { lastIp: ip } : {}),
              ...(!userRecord.lastCountry ? { lastCountry: country } : {}),
            }
          }
        ).catch(() => {});
      }).catch(() => {});
    }

    req.user = decodedToken;
    // Read above anyway: routes can use it instead of asking the database again.
    req.userRecord = userRecord || null;
    next();
  } catch (error) {
    console.error('Firebase Token Verification Error:', error.message);
    return res.status(401).json({ success: false, error: 'Unauthorized: Invalid token' });
  }
};

module.exports = { verifyToken };
