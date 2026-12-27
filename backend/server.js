const express = require('express');
const cors = require('cors');
const dotenv = require('dotenv');
const { scheduleCron } = require('./utils/cronSchedule');
const path = require('path');
const http = require('http');
const { Server } = require('socket.io');

// Load environment variables
dotenv.config();

// Database and Firebase setups
const connectDB = require('./config/db');
require('./config/firebase'); // Initializes Firebase App

const app = express();
app.set('trust proxy', 1); // Trust first proxy (Nginx) so req.ip = real client IP
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: process.env.CLIENT_URL || '*',
    methods: ['GET', 'POST']
  }
});

// Expose io globally so cron-called utility functions (e.g. leaderboard rewards) can broadcast events
global.__io = io;

// Pass io to request object if routes need it later
app.use((req, res, next) => {
  req.io = io;
  next();
});

// Middleware — explicit CORS so Vercel frontend is always allowed
const allowedOrigins = [
  'http://localhost:5173',
  'http://localhost:3000',
  'http://127.0.0.1:5173',
  'http://127.0.0.1:3000',
  process.env.CLIENT_URL,
].filter(Boolean);

// Explicitly allow Private Network Access (so Vercel deployed frontend can reach localhost backend)
app.use((req, res, next) => {
  res.header('Access-Control-Allow-Private-Network', 'true');
  next();
});

