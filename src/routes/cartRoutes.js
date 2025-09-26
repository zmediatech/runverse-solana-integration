// Updated cartRoutes.js with reward integration
import express from 'express';
import axios from 'axios';
import cookieParser from 'cookie-parser';
import admin from '../config/firebase.js';
import stripe from '../config/stripe.js';
import { 
  getRewardSession, 
  updateRewardSession, 
  getRewardByCartToken 
} from '../utils/rewardSession.js';

const router = express.Router();

// parse cookies within this router (or do it once in app.js)
router.use(cookieParser());

// ---- Store API (cart/checkout) ----
const store = axios.create({
  baseURL: `${process.env.WORDPRESS_SITE_URL}/wp-json/wc/store/v1`,
  timeout: 15000,
});

// ---- Woo REST API (to attach customer_id after checkout) ----
const wc = axios.create({
  baseURL: `${process.env.WORDPRESS_SITE_URL}/wp-json/wc/v3`,
  timeout: 15000,
  auth: {
    username: process.env.WC_CONSUMER_KEY,
    password: process.env.WC_CONSUMER_SECRET,
  },
});

// ---- helpers ----
const tokenHeader = (token) => ({ headers: { 'Cart-Token': token || '' } });

const isProd = process.env.NODE_ENV === 'production';

function setTokenCookie(res, token) {
  if (!token) return;
  res.cookie('cart_token', token, {
    httpOnly: true,
    sameSite: isProd ? 'none' : 'lax',
    secure: isProd,
    maxAge: 30 * 24 * 60 * 60 * 1000, // 30 days
  });
}

async function ensureCartToken(req, res) {
  let token = req.cookies?.cart_token;
  if (!token) {
    const r = await store.get('/cart');
    token = r.headers['cart-token'];
    if (!token) throw new Error('Cart-Token not returned by Store API');
    setTokenCookie(res, token);
  }
  return token;
}

function maybeRotateToken(req, res, r) {
  const newToken = r.headers?.['cart-token'];
  if (newToken && newToken !== req.cookies?.cart_token) {
    setTokenCookie(res, newToken);
  }
}

// ---- REWARD UTILITY FUNCTIONS ----
async function applyRewardToCart(cart, rewardData) {
  const modifiedCart = JSON.parse(JSON.stringify(cart)); // Deep clone
  
  switch (rewardData.type) {
    case 'free_item':
      modifiedCart.items = cart.items.map(item => {
        if ((item.id === rewardData.productId || item.product_id === rewardData.productId)) {
          return {
            ...item,
            prices: {
              ...item.prices,
              price: '0',
              sale_price: '0'
            },
            totals: {
              ...item.totals,
              line_subtotal: '0',
              line_total: '0'
            }
          };
        }
        return item;
      });
      break;
      
    case 'product_discount':
      modifiedCart.items = cart.items.map(item => {
        if (item.id === rewardData.productId || item.product_id === rewardData.productId) {
          const originalPrice = parseInt(item.prices.regular_price || item.prices.price);
          const discountedPrice = Math.round(
            originalPrice * (1 - rewardData.discountPercentage / 100)
          );
          return {
            ...item,
            prices: {
              ...item.prices,
              price: discountedPrice.toString(),
              sale_price: discountedPrice.toString()
            },
            totals: {
              ...item.totals,
              line_subtotal: (discountedPrice * item.quantity).toString(),
              line_total: (discountedPrice * item.quantity).toString()
            }
          };
        }
        return item;
      });
      break;
      
    case 'sitewide_discount':
      modifiedCart.items = cart.items.map(item => {
        const originalPrice = parseInt(item.prices.price);
        const discountedPrice = Math.round(
          originalPrice * (1 - rewardData.discountPercentage / 100)
        );
        return {
          ...item,
          prices: {
            ...item.prices,
            price: discountedPrice.toString(),
            sale_price: discountedPrice.toString()
          },
          totals: {
            ...item.totals,
            line_subtotal: (discountedPrice * item.quantity).toString(),
            line_total: (discountedPrice * item.quantity).toString()
          }
        };
      });
      break;
      
    case 'vendor_discount':
      modifiedCart.items = cart.items.map(item => {
        // Check if this item belongs to the reward vendor
        const itemVendor = item.item_data?.find(data => data.name === 'Vendor')?.value;
        if (itemVendor && itemVendor.toLowerCase().includes(rewardData.vendorId.toLowerCase())) {
          const originalPrice = parseInt(item.prices.price);
          const discountedPrice = Math.round(
            originalPrice * (1 - rewardData.discountPercentage / 100)
          );
          return {
            ...item,
            prices: {
              ...item.prices,
              price: discountedPrice.toString(),
              sale_price: discountedPrice.toString()
            },
            totals: {
              ...item.totals,
              line_subtotal: (discountedPrice * item.quantity).toString(),
              line_total: (discountedPrice * item.quantity).toString()
            }
          };
        }
        return item;
      });
      break;
  }
  
  // Recalculate cart totals
  modifiedCart.totals = recalculateCartTotals(modifiedCart);
  
  return modifiedCart;
}

function recalculateCartTotals(cart) {
  const totals = { ...cart.totals };
  
  // Calculate new subtotal from modified items
  let newSubtotal = 0;
  cart.items.forEach(item => {
    const itemTotal = parseInt(item.totals?.line_total || '0');
    newSubtotal += itemTotal;
  });
  
  totals.total_items = newSubtotal.toString();
  
  // Update total price (items + shipping + tax)
  const shipping = parseInt(totals.total_shipping || '0');
  const tax = parseInt(totals.total_tax || '0');
  
  totals.total_price = (newSubtotal + shipping + tax).toString();
  
  return totals;
}

async function addFreeItemToCart(token, rewardData) {
  try {
    await store.post('/cart/add-item', {
      id: rewardData.productId,
      quantity: 1,
      // WooCommerce Store API doesn't directly support custom metadata
      // We'll handle this in the cart response modification
    }, tokenHeader(token));
  } catch (error) {
    console.error('Error adding free item to cart:', error);
    throw error;
  }
}

async function addDiscountedProductToCart(token, rewardData) {
  try {
    await store.post('/cart/add-item', {
      id: rewardData.productId,
      quantity: 1,
    }, tokenHeader(token));
  } catch (error) {
    console.error('Error adding discounted product to cart:', error);
    throw error;
  }
}

// ---- REWARD MIDDLEWARE ----
// This middleware intercepts cart GET requests to apply reward modifications
// router.use('/cart', async (req, res, next) => {
//   // Only apply to GET requests for the cart
//   if (req.method === 'GET' && req.path === '/') {
//     try {
//       const token = req.cookies?.cart_token;
//       if (!token) return next();
      
//       // Check if this cart has an active reward
//       const activeReward = getRewardByCartToken(token);
//       if (!activeReward || activeReward.expiresAt < new Date()) {
//         return next();
//       }
      
//       // Get cart data from WooCommerce
//       const cartRes = await store.get('/cart', tokenHeader(token));
//       let cart = cartRes.data;
      
//       // Apply reward modifications
//       cart = await applyRewardToCart(cart, activeReward.rewardData);
      
//       // Add reward info to response
//       cart.active_reward = {
//         type: activeReward.rewardData.type,
//         expiresAt: activeReward.expiresAt,
//         remainingSeconds: Math.max(0, Math.floor((activeReward.expiresAt - new Date()) / 1000))
//       };
      
//       // Override response with modified cart
//       return res.json(cart);
//     } catch (error) {
//       console.error('Reward middleware error:', error);
//       // Continue to normal flow if reward processing fails
//     }
//   }
//   next();
// });
// Update the reward middleware to be more specific
// router.use('/cart', async (req, res, next) => {
//   // Only apply to GET requests for the main cart endpoint
//   if (req.method === 'GET' && req.path === '/' && !req.query.skip_reward) {
//     try {
//       const token = req.cookies?.cart_token;
//       if (!token) return next();
      
//       // Check if this cart has an active reward
//       const activeReward = getRewardByCartToken(token);
//       if (!activeReward || activeReward.expiresAt < new Date()) {
//         return next();
//       }
      
//       // Get cart data from WooCommerce first
//       const cartRes = await store.get('/cart', tokenHeader(token));
//       let cart = cartRes.data;
      
//       // Apply reward modifications
//       cart = await applyRewardToCart(cart, activeReward.rewardData);
      
//       // Add reward info to response
//       cart.active_reward = {
//         type: activeReward.rewardData.type,
//         expiresAt: activeReward.expiresAt,
//         remainingSeconds: Math.max(0, Math.floor((activeReward.expiresAt - new Date()) / 1000)),
//         sessionId: Object.keys(activeRewardSessions).find(key => 
//           activeRewardSessions.get(key) === activeReward
//         )
//       };
      
//       // Set proper headers
//       if (cartRes.headers['cart-token']) {
//         res.set('Cart-Token', cartRes.headers['cart-token']);
//       }
      
