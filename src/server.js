// import dotenv from 'dotenv';
// dotenv.config();

// import express from 'express';
// import admin, { initializeFirebase } from './config/firebase.js';
// import connectMongoDB from './config/mongodb.js'; // 🆕 Import MongoDB connector
// import cors from 'cors';


// // Route imports
// import userRoutes from './routes/userRoutes.js';
// import leaderboardRoutes from './routes/leaderboardRoutes.js';
// import paymentRoutes from './routes/paymentRoutes.js';
// import webhookRoutes from './routes/webhookRoute.js';
// import teamRoutes from './routes/teamRoutes.js';
// import packageRoutes from './routes/packageRoutes.js';
// import spinnerRoutes from './routes/spinnerRoutes.js';
// import mapRoutes from './routes/mapRoutes.js';
// import rewardRoutes from './routes/rewardRoutes.js';
// import badgeRoutes from './routes/badgeRoutes.js';
// import achievementRoutes from './routes/achievementRoutes.js';
// import wooRoutes from './routes/wooRoutes.js';
// import historyRoutes from './routes/historyRoutes.js';
// import adminRoutes from './routes/adminRoutes.js';
// import walletRoutes from './routes/walletRoutes.js';
// import eventRoutes from './routes/eventRoutes.js';
// import blockchainRoutes from './routes/blockchainRoutes.js';
// import adRoutes from './routes/adRoutes.js';
// import luckyDrawRoutes from './routes/luckyDrawRoutes.js';
// import cartRoutes from './routes/cartRoutes.js';

// const app = express();

// const ALLOWED_ORIGINS = (process.env.APP_ORIGIN ?? '')
//   .split(',')
//   .map(s => s.trim())
//   .filter(Boolean);

// // app.use(cors({
// //   origin: (origin, cb) => {
// //     // allow curl/Postman (no Origin header)
// //     if (!origin) return cb(null, true);                 // Postman/curl
// //     if (ALLOWED_ORIGINS.includes(origin)) return cb(null, origin);
// //     if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return cb(null, origin);
// //     // exact-match only
// //     return cb(null, ALLOWED_ORIGINS.includes(origin));
// //   },
// //   credentials: true, // <-- REQUIRED for cookies
// //   methods: ['GET','POST','PUT','DELETE','OPTIONS'],
// //   allowedHeaders: ['Content-Type','Authorization'],
// // }));

// app.use(cors({ origin: true, credentials: true }));

// // app.options('*', cors());
// app.options(/.*/, cors());

// app.set('trust proxy', 1);

// // 🛑 Mount webhook before JSON parsing
// app.use('/api', webhookRoutes);

// // ✅ Parse JSON body
// app.use(express.json());
// // app.use(cors());

// // 🔥 Initialize Firebase
// initializeFirebase();

// // 🍃 Connect to MongoDB (will only log success/failure)
// connectMongoDB(); // 🆕 MongoDB now initialized

// // ✅ All API Routes
// app.use('/api/users', userRoutes);
// app.use('/api/leaderboard', leaderboardRoutes);
// app.use('/api/payment', paymentRoutes);
// app.use('/api/teams', teamRoutes);
// app.use('/api/packages', packageRoutes);
// app.use('/api/spinners', spinnerRoutes);
// app.use('/api/maps', mapRoutes);
// app.use('/api/rewards', rewardRoutes);
// app.use('/api/badges', badgeRoutes);
// app.use('/api/achievements', achievementRoutes);
// app.use('/api/woo', wooRoutes);
// app.use('/api/history', historyRoutes);
// app.use('/api/admins', adminRoutes);
// app.use('/api/wallet', walletRoutes);
// app.use('/api/events', eventRoutes);
// app.use('/api/blockchain', blockchainRoutes);
// app.use('/api/ads', adRoutes);
// app.use('/api/luckydraws', luckyDrawRoutes);
// app.use('/api/admin', adminRoutes);
// app.use('/api/cart', cartRoutes); 

// // Health check
// app.get('/', (req, res) => {
//   res.send('Welcome to the RunVerse API (Firebase + MongoDB)');
// });

// // Server setup
// if (process.env.NODE_ENV !== 'production') {
//   const PORT = process.env.PORT || 5000;
//   app.listen(PORT, () => {
//     console.log(`🚀 Server running on port ${PORT}`);
//   });
// }

// export default app;



import dotenv from 'dotenv';
dotenv.config();

import express from 'express';
import admin, { initializeFirebase } from './config/firebase.js';
import connectMongoDB from './config/mongodb.js';
import cors from 'cors';

