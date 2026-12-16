// Socket events that act as a user, or open private data, only trust a verified
// Firebase ID token. Never a user id or uid sent by the browser.
const { verifyTwoFactorToken } = require('./twoFactorUtils');

const SUPPORT_ROLES = ['admin', 'moderator', 'support_agent'];
const CHAT_STAFF_ROLES = ['admin', 'chat_mod', 'support_agent', 'moderator'];

function createSocketAuth({
  verifyIdToken = (token) => require('../config/firebase').auth().verifyIdToken(token),
  User = require('../models/User'),
  SupportTicket = require('../models/SupportTicket'),
  primaryEmail = () => process.env.PRIMARY_ADMIN_EMAIL,
} = {}) {
  // Same rules as middlewares/authMiddleware.js: valid token, not banned or blocked, 2FA passed.
  const authenticate = async (payload) => {
    const { token, twoFactorToken } = payload || {};
    if (typeof token !== 'string' || !token) return null;
    try {
      const decoded = await verifyIdToken(token);
      const user = await User.findOne({ firebaseUid: decoded.uid });
      if (!user) return null;
      if (user.role !== 'admin' && !user.fraudExempt && (user.isBanned || user.fraudStatus === 'blocked')) return null;
      if (user.twoFactorEnabled && verifyTwoFactorToken(twoFactorToken)?.uid !== decoded.uid) return null;
      const primary = primaryEmail();
      return { user, uid: decoded.uid, isPrimary: Boolean(primary && decoded.email === primary) };
    } catch {
      return null;
    }
  };

  const isSupportStaff = (auth) => auth.isPrimary || SUPPORT_ROLES.includes(auth.user.role);
  const isChatStaff = (auth) => auth.isPrimary || CHAT_STAFF_ROLES.includes(auth.user.role);

  return {
    authenticate,
    async canJoinTicket(payload) {
      const ticketId = String(payload?.ticketId || '');
      if (!/^[a-f0-9]{24}$/i.test(ticketId)) return null;
      const auth = await authenticate(payload);
      if (!auth) return null;
      if (isSupportStaff(auth)) return ticketId;
      const own = await SupportTicket.exists({ _id: ticketId, userId: auth.user._id });
      return own ? ticketId : null;
    },
    async canJoinAdminSupport(payload) {
      const auth = await authenticate(payload);
      return Boolean(auth && isSupportStaff(auth));
    },
    async canJoinAdminChat(payload) {
      const auth = await authenticate(payload);
      return Boolean(auth && isChatStaff(auth));
    },
  };
}

module.exports = { createSocketAuth };