//       return res.json(cart);
//     } catch (error) {
//       console.error('Reward middleware error:', error);
//       // Continue to normal flow if reward processing fails
//     }
//   }
//   next();
// });

// Update the reward middleware to handle all cart requests properly
router.use(async (req, res, next) => {
  // Apply middleware to all cart-related requests
  if (req.path.startsWith('/cart') || req.path === '/') {
    try {
      const token = req.cookies?.cart_token;
      if (!token) return next();
      
      // Check if this cart has an active reward
      const activeReward = getRewardByCartToken(token);
      if (!activeReward || activeReward.expiresAt < new Date()) {
        return next();
      }

      // For GET requests, modify the response
      if (req.method === 'GET') {
        const originalSend = res.json;
        res.json = function(data) {
          if (data && data.items) {
            // Apply reward modifications to cart data
            const modifiedData = applyRewardToCart(data, activeReward.rewardData);
            modifiedData.active_reward = {
              type: activeReward.rewardData.type,
              expiresAt: activeReward.expiresAt,
              remainingSeconds: Math.max(0, Math.floor((activeReward.expiresAt - new Date()) / 1000)),
              sessionId: activeReward.sessionId
            };
            return originalSend.call(this, modifiedData);
          }
          return originalSend.call(this, data);
        };
      }
      
    } catch (error) {
      console.error('Reward middleware error:', error);
    }
  }
  next();
});

// ---- CART ROUTES ----

// Get current cart (items, totals, shipping packages, etc.)
// This will be intercepted by the middleware above when rewards are active
router.get('/', async (req, res) => {
  try {
    const token = await ensureCartToken(req, res);
    const r = await store.get('/cart', tokenHeader(token));
    maybeRotateToken(req, res, r);
    res.json(r.data);
  } catch (e) {
    res.status(e.response?.status || 500).json(e.response?.data || { message: e.message });
  }
});

const handleActivateReward = async (reward) => {
  if (activeReward) {
    Alert.alert(
      'Active Reward',
      'You already have an active reward. Cancel it to activate a new one.',
      [
        { text: 'Cancel Current', onPress: () => cancelAndActivateNew(reward) },
        { text: 'Keep Current', style: 'cancel' },
      ]
    );
    return;
  }

  try {
    setActivatingReward(reward._id);
    
    const result = await activateReward(uid, reward._id);
    
    if (result.success) {
      // Update local rewards list
      const updatedUserRewards = userRewards.filter(r => r !== reward._id);
      localStorage.setItem('userRewards', JSON.stringify(updatedUserRewards));
      await loadRewards();
      
      Alert.alert(
        'Reward Activated!',
        `Your ${reward.name} is now active. You have 15 minutes to complete your purchase.`,
        [
          {
            text: 'Go Shopping',
            onPress: () => {
              // Navigate based on reward type
              switch(result.rewardType) {
                case 'free_item':
                case 'product_discount':
                  // For specific product rewards, go to shop first, then cart
                  navigate('/app/store/shop');
                  // Add a small delay then navigate to cart to see the added item
                  setTimeout(() => {
                    navigate('/app/store/cart');
                  }, 1000);
                  break;
                case 'sitewide_discount':
                case 'vendor_discount':
                  // For general discounts, go to shop
                  navigate('/app/store/shop');
                  break;
                default:
                  navigate('/app/store/shop');
              }
            },
          },
          { text: 'Stay Here', style: 'cancel' },
        ]
      );
    }
  } catch (error) {
    console.error('Error activating reward:', error);
    Alert.alert('Error', 'Failed to activate reward. Please try again.');
  } finally {
    setActivatingReward(null);
  }
};

// ---- NEW REWARD ROUTES ----

async function addRewardProductToCart(token, rewardData) {
  try {
    switch (rewardData.type) {
      case 'free_item':
        // Check if product is already in cart
        const cartRes = await store.get('/cart', tokenHeader(token));
        const existingItem = cartRes.data.items?.find(item => 
          item.id === rewardData.productId || item.product_id === rewardData.productId
        );
        
        if (!existingItem) {
          await store.post('/cart/add-item', {
            id: rewardData.productId,
            quantity: 1,
          }, tokenHeader(token));
        }
        break;
        
      case 'product_discount':
        // Check if discounted product is already in cart
        const cartRes2 = await store.get('/cart', tokenHeader(token));
        const existingDiscountItem = cartRes2.data.items?.find(item => 
          item.id === rewardData.productId || item.product_id === rewardData.productId
        );
        
        if (!existingDiscountItem) {
          await store.post('/cart/add-item', {
            id: rewardData.productId,
            quantity: 1,
          }, tokenHeader(token));
        }
        break;
    }
  } catch (error) {
    console.error('Error adding reward product to cart:', error);
    // Don't throw - let the reward still activate even if product addition fails
  }
}



// Apply reward to cart session
router.post('/apply-reward', async (req, res) => {
  try {
    const { sessionId } = req.body;
    const token = await ensureCartToken(req, res);
    
    // Get reward session
    const rewardSession = getRewardSession(sessionId);
    if (!rewardSession || rewardSession.expiresAt < new Date()) {
      return res.status(400).json({ error: 'Reward session expired or invalid' });
    }
    
    // Associate cart token with reward session
    rewardSession.cartToken = token;
    updateRewardSession(sessionId, rewardSession);
    
    const { rewardData } = rewardSession;
    
    // Add specific products for certain reward types
    if (rewardData.type === 'free_item' || rewardData.type === 'product_discount') {
      try {
        // Check if product is already in cart
        const cartRes = await store.get('/cart', tokenHeader(token));
        const existingItem = cartRes.data.items?.find(item => 
          item.id === rewardData.productId || item.product_id === rewardData.productId
        );
        
        if (!existingItem) {
          console.log(`Adding reward product ${rewardData.productId} to cart`);
          await store.post('/cart/add-item', {
            id: rewardData.productId,
            quantity: 1,
          }, tokenHeader(token));
        }
      } catch (error) {
        console.error('Error adding reward product to cart:', error);
      }
    }
    
    // Get updated cart with rewards applied
    const cartRes = await store.get('/cart', tokenHeader(token));
    let cart = cartRes.data;
    
    // Apply reward modifications
    cart = await applyRewardToCart(cart, rewardData);
    cart.active_reward = {
      type: rewardData.type,
      expiresAt: rewardSession.expiresAt,
      remainingSeconds: Math.max(0, Math.floor((rewardSession.expiresAt - new Date()) / 1000)),
      sessionId: sessionId
    };
    
    maybeRotateToken(req, res, cartRes);
    res.json({ 
      cart, 
      rewardApplied: true,
      rewardType: rewardData.type,
      productAdded: ['free_item', 'product_discount'].includes(rewardData.type)
    });
    
  } catch (error) {
    console.error('Apply reward error:', error);
    res.status(500).json({ error: 'Failed to apply reward' });
  }
});

// Check active reward for current cart
router.get('/active-reward', async (req, res) => {
  try {
    const token = req.cookies?.cart_token;
    if (!token) {
      return res.json({ hasActiveReward: false });
    }
    
    const activeReward = getRewardByCartToken(token);
    if (!activeReward || activeReward.expiresAt < new Date()) {
      return res.json({ hasActiveReward: false });
    }
    
    res.json({
      hasActiveReward: true,
      rewardType: activeReward.rewardData.type,
      expiresAt: activeReward.expiresAt,
      remainingSeconds: Math.max(0, Math.floor((activeReward.expiresAt - new Date()) / 1000))
    });
  } catch (error) {
    console.error('Check active reward error:', error);
    res.status(500).json({ error: 'Failed to check active reward' });
  }
});

// ---- EXISTING CART ROUTES (keep all your existing routes) ----

// Add item to cart (simple or variation)
router.post('/items', async (req, res) => {
  try {
    const token = await ensureCartToken(req, res);
    const { id, quantity = 1, variation } = req.body || {};

    if (!id) return res.status(400).json({ message: 'Product id is required' });

    let variationArr = [];
    if (Array.isArray(variation)) {
      variationArr = variation;
    } else if (variation && typeof variation === 'object') {
      variationArr = Object.entries(variation).map(([attribute, value]) => ({ attribute, value }));
    }

    const r = await store.post(
      '/cart/add-item',
      { id, quantity, variation: variationArr },
      tokenHeader(token)
    );
    maybeRotateToken(req, res, r);
    res.json(r.data);
  } catch (e) {
    res.status(e.response?.status || 500).json(e.response?.data || { message: e.message });
  }
});

// Update item quantity
router.post('/items/qty', async (req, res) => {
  try {
    const token = await ensureCartToken(req, res);
    const { key, quantity } = req.body || {};
    if (!key || typeof quantity !== 'number') {
      return res.status(400).json({ message: 'key and numeric quantity are required' });
    }
    const r = await store.post(
      '/cart/update-item',
      null,
      { ...tokenHeader(token), params: { key, quantity } }
    );
    maybeRotateToken(req, res, r);
    res.json(r.data);
  } catch (e) {
    res.status(e.response?.status || 500).json(e.response?.data || { message: e.message });
  }
});