app.use(cors({
  origin: (origin, callback) => {
    // Allow requests with no origin (curl, Postman, server-side)
    if (!origin) return callback(null, true);
    if (allowedOrigins.some(o => origin.startsWith(o))) return callback(null, true);
    // Also allow any *.vercel.app subdomain in case preview URLs are used
    if (/\.vercel\.app$/.test(origin)) return callback(null, true);
    callback(new Error(`CORS: origin ${origin} not allowed`));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
}));
// ArcScale signs the exact bytes of its JSON postback, so keep them for that route only.
app.use(express.json({
  limit: '10mb',
  verify: (req, res, buf) => {
    if (String(req.originalUrl || '').startsWith('/api/offerwalls/postback/arcscale')) req.rawBody = buf;
  },
}));
app.use(express.urlencoded({ limit: '10mb', extended: true }));
// Serve uploaded book images statically
app.use('/books', express.static(path.join(__dirname, '../frontend/public/books')));

// Connect to MongoDB — server only starts after a successful connection
if (!process.env.MONGODB_URI || process.env.MONGODB_URI.includes('<username>')) {
  console.error('[Startup] MONGODB_URI is missing or still a placeholder. Server will not start.');
  process.exit(1);
}

// Application routes configurations
const authRoutes = require('./routes/auth');
const walletRoutes = require('./routes/wallet');
const adminRoutes = require('./routes/admin');
const offerwallRoutes = require('./routes/offerwalls');
const customOffersRoutes = require('./routes/customOffers');
const goodpicksOffersRoutes = require('./routes/goodpicksOffers');
const directOffersRoutes = require('./routes/directOffers');
const activityRoutes = require('./routes/activity');
const { router: leaderboardRoutes, resetLeaderboard } = require('./routes/leaderboard');
const publicRoutes = require('./routes/public');
const notificationsRoutes = require('./routes/notifications');
const chatRoutes = require('./routes/chat');
const supportRoutes = require('./routes/support');
const vipRoutes = require('./routes/vip');
const booksRoutes = require('./routes/books');
const spinRoutes = require('./routes/spin');
const collectionRoutes = require('./routes/collection');

app.use('/api/auth', authRoutes);
app.use('/api/wallet', walletRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/offerwalls', offerwallRoutes);
app.use('/api/custom-offers', customOffersRoutes);
app.use('/api/goodpicks-offers', goodpicksOffersRoutes);
app.use('/api/direct-offers', directOffersRoutes);
app.use('/api/activity', activityRoutes);
app.use('/api/leaderboard', leaderboardRoutes);
app.use('/api/public', publicRoutes);
app.use('/api/notifications', notificationsRoutes);
app.use('/api/chat', chatRoutes);
app.use('/api/support', supportRoutes);
app.use('/api/vip', vipRoutes);
app.use('/api/books', booksRoutes);
app.use('/api/spin', spinRoutes);
app.use('/api/collection', collectionRoutes);

// Base Route
app.get('/', (req, res) => {
  res.status(200).json({ status: 'success', message: 'GPT Platform Backend API is running' });
});

app.get('/api/health', (req, res) => {
  res.status(200).json({ status: 'ok', timestamp: new Date() });
});

// ─── Cron Jobs: Auto-reset leaderboards & Scheduled tasks ─────────────────────
// All times are UTC

require('./utils/streakWarningJob');
require('./utils/referralHoldJob');
require('./utils/earningHoldJob');
require('./utils/cryptoPayoutJob');


// Daily: every day at midnight UTC
scheduleCron('0 0 * * *', async () => {
  console.log('[CRON] Running daily leaderboard reset...');
  try {
    const result = await resetLeaderboard('daily');
    console.log('[CRON] Daily reset result:', result);
  } catch (err) {
    console.error('[CRON] Daily reset failed:', err);
  }
}, { timezone: 'UTC' });

// Weekly: every Monday at midnight UTC
scheduleCron('0 0 * * 1', async () => {
  console.log('[CRON] Running weekly leaderboard reset...');
  try {
    const result = await resetLeaderboard('weekly');
    console.log('[CRON] Weekly reset result:', result);
  } catch (err) {
    console.error('[CRON] Weekly reset failed:', err);
  }
}, { timezone: 'UTC' });

// Monthly: 1st of every month at midnight UTC
scheduleCron('0 0 1 * *', async () => {
  console.log('[CRON] Running monthly leaderboard reset...');
  try {
    const result = await resetLeaderboard('monthly');
    console.log('[CRON] Monthly reset result:', result);
  } catch (err) {
    console.error('[CRON] Monthly reset failed:', err);
  }
}, { timezone: 'UTC' });


// ─── Socket.io Live Chat Setup ──────────────────────────────────────────
const ChatMessage = require('./models/ChatMessage');
const User = require('./models/User');
const { registerSocket } = require('./utils/walletEvents');
const socketAuth = require('./utils/socketAuth').createSocketAuth();
const { normalizeChatLanguage, getChatRoomName } = require('./utils/chatLanguages');

const broadcastRoomLiveCount = (lang) => {
  const normalized = normalizeChatLanguage(lang);
  const roomName = getChatRoomName(normalized);
  const count = io.sockets.adapter.rooms.get(roomName)?.size || 0;
  io.to(roomName).emit('liveCount', { language: normalized, count });
};

io.on('connection', (socket) => {
  console.log('A user connected:', socket.id);

  // ── Identity registration (wallet push) ─────────────────────────────────
  // Client emits this immediately after connecting so we can target them by UID
  // The uid comes from the verified token, never from the browser's word.
  socket.on('identify', async (payload) => {
    const auth = await socketAuth.authenticate(payload);
    if (auth) registerSocket(auth.uid, socket);
  });

  // ── Language-scoped live chat rooms ─────────────────────────────────────
  socket.on('joinChatRoom', ({ language } = {}) => {
    const nextLang = normalizeChatLanguage(language);
    const prevLang = socket.data.chatLanguage;

    if (prevLang && prevLang !== nextLang) {
      socket.leave(getChatRoomName(prevLang));
      broadcastRoomLiveCount(prevLang);
    }

    const nextRoom = getChatRoomName(nextLang);
    if (!socket.rooms.has(nextRoom)) {
      socket.join(nextRoom);
    }
    socket.data.chatLanguage = nextLang;
    broadcastRoomLiveCount(nextLang);
  });

  socket.on('joinAdminChat', async (payload) => {
    if (await socketAuth.canJoinAdminChat(payload)) socket.join('adminChat');
  });

  // ── Global live chat (per language room) ────────────────────────────────
  socket.on('sendMessage', async (data) => {
    try {
      const text = typeof data?.message === 'string' ? data.message.trim().slice(0, 500) : '';
      if (!text) return;
      // The author is the logged-in user of the token. A userId in the payload is ignored.
      const auth = await socketAuth.authenticate(data);
      if (!auth) return;
      const user = auth.user;
      const msgLang = normalizeChatLanguage(data.language || socket.data.chatLanguage);
      const newMsg = new ChatMessage({
        userId: user._id,
        message: text,
        language: msgLang
      });
      await newMsg.save();
      const payload = {
        _id: newMsg._id,
        message: newMsg.message,
        language: msgLang,
        createdAt: newMsg.createdAt,
        user: {
          _id: user._id,
          displayName: user.displayName,
          avatarUrl: user.avatarUrl,
          role: user.role,
          totalEarned: user.totalEarned
        }
      };
      io.to(getChatRoomName(msgLang)).emit('newMessage', payload);
      io.to('adminChat').emit('newMessage', payload);
      io.emit('chatActivity', { language: msgLang });
    } catch (err) {
      console.error('Socket send message error:', err);
    }
  });

  // ── Support ticket rooms ─────────────────────────────────────
  // Client emits this to subscribe to a specific ticket's real-time feed
  // Only the ticket's owner and support staff may listen to a ticket.
  socket.on('joinSupportRoom', async (payload) => {
    try {
      const ticketId = await socketAuth.canJoinTicket(payload);
      if (ticketId) socket.join(`support:${ticketId}`);
    } catch (err) {
      console.error('Socket join support room error:', err);
    }
  });

  socket.on('leaveSupportRoom', (payload) => {
    if (payload?.ticketId) socket.leave(`support:${payload.ticketId}`);
  });

  // Admin joins a room to watch all ticket updates
  socket.on('joinAdminSupport', async (payload) => {
    if (await socketAuth.canJoinAdminSupport(payload)) socket.join('adminSupport');
  });

  socket.on('disconnect', () => {
    if (socket.data.chatLanguage) {
      broadcastRoomLiveCount(socket.data.chatLanguage);
    }
    console.log('User disconnected:', socket.id);
  });
});

// Port configuration
const PORT = process.env.PORT || 5000;

// Start server AFTER MongoDB connects to prevent buffering timeouts
connectDB()
  .then(async () => {
    // MIGRATION: populate commissionGenerated for existing referral rewards
    try {
      const User = require('./models/User');
      const Transaction = require('./models/Transaction');
      // Only run if we haven't migrated yet
      const alreadyMigrated = await User.findOne({ commissionGenerated: { $gt: 0 } });
      if (!alreadyMigrated) {
        console.log('[MIGRATION] Starting commissionGenerated migration...');
        const txs = await Transaction.find({ transactionType: 'referral_reward', status: { $ne: 'reversed' } });
        let count = 0;
        for (let tx of txs) {
          if (!tx.sourceId) continue;
          const sourceTx = await Transaction.findById(tx.sourceId);
          if (!sourceTx) continue;
          await User.findByIdAndUpdate(sourceTx.userId, { $inc: { commissionGenerated: tx.amount } });
          count++;
        }
        console.log(`[MIGRATION] Updated ${count} commissions.`);
      }
    } catch (e) {
      console.error('[MIGRATION] Error:', e);
    }

    // AUTO-MIGRATION: Ensure all admin accounts are unblocked and permanently fraud-exempt
    try {
      const User = require('./models/User');
      const result = await User.updateMany(
        {
          role: 'admin',
          $or: [
            { fraudExempt: { $ne: true } },
            { isBanned: true },
            { fraudStatus: { $ne: 'clean' } },
            { fraudFlag: { $gt: 0 } }
          ]
        },
        { $set: { fraudStatus: 'clean', fraudFlag: 0, isBanned: false, fraudExempt: true } }
      );
      if (result.modifiedCount > 0) {
        console.log(`[STARTUP] Auto-fixed ${result.modifiedCount} admin account(s) — unbanned & set fraud-exempt.`);
      }
    } catch (e) {
      console.error('[STARTUP] Admin fraud-exempt check error:', e.message);
    }
    server.listen(PORT, () => {
      console.log(`Server runtime initiated on port ${PORT}`);
    });
  })
  .catch((err) => {
    console.error('[Startup] Could not connect to MongoDB, aborting.', err.message);
    process.exit(1);
  });
