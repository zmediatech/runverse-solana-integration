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

// helper: remove empty-string / null / undefined keys (recursively)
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

// helper: coerce Woo shipping_lines from a selected rate
function buildShippingLines(cart) {
  // Store API commonly exposes selected rates per package:
  // cart.shipping_rates = [{ package_id, rates: [...], selected_rate: { id, name, price }}, ...]
  const lines = [];
  const packages = cart?.shipping_rates || cart?.shipping_packages || [];
  for (const pkg of packages) {
    const sel = pkg.selected_rate || pkg?.rates?.find(r => r.selected);
    if (!sel) continue;
    // Woo expects: method_id, method_title, total (string)
    lines.push({
      method_id: String(sel.id || sel.rate_id || sel.method_id || 'manual'),
      method_title: String(sel.name || sel.label || 'Shipping'),
      total: String(sel.price ?? sel.total ?? '0'),
    });
  }
  return lines;
}

// --- helpers (add below maybeRotateToken) ---
function clearTokenCookie(res) {
  // must match options used when setting the cookie
  res.clearCookie('cart_token', {
    httpOnly: true,
    sameSite: isProd ? 'none' : 'lax',
    secure: isProd,
    path: '/', // important: match default path used in setTokenCookie
  });
}

async function emptyStoreCart(token) {
  // brute-force empty by removing each item (works across WC versions)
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

  // optional: remove applied coupons too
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

    // Build billing/shipping from cart, prune empties
    let billing = pruneEmpty(cart?.billing_address || {});
    let shipping = pruneEmpty(cart?.shipping_address || {});

    // Backfill from Stripe if missing
    const charge = (pi.charges && pi.charges.data && pi.charges.data[0]) || null;
    const stripeEmail =
      pi.receipt_email ||
      charge?.billing_details?.email ||
      charge?.receipt_email ||
      null;

    if (!billing.email && stripeEmail) billing.email = stripeEmail;
    if (!billing.first_name && charge?.billing_details?.name) {
      const parts = String(charge.billing_details.name).trim().split(/\s+/);
      billing.first_name = parts[0];
      if (!billing.last_name && parts.length > 1) billing.last_name = parts.slice(1).join(' ');
    }

    // If still missing a valid email, better to stop here with a clear error
    if (!billing.email) {
      return res.status(400).json({
        error: 'Billing email is required to create Woo order (was empty).',
      });
    }

    // Build line_items (Woo wants product_id, variation_id?, quantity)
    const line_items = (cart?.items || []).map(it => ({
      product_id: Number(it?.id),
      // Only send variation_id if truthy
      ...(it?.variation_id ? { variation_id: Number(it.variation_id) } : {}),
      quantity: Number(it?.quantity || 1),
    }));

    if (!line_items.length) {
      return res.status(400).json({ error: 'Cart is empty.' });
    }

    // Build shipping_lines
    const shipping_lines = buildShippingLines(cart);

    // Currency (Woo expects ISO code like "USD", "PKR")
    const currency =
      cart?.totals?.currency_code ||
      cart?.currency ||
      cart?.currency_code ||
      undefined;

    console.log('Creating Woo order', { wooCustomerId, currency, billing, shipping, line_items, shipping_lines });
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
      // optional meta
      meta_data: [
        { key: 'cart_token', value: token },
        { key: 'stripe_pi', value: pi.id },
      ],
    });

    // Create order
    const orderRes = await wc.post('/orders', orderPayload);

    try {
      await emptyStoreCart(token); // <-- token came from ensureCartToken earlier in this handler
    } catch (err) {
      console.warn('emptyStoreCart failed:', err?.response?.data || err?.message || err);
    }
    clearTokenCookie(res);

    return res.json({ order: orderRes.data, cartCleared: true });
  } catch (err) {
    console.error('Woo order creation error (details):', err?.response?.data || err);
    res.status(500).json({ error: 'Failed to complete checkout' });
  }
});

// ---- ORDER ROUTES ----

// Get orders for a customer
// Query params: ?customer_id=123&page=1&per_page=10&status=any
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

    // Add status filter if not 'any'
    if (status && status !== 'any') {
      params.status = status;
    }

    // Add date filters if provided
    if (after) {
      params.after = after; // ISO 8601 format: 2023-01-01T00:00:00
    }
    if (before) {
      params.before = before;
    }

    console.log('Fetching orders with params:', params);
    
    const response = await wc.get('/orders', { params });
    const orders = response.data;

    // Transform orders to include relevant frontend data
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

    // Get pagination info from headers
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
// URL: /orders/:orderId
router.get('/orders/:orderId', async (req, res) => {
  try {
    const { orderId } = req.params;
    const { customer_id } = req.query;

    if (!orderId) {
      return res.status(400).json({ message: 'orderId is required' });
    }

    console.log(`Fetching order ${orderId} details`);
    
    const response = await wc.get(`/orders/${orderId}`);
    const order = response.data;

    // Verify customer ownership if customer_id provided
    if (customer_id && order.customer_id !== Number(customer_id)) {
      return res.status(403).json({ message: 'Access denied to this order' });
    }

    // Transform order with full details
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

// Get order statuses (useful for filtering)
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
// Body (optional): { resetToken?: boolean }
router.delete('/clear', async (req, res) => {
  try {
    const token = await ensureCartToken(req, res);
    const { resetToken = false } = req.body || {};

    // Remove all items & coupons in the current Store API cart
    await emptyStoreCart(token);

    // Optionally clear the cart_token cookie (forces a brand-new cart next request)
    if (resetToken) {
      clearTokenCookie(res);
      return res.json({ cleared: true, tokenReset: true });
    }

    // Return the (now empty) cart snapshot
    const r = await store.get('/cart', tokenHeader(token));
    maybeRotateToken(req, res, r);
    return res.json({ cleared: true, cart: r.data });
  } catch (e) {
    console.error('Clear cart error:', e?.response?.data || e.message);
    res.status(e.response?.status || 500).json(e.response?.data || { message: e.message });
  }
});



// router.post('/checkout/complete', async (req, res) => {
//   try {
//     const { paymentIntentId, wooCustomerId } = req.body;

//     const pi = await stripe.paymentIntents.retrieve(paymentIntentId);
//     if (pi.status !== 'succeeded') {
//       return res.status(400).json({ error: `PaymentIntent not succeeded: ${pi.status}` });
//     }

//     // Pull cart snapshot again
//     const token = await ensureCartToken(req, res);
//     const cartRes = await store.get('/cart', tokenHeader(token));
//     const cart = cartRes.data;

//     // Build Woo order via REST API
//     const orderPayload = {
//       customer_id: wooCustomerId ? Number(wooCustomerId) : undefined,
//       payment_method: 'stripe_manual',
//       payment_method_title: 'Stripe',
//       set_paid: true,
//       transaction_id: pi.id,
//       currency: cart.currency,
//       billing: cart.billing_address,
//       shipping: cart.shipping_address,
//       line_items: cart.items.map(it => ({
//         product_id: it.id,
//         variation_id: it.variation_id,
//         quantity: it.quantity,
//       })),
//       shipping_lines: (cart.shipping_rates || []).map(rate => ({
//         method_title: rate.name,
//         total: String(rate.price),
//       })),
//     };

//     const orderRes = await wc.post('/orders', orderPayload);
//     res.json({ order: orderRes.data });
//   } catch (err) {
//     console.error('Woo order creation error:', err);
//     res.status(500).json({ error: 'Failed to complete checkout' });
//   }
// }); 


export default router;