// Remove item
router.delete('/items', async (req, res) => {
  try {
    const token = await ensureCartToken(req, res);
    const { key } = req.body || {};
    if (!key) return res.status(400).json({ message: 'key is required' });

    const r = await store.post(
      '/cart/remove-item',
      null,
      { ...tokenHeader(token), params: { key } }
    );
    maybeRotateToken(req, res, r);
    res.json(r.data);
  } catch (e) {
    res.status(e.response?.status || 500).json(e.response?.data || { message: e.message });
  }
});

// Apply coupon
router.post('/coupons', async (req, res) => {
  try {
    const token = await ensureCartToken(req, res);
    const { code } = req.body || {};
    if (!code) return res.status(400).json({ message: 'coupon code is required' });

    const r = await store.post(
      '/cart/apply-coupon',
      null,
      { ...tokenHeader(token), params: { code } }
    );
    maybeRotateToken(req, res, r);
    res.json(r.data);
  } catch (e) {
    res.status(e.response?.status || 500).json(e.response?.data || { message: e.message });
  }
});

// Remove coupon
router.delete('/coupons', async (req, res) => {
  try {
    const token = await ensureCartToken(req, res);
    const { code } = req.body || {};
    if (!code) return res.status(400).json({ message: 'coupon code is required' });

    const r = await store.post(
      '/cart/remove-coupon',
      null,
      { ...tokenHeader(token), params: { code } }
    );
    maybeRotateToken(req, res, r);
    res.json(r.data);
  } catch (e) {
    res.status(e.response?.status || 500).json(e.response?.data || { message: e.message });
  }
});

// Update customer addresses/email/phone (needed for shipping rates)
router.post('/customer', async (req, res) => {
  try {
    const customerData = req.body
    console.log('update-customer body:', customerData);
    const token = await ensureCartToken(req, res);
    console.log('TOKEN:', token);
    const r = await store.post('/cart/update-customer', customerData, tokenHeader(token));
    console.log('update-customer response:', r.data);
    maybeRotateToken(req, res, r);
    res.json(r.data);
  } catch (e) {
    res.status(e.response?.status || 500).json(e.response?.data || { message: e.message });
  }
});

// Select shipping rate
router.post('/shipping', async (req, res) => {
  try {
    const token = await ensureCartToken(req, res);
    const { package_id, rate_id } = req.body || {};
    if (typeof package_id !== 'number' || !rate_id) {
      return res.status(400).json({ message: 'package_id (number) and rate_id are required' });
    }
    const r = await store.post(
      '/cart/select-shipping-rate',
      null,
      { ...tokenHeader(token), params: { package_id, rate_id } }
    );
    maybeRotateToken(req, res, r);
    res.json(r.data);
  } catch (e) {
    res.status(e.response?.status || 500).json(e.response?.data || { message: e.message });
  }
});

// ---- CHECKOUT ROUTES ----

// Get checkout draft (order context)
router.get('/checkout', async (req, res) => {
  try {
    const token = await ensureCartToken(req, res);
    const r = await store.get('/checkout', tokenHeader(token));
    maybeRotateToken(req, res, r);
    res.json(r.data);
  } catch (e) {
    res.status(e.response?.status || 500).json(e.response?.data || { message: e.message });
  }
});

// Update checkout (set payment method, notes, etc.)
router.put('/checkout', async (req, res) => {
  try {
    const token = await ensureCartToken(req, res);
    const r = await store.put(
      '/checkout',
      req.body,
      { ...tokenHeader(token), params: { __experimental_calc_totals: true } }
    );
    maybeRotateToken(req, res, r);
    res.json(r.data);
  } catch (e) {
    res.status(e.response?.status || 500).json(e.response?.data || { message: e.message });
  }
});

// Place order (and process payment), then ATTACH to the existing Woo customer
router.post('/checkout', async (req, res) => {
  try {
    const token = await ensureCartToken(req, res);

    // Extract wooCustomerId, send the rest to Store API
    const { wooCustomerId, ...checkoutBody } = req.body || {};

    // 1) Create order via Store API (process payment)
    const r = await store.post('/checkout', checkoutBody, tokenHeader(token));
    maybeRotateToken(req, res, r);

    const data = r.data;                 
    const orderId = data?.order_id || data?.id;

    // 2) Attach the order to the existing Woo customer (if provided)
    if (orderId && wooCustomerId) {
      try {
        await wc.put(`/orders/${orderId}`, {
          customer_id: Number(wooCustomerId),
        });
      } catch (err) {
        console.error('Could not attach customer_id to order', err?.response?.data || err.message);
      }
    }

    res.json(data);
  } catch (e) {
    res.status(e.response?.status || 500).json(e.response?.data || { message: e.message });
  }
});

// Create Stripe Payment Intent
router.post('/checkout/intent', async (req, res) => {
  try {
    const token = await ensureCartToken(req, res);

    // Fetch cart for totals
    const cartRes = await store.get('/cart', tokenHeader(token));
    maybeRotateToken(req, res, cartRes);

    const cart = cartRes.data;
    const amount = Number(cart?.totals?.total_price || 0);
    if (!Number.isFinite(amount) || amount <= 0) {
      return res.status(400).json({ error: 'Cart has no payable total' });
    }

    const { uid, wooCustomerId } = req.body;

    // Fetch or create Stripe customer
    let customerId;
    if (uid) {
      const userDoc = await admin.firestore().collection('users').doc(uid).get();
      if (userDoc.exists) {
        const userData = userDoc.data();
        if (userData.stripeCustomerId) {
          customerId = userData.stripeCustomerId;
        }
        if (!wooCustomerId && userData.wooCustomerId) {
          req.body.wooCustomerId = userData.wooCustomerId;
        }
      }
      if (!customerId) {
        const user = await admin.auth().getUser(uid);
        const customer = await stripe.customers.create({
          email: user.email,
          metadata: { firebaseUID: uid },
        });
        customerId = customer.id;
        await admin.firestore().collection('users').doc(uid).set(
          { stripeCustomerId: customerId },
          { merge: true }
        );
      }
    }

    const pi = await stripe.paymentIntents.create({
      amount,
      currency: cart.totals.currency_code.toLowerCase(),
      customer: customerId,
      automatic_payment_methods: { enabled: true },
      metadata: {
        firebaseUID: uid || '',
        wooCustomerId: wooCustomerId || '',
        cart_token: token,
      },
    });

    res.json({ clientSecret: pi.client_secret, id: pi.id });
  } catch (err) {
    console.error('Stripe intent error:', err);
    res.status(500).json({ error: 'Failed to create PaymentIntent' });
  }
});

// Complete checkout after successful payment
router.post('/checkout/complete', async (req, res) => {
  try {
    const { paymentIntentId, wooCustomerId } = req.body;
    const pi = await stripe.paymentIntents.retrieve(paymentIntentId);
    if (pi.status !== 'succeeded') {
      return res.status(400).json({ error: `PaymentIntent not succeeded: ${pi.status}` });
    }

    const token = await ensureCartToken(req, res);
    const cartRes = await store.get('/cart', tokenHeader(token));
    const cart = cartRes.data;

    // Build billing/shipping from cart, prune empties
    function pruneEmpty(o) {
      if (o && typeof o === 'object') {
        const out = Array.isArray(o) ? [] : {};
        for (const [k, v] of Object.entries(o)) {
          if (v === '' || v === null || typeof v === 'undefined') continue;
          out[k] = (typeof v === 'object') ? pruneEmpty(v) : v;
        }
        return out;
      }
      return o;
    }

    let billing = pruneEmpty(cart?.billing_address || {});
    let shipping = pruneEmpty(cart?.shipping_address || {});

    // Backfill from Stripe if missing
    const charge = (pi.charges && pi.charges.data && pi.charges.data[0]) || null;
    const stripeEmail = pi.receipt_email || charge?.billing_details?.email || null;

    if (!billing.email && stripeEmail) billing.email = stripeEmail;
    if (!billing.first_name && charge?.billing_details?.name) {
      const parts = String(charge.billing_details.name).trim().split(/\s+/);
      billing.first_name = parts[0];
      if (!billing.last_name && parts.length > 1) billing.last_name = parts.slice(1).join(' ');
    }

    if (!billing.email) {
      return res.status(400).json({
        error: 'Billing email is required to create Woo order.',
      });
    }

    // Build line_items
    const line_items = (cart?.items || []).map(it => ({
      product_id: Number(it?.id),
      ...(it?.variation_id ? { variation_id: Number(it.variation_id) } : {}),
      quantity: Number(it?.quantity || 1),
    }));

    if (!line_items.length) {
      return res.status(400).json({ error: 'Cart is empty.' });
    }

    // Build shipping_lines
    function buildShippingLines(cart) {
      const lines = [];
      const packages = cart?.shipping_rates || cart?.shipping_packages || [];
      for (const pkg of packages) {
        const sel = pkg.selected_rate || pkg?.rates?.find(r => r.selected);
        if (!sel) continue;
        lines.push({
          method_id: String(sel.id || sel.rate_id || sel.method_id || 'manual'),
          method_title: String(sel.name || sel.label || 'Shipping'),
          total: String(sel.price ?? sel.total ?? '0'),
        });
      }
      return lines;
    }

    const shipping_lines = buildShippingLines(cart);
    const currency = cart?.totals?.currency_code || cart?.currency || undefined;

    const orderPayload = pruneEmpty({
      customer_id: wooCustomerId ? Number(wooCustomerId) : undefined,
      payment_method: 'stripe_manual',
      payment_method_title: 'Stripe',
      set_paid: true,
      transaction_id: pi.id,
      currency,
      billing,
      shipping,
      line_items,
      shipping_lines,
      meta_data: [
        { key: 'cart_token', value: token },
        { key: 'stripe_pi', value: pi.id },
      ],
    });

    // Create order
    const orderRes = await wc.post('/orders', orderPayload);

    // Clear cart and cookie
    try {
      await emptyStoreCart(token);
    } catch (err) {
      console.warn('emptyStoreCart failed:', err?.response?.data || err?.message || err);
    }
    clearTokenCookie(res);

    return res.json({ order: orderRes.data, cartCleared: true });
  } catch (err) {
    console.error('Woo order creation error:', err?.response?.data || err);
    res.status(500).json({ error: 'Failed to complete checkout' });
  }
});