// Route imports
import userRoutes from './routes/userRoutes.js';
import leaderboardRoutes from './routes/leaderboardRoutes.js';
import paymentRoutes from './routes/paymentRoutes.js';
import webhookRoutes from './routes/webhookRoute.js';
import teamRoutes from './routes/teamRoutes.js';
import packageRoutes from './routes/packageRoutes.js';
import spinnerRoutes from './routes/spinnerRoutes.js';
import mapRoutes from './routes/mapRoutes.js';
import rewardRoutes from './routes/rewardRoutes.js';
import badgeRoutes from './routes/badgeRoutes.js';
import achievementRoutes from './routes/achievementRoutes.js';
import wooRoutes from './routes/wooRoutes.js';
import historyRoutes from './routes/historyRoutes.js';
import adminRoutes from './routes/adminRoutes.js';
import walletRoutes from './routes/walletRoutes.js';
import eventRoutes from './routes/eventRoutes.js';
import blockchainRoutes from './routes/blockchainRoutes.js';
import adRoutes from './routes/adRoutes.js';
import luckyDrawRoutes from './routes/luckyDrawRoutes.js';
import cartRoutes from './routes/cartRoutes.js';

const app = express();

const ALLOWED_ORIGINS = (process.env.APP_ORIGIN ?? '')
  .split(',')
  .map(s => s.trim())
  .filter(Boolean);

// 🔧 CORS Configuration
const corsOptions = {
  origin: (origin, cb) => {
    // Allow requests with no origin (mobile apps, curl, Postman, etc.)
    if (!origin) return cb(null, true);
    
    // Allow localhost in development
    if (process.env.NODE_ENV !== 'production') {
      if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) {
        return cb(null, true);
      }
    }
    
    // Allow configured origins
    if (ALLOWED_ORIGINS.includes(origin)) {
      return cb(null, true);
    }
    
    // Log rejected origins for debugging
    console.log(`🚫 CORS blocked origin: ${origin}`);
    console.log(`🔍 Allowed origins:`, ALLOWED_ORIGINS);
    
    // Reject the origin
    cb(new Error('Not allowed by CORS'));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS', 'PATCH'],
  allowedHeaders: [
    'Content-Type',
    'Authorization',
    'X-Requested-With',
    'Accept',
    'Origin',
    'Cart-Token' // For WooCommerce cart functionality
  ],
  exposedHeaders: ['Cart-Token'], // Expose cart token header to frontend
};

// Apply CORS
app.use(cors(corsOptions));

// Handle preflight requests explicitly
app.options(/.*/, cors(corsOptions));

app.set('trust proxy', 1);

// 🛑 Mount webhook before JSON parsing (webhooks often need raw body)
app.use('/api', webhookRoutes);

// ✅ Parse JSON body
app.use(express.json());

// 🔥 Initialize Firebase
initializeFirebase();

// 🍃 Connect to MongoDB
connectMongoDB();

// ✅ All API Routes
app.use('/api/users', userRoutes);
app.use('/api/leaderboard', leaderboardRoutes);
app.use('/api/payment', paymentRoutes);
app.use('/api/teams', teamRoutes);
app.use('/api/packages', packageRoutes);
app.use('/api/spinners', spinnerRoutes);
app.use('/api/maps', mapRoutes);
app.use('/api/rewards', rewardRoutes);
app.use('/api/badges', badgeRoutes);
app.use('/api/achievements', achievementRoutes);
app.use('/api/woo', wooRoutes);
app.use('/api/history', historyRoutes);
app.use('/api/admins', adminRoutes);
app.use('/api/wallet', walletRoutes);
app.use('/api/events', eventRoutes);
app.use('/api/blockchain', blockchainRoutes);
app.use('/api/ads', adRoutes);
app.use('/api/luckydraws', luckyDrawRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/cart', cartRoutes);

// Health check
app.get('/', (req, res) => {
  res.send('Welcome to the RunVerse API (Firebase + MongoDB)');
});

// Error handling middleware
app.use((error, req, res, next) => {
  if (error.message === 'Not allowed by CORS') {
    res.status(403).json({
      error: 'CORS Error',
      message: 'This origin is not allowed to access this resource',
      origin: req.headers.origin
    });
  } else {
    next(error);
  }
});

// Server setup
if (process.env.NODE_ENV !== 'production') {
  const PORT = process.env.PORT || 5000;
  app.listen(PORT, () => {
    console.log(`🚀 Server running on port ${PORT}`);
    console.log(`🌐 CORS allowed origins:`, ALLOWED_ORIGINS.length ? ALLOWED_ORIGINS : ['localhost (development)']);
  });
}

export default app;