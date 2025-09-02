// cartRoutes.js
// Headless WooCommerce Cart + Checkout via Store API (Cart-Token based)
// Attaches orders to an existing Woo customer using wooCustomerId sent in the request body.

import express from 'express';
import axios from 'axios';
import cookieParser from 'cookie-parser';
import admin from '../config/firebase.js';
import stripe from '../config/stripe.js';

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
    secure: isProd, // for local HTTP dev you can make this conditional on NODE_ENV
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

// ---- CART ROUTES ----

// Get current cart (items, totals, shipping packages, etc.)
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

// Add item to cart (simple or variation)
// Body: { id: number, quantity?: number, variation?: { [attr]: string } | Array<{attribute,value}> }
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
// Body: { key: string, quantity: number }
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
// Body: { key: string }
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
// Body: { code: string }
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
// Body: { code: string }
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
// Body example: { billing_address: {...}, shipping_address: {...} }
router.post('/customer', async (req, res) => {
  try {
    const customerData = JSON.stringify(req.body, null, 2);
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
// Body: { package_id: number, rate_id: string }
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
// Body must include: billing_address, shipping_address, payment_method, payment_data[], AND wooCustomerId
router.post('/checkout', async (req, res) => {
  try {
    const token = await ensureCartToken(req, res);

    // Extract wooCustomerId, send the rest to Store API
    const { wooCustomerId, ...checkoutBody } = req.body || {};

    // 1) Create order via Store API (process payment)
    const r = await store.post('/checkout', checkoutBody, tokenHeader(token));
    maybeRotateToken(req, res, r);

    const data = r.data;                 // Store API response (may include redirect_url)
    const orderId = data?.order_id || data?.id;

    // 2) Attach the order to the existing Woo customer (if provided)
    if (orderId && wooCustomerId) {
      try {
        await wc.put(`/orders/${orderId}`, {
          customer_id: Number(wooCustomerId),
        });
      } catch (err) {
        console.error('Could not attach customer_id to order', err?.response?.data || err.message);
        // Do NOT fail the checkout response if attach fails
      }
    }

    res.json(data);
  } catch (e) {
    res.status(e.response?.status || 500).json(e.response?.data || { message: e.message });
  }
});

// In cartRoutes.js
router.post('/checkout/intent', async (req, res) => {
  try {
    const token = await ensureCartToken(req, res);

    // Fetch cart for totals
    const cartRes = await store.get('/cart', tokenHeader(token));
    maybeRotateToken(req, res, cartRes);

    const cart = cartRes.data;
    const total = parseFloat(cart?.totals?.total_price || '0.00');

    if (total <= 0) {
      return res.status(400).json({ error: 'Cart has no payable total' });
    }

    // Stripe amount in cents
    const amount = Number(cart?.totals?.total_price || 0);
    if (!Number.isFinite(amount) || amount <= 0) {
      return res.status(400).json({ error: 'Cart has no payable total' });
    }

    // Use uid if you want to re-use your existing stripeCustomerId logic
    const { uid, wooCustomerId } = req.body;

    // Fetch or create Stripe customer (reuse your package controller logic)
    let customerId;
    if (uid) {
      const userDoc = await admin.firestore().collection('users').doc(uid).get();
      if (userDoc.exists) {
      const userData = userDoc.data();
      if (userData.stripeCustomerId) {
        customerId = userData.stripeCustomerId;
      }
      // If wooCustomerId not provided in body, get from Firestore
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

    console.log('Creating PaymentIntent', { amount, currency: cart.currency_code, currency2: cart.totals.currency_code, currency3:cart.currency, customerId });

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

router.post('/checkout/complete', async (req, res) => {
  try {
    const { paymentIntentId, wooCustomerId } = req.body;

    const pi = await stripe.paymentIntents.retrieve(paymentIntentId);
    if (pi.status !== 'succeeded') {
      return res.status(400).json({ error: `PaymentIntent not succeeded: ${pi.status}` });
    }

    // Pull cart snapshot again
    const token = await ensureCartToken(req, res);
    const cartRes = await store.get('/cart', tokenHeader(token));
    const cart = cartRes.data;

    // Build Woo order via REST API
    const orderPayload = {
      customer_id: wooCustomerId ? Number(wooCustomerId) : undefined,
      payment_method: 'stripe_manual',
      payment_method_title: 'Stripe',
      set_paid: true,
      transaction_id: pi.id,
      currency: cart.currency,
      billing: cart.billing_address,
      shipping: cart.shipping_address,
      line_items: cart.items.map(it => ({
        product_id: it.id,
        variation_id: it.variation_id,
        quantity: it.quantity,
      })),
      shipping_lines: (cart.shipping_rates || []).map(rate => ({
        method_title: rate.name,
        total: String(rate.price),
      })),
    };

    const orderRes = await wc.post('/orders', orderPayload);
    res.json({ order: orderRes.data });
  } catch (err) {
    console.error('Woo order creation error:', err);
    res.status(500).json({ error: 'Failed to complete checkout' });
  }
});


export default router;