// ---- ORDER ROUTES ----

// Get orders for a customer
router.get('/orders', async (req, res) => {
  try {
    const { 
      customer_id, 
      page = 1, 
      per_page = 10, 
      status = 'any',
      after,
      before 
    } = req.query;

    if (!customer_id) {
      return res.status(400).json({ message: 'customer_id is required' });
    }

    const params = {
      customer: Number(customer_id),
      page: Number(page),
      per_page: Number(per_page),
      orderby: 'date',
      order: 'desc',
    };

    if (status && status !== 'any') {
      params.status = status;
    }

    if (after) params.after = after;
    if (before) params.before = before;

    const response = await wc.get('/orders', { params });
    const orders = response.data;

    const transformedOrders = orders.map(order => ({
      id: order.id,
      number: order.number,
      status: order.status,
      date_created: order.date_created,
      date_modified: order.date_modified,
      total: order.total,
      currency: order.currency,
      payment_method: order.payment_method,
      payment_method_title: order.payment_method_title,
      transaction_id: order.transaction_id,
      billing: order.billing,
      shipping: order.shipping,
      line_items: order.line_items.map(item => ({
        id: item.id,
        name: item.name,
        product_id: item.product_id,
        variation_id: item.variation_id,
        quantity: item.quantity,
        price: item.price,
        total: item.total,
        image: item.image?.src || null,
        sku: item.sku,
      })),
      shipping_lines: order.shipping_lines,
      coupon_lines: order.coupon_lines,
      meta_data: order.meta_data?.filter(meta => 
        ['cart_token', 'stripe_pi'].includes(meta.key)
      ) || [],
    }));

    const totalOrders = parseInt(response.headers['x-wp-total'] || '0');
    const totalPages = parseInt(response.headers['x-wp-totalpages'] || '1');

    res.json({
      orders: transformedOrders,
      pagination: {
        current_page: Number(page),
        per_page: Number(per_page),
        total: totalOrders,
        total_pages: totalPages,
        has_next: Number(page) < totalPages,
        has_previous: Number(page) > 1,
      }
    });

  } catch (error) {
    console.error('Error fetching orders:', error?.response?.data || error.message);
    res.status(error.response?.status || 500).json({ 
      message: 'Failed to fetch orders',
      error: error?.response?.data || error.message 
    });
  }
});

// Get specific order details
router.get('/orders/:orderId', async (req, res) => {
  try {
    const { orderId } = req.params;
    const { customer_id } = req.query;

    if (!orderId) {
      return res.status(400).json({ message: 'orderId is required' });
    }

    const response = await wc.get(`/orders/${orderId}`);
    const order = response.data;

    if (customer_id && order.customer_id !== Number(customer_id)) {
      return res.status(403).json({ message: 'Access denied to this order' });
    }

    const transformedOrder = {
      id: order.id,
      number: order.number,
      status: order.status,
      date_created: order.date_created,
      date_modified: order.date_modified,
      total: order.total,
      subtotal: order.subtotal,
      total_tax: order.total_tax,
      shipping_total: order.shipping_total,
      discount_total: order.discount_total,
      currency: order.currency,
      currency_symbol: order.currency_symbol,
      payment_method: order.payment_method,
      payment_method_title: order.payment_method_title,
      transaction_id: order.transaction_id,
      customer_note: order.customer_note,
      billing: order.billing,
      shipping: order.shipping,
      line_items: order.line_items.map(item => ({
        id: item.id,
        name: item.name,
        product_id: item.product_id,
        variation_id: item.variation_id,
        quantity: item.quantity,
        price: item.price,
        total: item.total,
        subtotal: item.subtotal,
        tax_total: item.total_tax,
        image: item.image?.src || null,
        sku: item.sku,
        meta_data: item.meta_data,
      })),
      shipping_lines: order.shipping_lines,
      tax_lines: order.tax_lines,
      fee_lines: order.fee_lines,
      coupon_lines: order.coupon_lines,
      refunds: order.refunds,
      meta_data: order.meta_data,
      order_key: order.order_key,
      links: order._links,
    };

    res.json({ order: transformedOrder });

  } catch (error) {
    console.error('Error fetching order details:', error?.response?.data || error.message);
    res.status(error.response?.status || 500).json({ 
      message: 'Failed to fetch order details',
      error: error?.response?.data || error.message 
    });
  }
});

// Get order statuses
router.get('/order-statuses', async (req, res) => {
  try {
    const response = await wc.get('/orders/statuses');
    res.json(response.data);
  } catch (error) {
    console.error('Error fetching order statuses:', error?.response?.data || error.message);
    res.status(error.response?.status || 500).json({ 
      message: 'Failed to fetch order statuses',
      error: error?.response?.data || error.message 
    });
  }
});

// Clear entire cart (items + coupons)
router.delete('/clear', async (req, res) => {
  try {
    const token = await ensureCartToken(req, res);
    const { resetToken = false } = req.body || {};

    await emptyStoreCart(token);

    if (resetToken) {
      clearTokenCookie(res);
      return res.json({ cleared: true, tokenReset: true });
    }

    const r = await store.get('/cart', tokenHeader(token));
    maybeRotateToken(req, res, r);
    return res.json({ cleared: true, cart: r.data });
  } catch (e) {
    console.error('Clear cart error:', e?.response?.data || e.message);
    res.status(e.response?.status || 500).json(e.response?.data || { message: e.message });
  }
});

// ---- HELPER FUNCTIONS ----

function clearTokenCookie(res) {
  res.clearCookie('cart_token', {
    httpOnly: true,
    sameSite: isProd ? 'none' : 'lax',
    secure: isProd,
    path: '/',
  });
}

async function emptyStoreCart(token) {
  const cartRes = await store.get('/cart', tokenHeader(token));
  const items = cartRes.data?.items || [];

  await Promise.all(
    items.map(it =>
      store.post('/cart/remove-item', null, {
        ...tokenHeader(token),
        params: { key: it.key },
      })
    )
  );

  const applied = cartRes.data?.coupons || [];
  await Promise.all(
    applied.map(c =>
      store.post('/cart/remove-coupon', null, {
        ...tokenHeader(token),
        params: { code: c.code },
      })
    )
  );
}

export default router;

// // Updated cartRoutes.js with proper reward integration
// import express from 'express';
// import axios from 'axios';
// import cookieParser from 'cookie-parser';
// import admin from '../config/firebase.js';
// import stripe from '../config/stripe.js';
// import { 
//   getRewardSession, 
//   updateRewardSession, 
//   getRewardByCartToken 
// } from '../utils/rewardSession.js';

// const router = express.Router();
// router.use(cookieParser());

// const store = axios.create({
//   baseURL: `${process.env.WORDPRESS_SITE_URL}/wp-json/wc/store/v1`,
//   timeout: 15000,
// });

// const wc = axios.create({
//   baseURL: `${process.env.WORDPRESS_SITE_URL}/wp-json/wc/v3`,
//   timeout: 15000,
//   auth: {
//     username: process.env.WC_CONSUMER_KEY,
//     password: process.env.WC_CONSUMER_SECRET,
//   },
// });

// const tokenHeader = (token) => ({ headers: { 'Cart-Token': token || '' } });
// const isProd = process.env.NODE_ENV === 'production';

// function setTokenCookie(res, token) {
//   if (!token) return;
//   res.cookie('cart_token', token, {
//     httpOnly: true,
//     sameSite: isProd ? 'none' : 'lax',
//     secure: isProd,
//     maxAge: 30 * 24 * 60 * 60 * 1000,
//   });
// }

// async function ensureCartToken(req, res) {
//   let token = req.cookies?.cart_token;
//   if (!token) {
//     const r = await store.get('/cart');
//     token = r.headers['cart-token'];
//     if (!token) throw new Error('Cart-Token not returned by Store API');
//     setTokenCookie(res, token);
//   }
//   return token;
// }

// function maybeRotateToken(req, res, r) {
//   const newToken = r.headers?.['cart-token'];
//   if (newToken && newToken !== req.cookies?.cart_token) {
//     setTokenCookie(res, newToken);
//   }
// }

// // FIXED: Proper reward application function
// async function applyRewardToCart(cart, rewardData) {
//   console.log('Applying reward to cart:', rewardData.type, rewardData);
  
//   const modifiedCart = JSON.parse(JSON.stringify(cart));
  
//   switch (rewardData.type) {
//     case 'free_item':
//       modifiedCart.items = cart.items.map(item => {
//         if (parseInt(item.id) === parseInt(rewardData.productId) || 
//             parseInt(item.product_id) === parseInt(rewardData.productId)) {
//           console.log('Making item free:', item.name);
//           return {
//             ...item,
//             prices: {
//               ...item.prices,
//               price: '0',
//               sale_price: '0',
//               regular_price: item.prices.regular_price || item.prices.price
//             },
//             totals: {
//               ...item.totals,
//               line_subtotal: '0',
//               line_total: '0',
//               line_subtotal_tax: '0',
//               line_tax: '0'
//             }
//           };
//         }
//         return item;
//       });
//       break;
      
//     case 'product_discount':
//       modifiedCart.items = cart.items.map(item => {
//         if (parseInt(item.id) === parseInt(rewardData.productId) || 
//             parseInt(item.product_id) === parseInt(rewardData.productId)) {
//           const originalPrice = parseInt(item.prices.regular_price || item.prices.price);
//           const discountedPrice = Math.round(originalPrice * (1 - rewardData.discountPercentage / 100));
//           console.log('Applying product discount:', originalPrice, '->', discountedPrice);
          
//           return {
//             ...item,
//             prices: {
//               ...item.prices,
//               price: discountedPrice.toString(),
//               sale_price: discountedPrice.toString()
//             },
//             totals: {
//               ...item.totals,
//               line_subtotal: (discountedPrice * item.quantity).toString(),
//               line_total: (discountedPrice * item.quantity).toString()
//             }
//           };
//         }
//         return item;
//       });
//       break;
      
//     case 'sitewide_discount':
//       modifiedCart.items = cart.items.map(item => {
//         const originalPrice = parseInt(item.prices.regular_price || item.prices.price);
//         const discountedPrice = Math.round(originalPrice * (1 - rewardData.discountPercentage / 100));
//         console.log('Applying sitewide discount to:', item.name, originalPrice, '->', discountedPrice);
        
//         return {
//           ...item,
//           prices: {
//             ...item.prices,
//             price: discountedPrice.toString(),
//             sale_price: discountedPrice.toString()
//           },
//           totals: {
//             ...item.totals,
//             line_subtotal: (discountedPrice * item.quantity).toString(),
//             line_total: (discountedPrice * item.quantity).toString()
//           }
//         };
//       });
//       break;
      
//     case 'vendor_discount':
//       modifiedCart.items = cart.items.map(item => {
//         const itemVendor = item.item_data?.find(data => data.name === 'Vendor')?.value;
//         if (itemVendor && itemVendor.toLowerCase().includes(rewardData.vendorId.toLowerCase())) {
//           const originalPrice = parseInt(item.prices.regular_price || item.prices.price);
//           const discountedPrice = Math.round(originalPrice * (1 - rewardData.discountPercentage / 100));
//           console.log('Applying vendor discount to:', item.name, originalPrice, '->', discountedPrice);
          
//           return {
//             ...item,
//             prices: {
//               ...item.prices,
//               price: discountedPrice.toString(),
//               sale_price: discountedPrice.toString()
//             },
//             totals: {
//               ...item.totals,
//               line_subtotal: (discountedPrice * item.quantity).toString(),
//               line_total: (discountedPrice * item.quantity).toString()
//             }
//           };
//         }
//         return item;
//       });
//       break;
//   }
  
//   // Recalculate cart totals
//   modifiedCart.totals = recalculateCartTotals(modifiedCart);
//   console.log('Cart totals after reward:', modifiedCart.totals);
  
//   return modifiedCart;
// }

// function recalculateCartTotals(cart) {
//   const totals = { ...cart.totals };
  
//   // Calculate new subtotal from modified items
//   let newSubtotal = 0;
//   cart.items.forEach(item => {
//     const itemTotal = parseInt(item.totals?.line_total || '0');
//     newSubtotal += itemTotal;
//   });
  
//   totals.total_items = newSubtotal.toString();
  
//   // Keep existing shipping and tax for now
//   const shipping = parseInt(totals.total_shipping || '0');
//   const tax = parseInt(totals.total_tax || '0');
  
//   // Update total price
//   totals.total_price = (newSubtotal + shipping + tax).toString();
  
//   return totals;
// }

// // FIXED: Get cart with reward integration
// router.get('/', async (req, res) => {
//   try {
//     const token = await ensureCartToken(req, res);
//     const r = await store.get('/cart', tokenHeader(token));
//     maybeRotateToken(req, res, r);
    
//     let cart = r.data;
    
//     // Check for active reward and apply modifications
//     const activeReward = getRewardByCartToken(token);
//     if (activeReward && activeReward.expiresAt > new Date()) {
//       console.log('Active reward found for cart:', activeReward.rewardData.type);
//       cart = await applyRewardToCart(cart, activeReward.rewardData);
      
//       // Add reward info to response
//       cart.active_reward = {
//         type: activeReward.rewardData.type,
//         expiresAt: activeReward.expiresAt,
//         remainingSeconds: Math.max(0, Math.floor((activeReward.expiresAt - new Date()) / 1000)),
//         sessionId: activeReward.sessionId
//       };
//     }
    
//     res.json(cart);
//   } catch (e) {
//     res.status(e.response?.status || 500).json(e.response?.data || { message: e.message });
//   }
// });

// // FIXED: Apply reward to cart session with proper product addition
// router.post('/apply-reward', async (req, res) => {
//   try {
//     const { sessionId } = req.body;
//     console.log('Applying reward with sessionId:', sessionId);
    
//     const token = await ensureCartToken(req, res);
    
//     // Get reward session
//     const rewardSession = getRewardSession(sessionId);
//     if (!rewardSession || rewardSession.expiresAt < new Date()) {
//       return res.status(400).json({ error: 'Reward session expired or invalid' });
//     }
    
//     console.log('Found reward session:', rewardSession.rewardData.type);
    
//     // Associate cart token with reward session
//     rewardSession.cartToken = token;
//     rewardSession.sessionId = sessionId; // Make sure sessionId is stored
//     updateRewardSession(sessionId, rewardSession);
    
//     const { rewardData } = rewardSession;
    
//     // Add specific products for certain reward types
//     if (rewardData.type === 'free_item' || rewardData.type === 'product_discount') {
//       try {
//         console.log('Adding reward product to cart:', rewardData.productId);
        
//         // Get current cart to check if product already exists
//         const cartRes = await store.get('/cart', tokenHeader(token));
//         const existingItem = cartRes.data.items?.find(item => 
//           parseInt(item.id) === parseInt(rewardData.productId) || 
//           parseInt(item.product_id) === parseInt(rewardData.productId)
//         );
        
//         if (!existingItem) {
//           console.log('Product not in cart, adding...');
//           await store.post('/cart/add-item', {
//             id: parseInt(rewardData.productId),
//             quantity: 1,
//           }, tokenHeader(token));
//           console.log('Product added successfully');
//         } else {
//           console.log('Product already in cart');
//         }
//       } catch (error) {
//         console.error('Error adding reward product to cart:', error.response?.data || error.message);
//         // Don't fail the entire operation
//       }
//     }
    
//     // Get updated cart
//     const cartRes = await store.get('/cart', tokenHeader(token));
//     let cart = cartRes.data;
    
//     // Apply reward modifications
//     cart = await applyRewardToCart(cart, rewardData);
//     cart.active_reward = {
//       type: rewardData.type,
//       expiresAt: rewardSession.expiresAt,
//       remainingSeconds: Math.max(0, Math.floor((rewardSession.expiresAt - new Date()) / 1000)),
//       sessionId: sessionId
//     };
    
//     maybeRotateToken(req, res, cartRes);
    
//     console.log('Reward applied successfully, total:', cart.totals.total_price);
    
//     res.json({ 
//       cart, 
//       rewardApplied: true,
//       rewardType: rewardData.type,
//       productAdded: ['free_item', 'product_discount'].includes(rewardData.type),
//       message: 'Reward applied successfully'
//     });
    
//   } catch (error) {
//     console.error('Apply reward error:', error);
//     res.status(500).json({ error: 'Failed to apply reward', details: error.message });
//   }
// });

// // Check active reward for current cart
// router.get('/active-reward', async (req, res) => {
//   try {
//     const token = req.cookies?.cart_token;
//     if (!token) {
//       return res.json({ hasActiveReward: false });
//     }
    
//     const activeReward = getRewardByCartToken(token);
//     if (!activeReward || activeReward.expiresAt < new Date()) {
//       return res.json({ hasActiveReward: false });
//     }
    
//     res.json({
//       hasActiveReward: true,
//       rewardType: activeReward.rewardData.type,
//       expiresAt: activeReward.expiresAt,
//       remainingSeconds: Math.max(0, Math.floor((activeReward.expiresAt - new Date()) / 1000))
//     });
//   } catch (error) {
//     console.error('Check active reward error:', error);
//     res.status(500).json({ error: 'Failed to check active reward' });
//   }
// });

// // Add item to cart (with reward check)
// router.post('/items', async (req, res) => {
//   try {
//     const token = await ensureCartToken(req, res);
//     const { id, quantity = 1, variation } = req.body || {};

//     if (!id) return res.status(400).json({ message: 'Product id is required' });

//     let variationArr = [];
//     if (Array.isArray(variation)) {
//       variationArr = variation;
//     } else if (variation && typeof variation === 'object') {
//       variationArr = Object.entries(variation).map(([attribute, value]) => ({ attribute, value }));
//     }

//     const r = await store.post(
//       '/cart/add-item',
//       { id, quantity, variation: variationArr },
//       tokenHeader(token)
//     );
//     maybeRotateToken(req, res, r);
    
//     let cart = r.data;
    
//     // Apply rewards if active
//     const activeReward = getRewardByCartToken(token);
//     if (activeReward && activeReward.expiresAt > new Date()) {
//       cart = await applyRewardToCart(cart, activeReward.rewardData);
//       cart.active_reward = {
//         type: activeReward.rewardData.type,
//         expiresAt: activeReward.expiresAt,
//         remainingSeconds: Math.max(0, Math.floor((activeReward.expiresAt - new Date()) / 1000))
//       };
//     }
    
//     res.json(cart);
//   } catch (e) {
//     res.status(e.response?.status || 500).json(e.response?.data || { message: e.message });
//   }
// });

// // Update item quantity (with reward check)
// router.post('/items/qty', async (req, res) => {
//   try {
//     const token = await ensureCartToken(req, res);
//     const { key, quantity } = req.body || {};
//     if (!key || typeof quantity !== 'number') {
//       return res.status(400).json({ message: 'key and numeric quantity are required' });
//     }
//     const r = await store.post(
//       '/cart/update-item',
//       null,
//       { ...tokenHeader(token), params: { key, quantity } }
//     );
//     maybeRotateToken(req, res, r);
    
//     let cart = r.data;
    
//     // Apply rewards if active
//     const activeReward = getRewardByCartToken(token);
//     if (activeReward && activeReward.expiresAt > new Date()) {
//       cart = await applyRewardToCart(cart, activeReward.rewardData);
//       cart.active_reward = {
//         type: activeReward.rewardData.type,
//         expiresAt: activeReward.expiresAt,
//         remainingSeconds: Math.max(0, Math.floor((activeReward.expiresAt - new Date()) / 1000))
//       };
//     }
    
//     res.json(cart);
//   } catch (e) {
//     res.status(e.response?.status || 500).json(e.response?.data || { message: e.message });
//   }
// });

// // Remove item (with reward check)
// router.delete('/items', async (req, res) => {
//   try {
//     const token = await ensureCartToken(req, res);
//     const { key } = req.body || {};
//     if (!key) return res.status(400).json({ message: 'key is required' });

//     const r = await store.post(
//       '/cart/remove-item',
//       null,
//       { ...tokenHeader(token), params: { key } }
//     );
//     maybeRotateToken(req, res, r);
    
//     let cart = r.data;
    
//     // Apply rewards if active
//     const activeReward = getRewardByCartToken(token);
//     if (activeReward && activeReward.expiresAt > new Date()) {
//       cart = await applyRewardToCart(cart, activeReward.rewardData);
//       cart.active_reward = {
//         type: activeReward.rewardData.type,
//         expiresAt: activeReward.expiresAt,
//         remainingSeconds: Math.max(0, Math.floor((activeReward.expiresAt - new Date()) / 1000))
//       };
//     }
    
//     res.json(cart);
//   } catch (e) {
//     res.status(e.response?.status || 500).json(e.response?.data || { message: e.message });
//   }
// });

// // Apply coupon
// router.post('/coupons', async (req, res) => {
//   try {
//     const token = await ensureCartToken(req, res);
//     const { code } = req.body || {};
//     if (!code) return res.status(400).json({ message: 'coupon code is required' });

//     const r = await store.post(
//       '/cart/apply-coupon',
//       null,
//       { ...tokenHeader(token), params: { code } }
//     );
//     maybeRotateToken(req, res, r);
//     res.json(r.data);
//   } catch (e) {
//     res.status(e.response?.status || 500).json(e.response?.data || { message: e.message });
//   }
// });

// // Remove coupon
// router.delete('/coupons', async (req, res) => {
//   try {
//     const token = await ensureCartToken(req, res);
//     const { code } = req.body || {};
//     if (!code) return res.status(400).json({ message: 'coupon code is required' });

//     const r = await store.post(
//       '/cart/remove-coupon',
//       null,
//       { ...tokenHeader(token), params: { code } }
//     );
//     maybeRotateToken(req, res, r);
//     res.json(r.data);
//   } catch (e) {
//     res.status(e.response?.status || 500).json(e.response?.data || { message: e.message });
//   }
// });

// // Update customer addresses/email/phone
// router.post('/customer', async (req, res) => {
//   try {
//     const customerData = req.body
//     const token = await ensureCartToken(req, res);
//     const r = await store.post('/cart/update-customer', customerData, tokenHeader(token));
//     maybeRotateToken(req, res, r);
//     res.json(r.data);
//   } catch (e) {
//     res.status(e.response?.status || 500).json(e.response?.data || { message: e.message });
//   }
// });

// // Get checkout (with reward prices)
// router.get('/checkout', async (req, res) => {
//   try {
//     const token = await ensureCartToken(req, res);
//     const r = await store.get('/checkout', tokenHeader(token));
//     maybeRotateToken(req, res, r);
    
//     let checkout = r.data;
    
//     // Apply rewards to checkout data if active
//     const activeReward = getRewardByCartToken(token);
//     if (activeReward && activeReward.expiresAt > new Date()) {
//       // Apply reward pricing to checkout totals
//       if (checkout.totals) {
//         const cart = await store.get('/cart', tokenHeader(token));
//         const modifiedCart = await applyRewardToCart(cart.data, activeReward.rewardData);
//         checkout.totals = modifiedCart.totals;
//       }
//     }
    
//     res.json(checkout);
//   } catch (e) {
//     res.status(e.response?.status || 500).json(e.response?.data || { message: e.message });
//   }
// });

// // Create Stripe Payment Intent (with correct reward pricing)
// router.post('/checkout/intent', async (req, res) => {
//   try {
//     const token = await ensureCartToken(req, res);

//     // Fetch cart for totals
//     const cartRes = await store.get('/cart', tokenHeader(token));
//     maybeRotateToken(req, res, cartRes);

//     let cart = cartRes.data;
    
//     // Apply rewards to get correct pricing
//     const activeReward = getRewardByCartToken(token);
//     if (activeReward && activeReward.expiresAt > new Date()) {
//       cart = await applyRewardToCart(cart, activeReward.rewardData);
//       console.log('Payment intent using reward pricing:', cart.totals.total_price);
//     }
    
//     const amount = Number(cart?.totals?.total_price || 0);
//     if (!Number.isFinite(amount) || amount <= 0) {
//       return res.status(400).json({ error: 'Cart has no payable total' });
//     }

//     const { uid, wooCustomerId } = req.body;

//     // Fetch or create Stripe customer
//     let customerId;
//     if (uid) {
//       const userDoc = await admin.firestore().collection('users').doc(uid).get();
//       if (userDoc.exists) {
//         const userData = userDoc.data();
//         if (userData.stripeCustomerId) {
//           customerId = userData.stripeCustomerId;
//         }
//         if (!wooCustomerId && userData.wooCustomerId) {
//           req.body.wooCustomerId = userData.wooCustomerId;
//         }
//       }
//       if (!customerId) {
//         const user = await admin.auth().getUser(uid);
//         const customer = await stripe.customers.create({
//           email: user.email,
//           metadata: { firebaseUID: uid },
//         });
//         customerId = customer.id;
//         await admin.firestore().collection('users').doc(uid).set(
//           { stripeCustomerId: customerId },
//           { merge: true }
//         );
//       }
//     }

//     const pi = await stripe.paymentIntents.create({
//       amount,
//       currency: cart.totals.currency_code.toLowerCase(),
//       customer: customerId,
//       automatic_payment_methods: { enabled: true },
//       metadata: {
//         firebaseUID: uid || '',
//         wooCustomerId: wooCustomerId || '',
//         cart_token: token,
//         hasActiveReward: activeReward ? 'true' : 'false',
//         rewardType: activeReward?.rewardData?.type || '',
//       },
//     });

//     res.json({ clientSecret: pi.client_secret, id: pi.id });
//   } catch (err) {
//     console.error('Stripe intent error:', err);
//     res.status(500).json({ error: 'Failed to create PaymentIntent' });
//   }
// });

// // Clear cart
// router.delete('/clear', async (req, res) => {
//   try {
//     const token = await ensureCartToken(req, res);
//     const { resetToken = false } = req.body || {};

//     await emptyStoreCart(token);

//     if (resetToken) {
//       clearTokenCookie(res);
//       return res.json({ cleared: true, tokenReset: true });
//     }

//     const r = await store.get('/cart', tokenHeader(token));
//     maybeRotateToken(req, res, r);
//     return res.json({ cleared: true, cart: r.data });
//   } catch (e) {
//     console.error('Clear cart error:', e?.response?.data || e.message);
//     res.status(e.response?.status || 500).json(e.response?.data || { message: e.message });
//   }
// });

// function clearTokenCookie(res) {
//   res.clearCookie('cart_token', {
//     httpOnly: true,
//     sameSite: isProd ? 'none' : 'lax',
//     secure: isProd,
//     path: '/',
//   });
// }

// async function emptyStoreCart(token) {
//   const cartRes = await store.get('/cart', tokenHeader(token));
//   const items = cartRes.data?.items || [];

//   await Promise.all(
//     items.map(it =>
//       store.post('/cart/remove-item', null, {
//         ...tokenHeader(token),
//         params: { key: it.key },
//       })
//     )
//   );

//   const applied = cartRes.data?.coupons || [];
//   await Promise.all(
//     applied.map(c =>
//       store.post('/cart/remove-coupon', null, {
//         ...tokenHeader(token),
//         params: { code: c.code },
//       })
//     )
//   );
// }

// // Add all other existing routes (orders, etc.) here...
// // [Include all your existing order routes, shipping routes, etc.]

// // Select shipping rate
// router.post('/shipping', async (req, res) => {
//   try {
//     const token = await ensureCartToken(req, res);
//     const { package_id, rate_id } = req.body || {};
//     if (typeof package_id !== 'number' || !rate_id) {
//       return res.status(400).json({ message: 'package_id (number) and rate_id are required' });
//     }
//     const r = await store.post(
//       '/cart/select-shipping-rate',
//       null,
//       { ...tokenHeader(token), params: { package_id, rate_id } }
//     );
//     maybeRotateToken(req, res, r);
//     res.json(r.data);
//   } catch (e) {
//     res.status(e.response?.status || 500).json(e.response?.data || { message: e.message });
//   }
// });

// // ---- CHECKOUT ROUTES ----

// // Update checkout (set payment method, notes, etc.)
// router.put('/checkout', async (req, res) => {
//   try {
//     const token = await ensureCartToken(req, res);
//     const r = await store.put(
//       '/checkout',
//       req.body,
//       { ...tokenHeader(token), params: { __experimental_calc_totals: true } }
//     );
//     maybeRotateToken(req, res, r);
//     res.json(r.data);
//   } catch (e) {
//     res.status(e.response?.status || 500).json(e.response?.data || { message: e.message });
//   }
// });

// // Place order (and process payment), then ATTACH to the existing Woo customer
// router.post('/checkout', async (req, res) => {
//   try {
//     const token = await ensureCartToken(req, res);

//     // Extract wooCustomerId, send the rest to Store API
//     const { wooCustomerId, ...checkoutBody } = req.body || {};

//     // 1) Create order via Store API (process payment)
//     const r = await store.post('/checkout', checkoutBody, tokenHeader(token));
//     maybeRotateToken(req, res, r);

//     const data = r.data;                 
//     const orderId = data?.order_id || data?.id;

//     // 2) Attach the order to the existing Woo customer (if provided)
//     if (orderId && wooCustomerId) {
//       try {
//         await wc.put(`/orders/${orderId}`, {
//           customer_id: Number(wooCustomerId),
//         });
//       } catch (err) {
//         console.error('Could not attach customer_id to order', err?.response?.data || err.message);
//       }
//     }

//     res.json(data);
//   } catch (e) {
//     res.status(e.response?.status || 500).json(e.response?.data || { message: e.message });
//   }
// });

// // Create Stripe Payment Intent
// // router.post('/checkout/intent', async (req, res) => {
// //   try {
// //     const token = await ensureCartToken(req, res);

// //     // Fetch cart for totals
// //     const cartRes = await store.get('/cart', tokenHeader(token));
// //     maybeRotateToken(req, res, cartRes);

// //     const cart = cartRes.data;
// //     const amount = Number(cart?.totals?.total_price || 0);
// //     if (!Number.isFinite(amount) || amount <= 0) {
// //       return res.status(400).json({ error: 'Cart has no payable total' });
// //     }

// //     const { uid, wooCustomerId } = req.body;

// //     // Fetch or create Stripe customer
// //     let customerId;
// //     if (uid) {
// //       const userDoc = await admin.firestore().collection('users').doc(uid).get();
// //       if (userDoc.exists) {
// //         const userData = userDoc.data();
// //         if (userData.stripeCustomerId) {
// //           customerId = userData.stripeCustomerId;
// //         }
// //         if (!wooCustomerId && userData.wooCustomerId) {
// //           req.body.wooCustomerId = userData.wooCustomerId;
// //         }
// //       }
// //       if (!customerId) {
// //         const user = await admin.auth().getUser(uid);
// //         const customer = await stripe.customers.create({
// //           email: user.email,
// //           metadata: { firebaseUID: uid },
// //         });
// //         customerId = customer.id;
// //         await admin.firestore().collection('users').doc(uid).set(
// //           { stripeCustomerId: customerId },
// //           { merge: true }
// //         );
// //       }
// //     }

// //     const pi = await stripe.paymentIntents.create({
// //       amount,
// //       currency: cart.totals.currency_code.toLowerCase(),
// //       customer: customerId,
// //       automatic_payment_methods: { enabled: true },
// //       metadata: {
// //         firebaseUID: uid || '',
// //         wooCustomerId: wooCustomerId || '',
// //         cart_token: token,
// //       },
// //     });

// //     res.json({ clientSecret: pi.client_secret, id: pi.id });
// //   } catch (err) {
// //     console.error('Stripe intent error:', err);
// //     res.status(500).json({ error: 'Failed to create PaymentIntent' });
// //   }
// // });

// // Complete checkout after successful payment
// router.post('/checkout/complete', async (req, res) => {
//   try {
//     const { paymentIntentId, wooCustomerId } = req.body;
//     const pi = await stripe.paymentIntents.retrieve(paymentIntentId);
//     if (pi.status !== 'succeeded') {
//       return res.status(400).json({ error: `PaymentIntent not succeeded: ${pi.status}` });
//     }

//     const token = await ensureCartToken(req, res);
//     const cartRes = await store.get('/cart', tokenHeader(token));
//     const cart = cartRes.data;

//     // Build billing/shipping from cart, prune empties
//     function pruneEmpty(o) {
//       if (o && typeof o === 'object') {
//         const out = Array.isArray(o) ? [] : {};
//         for (const [k, v] of Object.entries(o)) {
//           if (v === '' || v === null || typeof v === 'undefined') continue;
//           out[k] = (typeof v === 'object') ? pruneEmpty(v) : v;
//         }
//         return out;
//       }
//       return o;
//     }

//     let billing = pruneEmpty(cart?.billing_address || {});
//     let shipping = pruneEmpty(cart?.shipping_address || {});

//     // Backfill from Stripe if missing
//     const charge = (pi.charges && pi.charges.data && pi.charges.data[0]) || null;
//     const stripeEmail = pi.receipt_email || charge?.billing_details?.email || null;

//     if (!billing.email && stripeEmail) billing.email = stripeEmail;
//     if (!billing.first_name && charge?.billing_details?.name) {
//       const parts = String(charge.billing_details.name).trim().split(/\s+/);
//       billing.first_name = parts[0];
//       if (!billing.last_name && parts.length > 1) billing.last_name = parts.slice(1).join(' ');
//     }

//     if (!billing.email) {
//       return res.status(400).json({
//         error: 'Billing email is required to create Woo order.',
//       });
//     }

//     // Build line_items
//     const line_items = (cart?.items || []).map(it => ({
//       product_id: Number(it?.id),
//       ...(it?.variation_id ? { variation_id: Number(it.variation_id) } : {}),
//       quantity: Number(it?.quantity || 1),
//     }));

//     if (!line_items.length) {
//       return res.status(400).json({ error: 'Cart is empty.' });
//     }

//     // Build shipping_lines
//     function buildShippingLines(cart) {
//       const lines = [];
//       const packages = cart?.shipping_rates || cart?.shipping_packages || [];
//       for (const pkg of packages) {
//         const sel = pkg.selected_rate || pkg?.rates?.find(r => r.selected);
//         if (!sel) continue;
//         lines.push({
//           method_id: String(sel.id || sel.rate_id || sel.method_id || 'manual'),
//           method_title: String(sel.name || sel.label || 'Shipping'),
//           total: String(sel.price ?? sel.total ?? '0'),
//         });
//       }
//       return lines;
//     }

//     const shipping_lines = buildShippingLines(cart);
//     const currency = cart?.totals?.currency_code || cart?.currency || undefined;

//     const orderPayload = pruneEmpty({
//       customer_id: wooCustomerId ? Number(wooCustomerId) : undefined,
//       payment_method: 'stripe_manual',
//       payment_method_title: 'Stripe',
//       set_paid: true,
//       transaction_id: pi.id,
//       currency,
//       billing,
//       shipping,
//       line_items,
//       shipping_lines,
//       meta_data: [
//         { key: 'cart_token', value: token },
//         { key: 'stripe_pi', value: pi.id },
//       ],
//     });

//     // Create order
//     const orderRes = await wc.post('/orders', orderPayload);

//     // Clear cart and cookie
//     try {
//       await emptyStoreCart(token);
//     } catch (err) {
//       console.warn('emptyStoreCart failed:', err?.response?.data || err?.message || err);
//     }
//     clearTokenCookie(res);

//     return res.json({ order: orderRes.data, cartCleared: true });
//   } catch (err) {
//     console.error('Woo order creation error:', err?.response?.data || err);
//     res.status(500).json({ error: 'Failed to complete checkout' });
//   }
// });

// // ---- ORDER ROUTES ----

// // Get orders for a customer
// router.get('/orders', async (req, res) => {
//   try {
//     const { 
//       customer_id, 
//       page = 1, 
//       per_page = 10, 
//       status = 'any',
//       after,
//       before 
//     } = req.query;

//     if (!customer_id) {
//       return res.status(400).json({ message: 'customer_id is required' });
//     }

//     const params = {
//       customer: Number(customer_id),
//       page: Number(page),
//       per_page: Number(per_page),
//       orderby: 'date',
//       order: 'desc',
//     };

//     if (status && status !== 'any') {
//       params.status = status;
//     }

//     if (after) params.after = after;
//     if (before) params.before = before;

//     const response = await wc.get('/orders', { params });
//     const orders = response.data;

//     const transformedOrders = orders.map(order => ({
//       id: order.id,
//       number: order.number,
//       status: order.status,
//       date_created: order.date_created,
//       date_modified: order.date_modified,
//       total: order.total,
//       currency: order.currency,
//       payment_method: order.payment_method,
//       payment_method_title: order.payment_method_title,
//       transaction_id: order.transaction_id,
//       billing: order.billing,
//       shipping: order.shipping,
//       line_items: order.line_items.map(item => ({
//         id: item.id,
//         name: item.name,
//         product_id: item.product_id,
//         variation_id: item.variation_id,
//         quantity: item.quantity,
//         price: item.price,
//         total: item.total,
//         image: item.image?.src || null,
//         sku: item.sku,
//       })),
//       shipping_lines: order.shipping_lines,
//       coupon_lines: order.coupon_lines,
//       meta_data: order.meta_data?.filter(meta => 
//         ['cart_token', 'stripe_pi'].includes(meta.key)
//       ) || [],
//     }));

//     const totalOrders = parseInt(response.headers['x-wp-total'] || '0');
//     const totalPages = parseInt(response.headers['x-wp-totalpages'] || '1');

//     res.json({
//       orders: transformedOrders,
//       pagination: {
//         current_page: Number(page),
//         per_page: Number(per_page),
//         total: totalOrders,
//         total_pages: totalPages,
//         has_next: Number(page) < totalPages,
//         has_previous: Number(page) > 1,
//       }
//     });

//   } catch (error) {
//     console.error('Error fetching orders:', error?.response?.data || error.message);
//     res.status(error.response?.status || 500).json({ 
//       message: 'Failed to fetch orders',
//       error: error?.response?.data || error.message 
//     });
//   }
// });

// // Get specific order details
// router.get('/orders/:orderId', async (req, res) => {
//   try {
//     const { orderId } = req.params;
//     const { customer_id } = req.query;

//     if (!orderId) {
//       return res.status(400).json({ message: 'orderId is required' });
//     }

//     const response = await wc.get(`/orders/${orderId}`);
//     const order = response.data;

//     if (customer_id && order.customer_id !== Number(customer_id)) {
//       return res.status(403).json({ message: 'Access denied to this order' });
//     }

//     const transformedOrder = {
//       id: order.id,
//       number: order.number,
//       status: order.status,
//       date_created: order.date_created,
//       date_modified: order.date_modified,
//       total: order.total,
//       subtotal: order.subtotal,
//       total_tax: order.total_tax,
//       shipping_total: order.shipping_total,
//       discount_total: order.discount_total,
//       currency: order.currency,
//       currency_symbol: order.currency_symbol,
//       payment_method: order.payment_method,
//       payment_method_title: order.payment_method_title,
//       transaction_id: order.transaction_id,
//       customer_note: order.customer_note,
//       billing: order.billing,
//       shipping: order.shipping,
//       line_items: order.line_items.map(item => ({
//         id: item.id,
//         name: item.name,
//         product_id: item.product_id,
//         variation_id: item.variation_id,
//         quantity: item.quantity,
//         price: item.price,
//         total: item.total,
//         subtotal: item.subtotal,
//         tax_total: item.total_tax,
//         image: item.image?.src || null,
//         sku: item.sku,
//         meta_data: item.meta_data,
//       })),
//       shipping_lines: order.shipping_lines,
//       tax_lines: order.tax_lines,
//       fee_lines: order.fee_lines,
//       coupon_lines: order.coupon_lines,
//       refunds: order.refunds,
//       meta_data: order.meta_data,
//       order_key: order.order_key,
//       links: order._links,
//     };

//     res.json({ order: transformedOrder });

//   } catch (error) {
//     console.error('Error fetching order details:', error?.response?.data || error.message);
//     res.status(error.response?.status || 500).json({ 
//       message: 'Failed to fetch order details',
//       error: error?.response?.data || error.message 
//     });
//   }
// });

// // Get order statuses
// router.get('/order-statuses', async (req, res) => {
//   try {
//     const response = await wc.get('/orders/statuses');
//     res.json(response.data);
//   } catch (error) {
//     console.error('Error fetching order statuses:', error?.response?.data || error.message);
//     res.status(error.response?.status || 500).json({ 
//       message: 'Failed to fetch order statuses',
//       error: error?.response?.data || error.message 
//     });
//   }
// });

// // Clear entire cart (items + coupons)
// // router.delete('/clear', async (req, res) => {
// //   try {
// //     const token = await ensureCartToken(req, res);
// //     const { resetToken = false } = req.body || {};

// //     await emptyStoreCart(token);

// //     if (resetToken) {
// //       clearTokenCookie(res);
// //       return res.json({ cleared: true, tokenReset: true });
// //     }

// //     const r = await store.get('/cart', tokenHeader(token));
// //     maybeRotateToken(req, res, r);
// //     return res.json({ cleared: true, cart: r.data });
// //   } catch (e) {
// //     console.error('Clear cart error:', e?.response?.data || e.message);
// //     res.status(e.response?.status || 500).json(e.response?.data || { message: e.message });
// //   }
// // });

// // ---- HELPER FUNCTIONS ----

// // function clearTokenCookie(res) {
// //   res.clearCookie('cart_token', {
// //     httpOnly: true,
// //     sameSite: isProd ? 'none' : 'lax',
// //     secure: isProd,
// //     path: '/',
// //   });
// // }

// // async function emptyStoreCart(token) {
// //   const cartRes = await store.get('/cart', tokenHeader(token));
// //   const items = cartRes.data?.items || [];

// //   await Promise.all(
// //     items.map(it =>
// //       store.post('/cart/remove-item', null, {
// //         ...tokenHeader(token),
// //         params: { key: it.key },
// //       })
// //     )
// //   );

// //   const applied = cartRes.data?.coupons || [];
// //   await Promise.all(
// //     applied.map(c =>
// //       store.post('/cart/remove-coupon', null, {
// //         ...tokenHeader(token),
// //         params: { code: c.code },
// //       })
// //     )
// //   );
// // }

// export default router;