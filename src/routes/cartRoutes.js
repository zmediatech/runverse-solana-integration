// // Updated cartRoutes.js with reward integration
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

// // parse cookies within this router (or do it once in app.js)
// router.use(cookieParser());

// // ---- Store API (cart/checkout) ----
// const store = axios.create({
//   baseURL: `${process.env.WORDPRESS_SITE_URL}/wp-json/wc/store/v1`,
//   timeout: 15000,
// });

// // ---- Woo REST API (to attach customer_id after checkout) ----
// const wc = axios.create({
//   baseURL: `${process.env.WORDPRESS_SITE_URL}/wp-json/wc/v3`,
//   timeout: 15000,
//   auth: {
//     username: process.env.WC_CONSUMER_KEY,
//     password: process.env.WC_CONSUMER_SECRET,
//   },
// });

// // ---- helpers ----
// const tokenHeader = (token) => ({ headers: { 'Cart-Token': token || '' } });

// // const isProd = process.env.NODE_ENV === 'production';
// const isProd = true; // Always treat as production for cookie settings

// // function setTokenCookie(res, token) {
// //   if (!token) return;
// //   res.cookie('cart_token', token, {
// //     httpOnly: true,
// //     sameSite: isProd ? 'none' : 'lax',
// //     secure: isProd,
// //     maxAge: 30 * 24 * 60 * 60 * 1000, // 30 days
// //   });
// // }

// function setTokenCookie(res, token) {
//   if (!token) return;
  
//   // const isProd = process.env.NODE_ENV === 'production';
//   const isProd = true; // Always treat as production for cookie settings
  
//   const cookieOptions = {
//     httpOnly: true,
//     maxAge: 30 * 24 * 60 * 60 * 1000, // 30 days
//   };

//   if (isProd) {
//     // Production settings for cross-origin
//     cookieOptions.sameSite = 'none';
//     cookieOptions.secure = true; // REQUIRED for sameSite: 'none'
//     // Optionally set domain if needed
//     // cookieOptions.domain = '.yourdomain.com'; 
//   } else {
//     // Development settings
//     cookieOptions.sameSite = 'lax';
//     cookieOptions.secure = false;
//   }
  
//   console.log('[COOKIE] Setting cart_token cookie:', {
//     token: token.substring(0, 10) + '...',
//     options: cookieOptions
//   });
  
//   res.cookie('cart_token', token, cookieOptions);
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

// // ---- REWARD UTILITY FUNCTIONS ----
// function applyRewardToCart(cart, rewardData) {
//   if (!cart || !cart.items || !rewardData) return cart;
  
//   console.log('[applyRewardToCart] Applying reward:', rewardData.type, 'to', cart.items.length, 'items');
  
//   const modifiedCart = JSON.parse(JSON.stringify(cart)); // Deep clone
  
//   switch (rewardData.type) {
//     case 'free_item':
//       modifiedCart.items = cart.items.map(item => {
//         if ((item.id === rewardData.productId || item.product_id === rewardData.productId)) {
//           console.log('[applyRewardToCart] Making item free:', item.name);
//           return {
//             ...item,
//             prices: {
//               ...item.prices,
//               price: '0',
//               sale_price: '0'
//             },
//             totals: {
//               ...item.totals,
//               line_subtotal: '0',
//               line_total: '0'
//             },
//             // Mark as reward item for frontend
//             is_reward_item: true,
//             reward_type: 'free_item'
//           };
//         }
//         return item;
//       });
//       break;
      
//     case 'product_discount':
//       modifiedCart.items = cart.items.map(item => {
//         if (item.id === rewardData.productId || item.product_id === rewardData.productId) {
//           const originalPrice = parseInt(item.prices.regular_price || item.prices.price);
//           const discountedPrice = Math.round(
//             originalPrice * (1 - rewardData.discountPercentage / 100)
//           );
//           console.log('[applyRewardToCart] Discounting item:', item.name, 'from', originalPrice, 'to', discountedPrice);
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
//             },
//             // Mark as reward item for frontend
//             is_reward_item: true,
//             reward_type: 'product_discount',
//             reward_discount_percentage: rewardData.discountPercentage
//           };
//         }
//         return item;
//       });
//       break;
      
//     case 'sitewide_discount':
//       modifiedCart.items = cart.items.map(item => {
//         const originalPrice = parseInt(item.prices.price);
//         const discountedPrice = Math.round(
//           originalPrice * (1 - rewardData.discountPercentage / 100)
//         );
//         console.log('[applyRewardToCart] Sitewide discount on:', item.name, 'from', originalPrice, 'to', discountedPrice);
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
//           },
//           // Mark as reward item for frontend
//           is_reward_item: true,
//           reward_type: 'sitewide_discount',
//           reward_discount_percentage: rewardData.discountPercentage
//         };
//       });
//       break;
      
//     case 'vendor_discount':
//       modifiedCart.items = cart.items.map(item => {
//         // Check if this item belongs to the reward vendor
//         const itemVendor = item.item_data?.find(data => data.name === 'Vendor')?.value;
//         if (itemVendor && itemVendor.toLowerCase().includes(rewardData.vendorId.toLowerCase())) {
//           const originalPrice = parseInt(item.prices.price);
//           const discountedPrice = Math.round(
//             originalPrice * (1 - rewardData.discountPercentage / 100)
//           );
//           console.log('[applyRewardToCart] Vendor discount on:', item.name, 'from', originalPrice, 'to', discountedPrice);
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
//             },
//             // Mark as reward item for frontend
//             is_reward_item: true,
//             reward_type: 'vendor_discount',
//             reward_discount_percentage: rewardData.discountPercentage
//           };
//         }
//         return item;
//       });
//       break;
//   }
  
//   // Recalculate cart totals
//   modifiedCart.totals = recalculateCartTotals(modifiedCart);
  
//   console.log('[applyRewardToCart] Cart totals after reward:', modifiedCart.totals);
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
  
//   // Update total price (items + shipping + tax)
//   const shipping = parseInt(totals.total_shipping || '0');
//   const tax = parseInt(totals.total_tax || '0');
  
//   totals.total_price = (newSubtotal + shipping + tax).toString();
  
//   return totals;
// }


// // ---- FIXED REWARD MIDDLEWARE ----
// // This middleware intercepts ALL cart responses to apply reward modifications
// router.use(async (req, res, next) => {
//   // Only apply to cart-related GET requests (data retrieval)
//   if (req.method === 'GET' && (req.path === '/' || req.path.startsWith('/cart'))) {
//     try {
//       const token = req.cookies?.cart_token;
//       if (!token) return next();
      
//       // Check if this cart has an active reward
//       const activeReward = getRewardByCartToken(token);
//       if (!activeReward || activeReward.expiresAt < new Date()) {
//         return next();
//       }

//       console.log('[REWARD MIDDLEWARE] Found active reward:', activeReward.rewardData.type);

//       // Override res.json to modify cart data before sending
//       const originalJson = res.json;
//       res.json = function(data) {
//         if (data && data.items && Array.isArray(data.items)) {
//           console.log('[REWARD MIDDLEWARE] Modifying cart response with reward data');
          
//           // Apply reward modifications
//           const modifiedData = applyRewardToCart(data, activeReward.rewardData);
          
//           // Add reward info to response
//           modifiedData.active_reward = {
//             type: activeReward.rewardData.type,
//             expiresAt: activeReward.expiresAt,
//             remainingSeconds: Math.max(0, Math.floor((activeReward.expiresAt - new Date()) / 1000)),
//             sessionId: activeReward.sessionId,
//             discountPercentage: activeReward.rewardData.discountPercentage || null,
//             productId: activeReward.rewardData.productId || null
//           };
          
//           return originalJson.call(this, modifiedData);
//         }
//         return originalJson.call(this, data);
//       };
      
//     } catch (error) {
//       console.error('[REWARD MIDDLEWARE] Error:', error);
//     }
//   }
//   next();
// });

// // Update the reward middleware to handle all cart requests properly
// // router.use(async (req, res, next) => {
// //   // Apply middleware to all cart-related requests
// //   if (req.path.startsWith('/cart') || req.path === '/') {
// //     try {
// //       const token = req.cookies?.cart_token;
// //       if (!token) return next();
      
// //       // Check if this cart has an active reward
// //       const activeReward = getRewardByCartToken(token);
// //       if (!activeReward || activeReward.expiresAt < new Date()) {
// //         return next();
// //       }

// //       // For GET requests, modify the response
// //       if (req.method === 'GET') {
// //         const originalSend = res.json;
// //         res.json = function(data) {
// //           if (data && data.items) {
// //             // Apply reward modifications to cart data
// //             const modifiedData = applyRewardToCart(data, activeReward.rewardData);
// //             modifiedData.active_reward = {
// //               type: activeReward.rewardData.type,
// //               expiresAt: activeReward.expiresAt,
// //               remainingSeconds: Math.max(0, Math.floor((activeReward.expiresAt - new Date()) / 1000)),
// //               sessionId: activeReward.sessionId
// //             };
// //             return originalSend.call(this, modifiedData);
// //           }
// //           return originalSend.call(this, data);
// //         };
// //       }
      
// //     } catch (error) {
// //       console.error('Reward middleware error:', error);
// //     }
// //   }
// //   next();
// // });

// // ---- CART ROUTES ----

// // Get current cart (items, totals, shipping packages, etc.)
// // This will be intercepted by the middleware above when rewards are active
// router.get('/', async (req, res) => {
//   try {
//     const token = await ensureCartToken(req, res);
//     const r = await store.get('/cart', tokenHeader(token));
//     maybeRotateToken(req, res, r);
//     res.json(r.data);
//   } catch (e) {
//     console.error('[GET CART] Error:', e);
//     res.status(e.response?.status || 500).json(e.response?.data || { message: e.message });
//   }
// });

// // Apply reward to cart session
// router.post('/apply-reward', async (req, res) => {
//   try {
//     const { sessionId } = req.body;
//     if (!sessionId) {
//       return res.status(400).json({ error: 'Session ID is required' });
//     }

//     const token = await ensureCartToken(req, res);
    
//     // Get reward session
//     const rewardSession = getRewardSession(sessionId);
//     if (!rewardSession || rewardSession.expiresAt < new Date()) {
//       return res.status(400).json({ error: 'Reward session expired or invalid' });
//     }
    
//     console.log('[APPLY REWARD] Applying reward session:', sessionId, 'type:', rewardSession.rewardData.type);
    
//     // Associate cart token with reward session
//     rewardSession.cartToken = token;
//     updateRewardSession(sessionId, rewardSession);
    
//     const { rewardData } = rewardSession;
    
//     // Add specific products for certain reward types FIRST
//     if (rewardData.type === 'free_item' || rewardData.type === 'product_discount') {
//       try {
//         // Check if product is already in cart
//         const cartRes = await store.get('/cart', tokenHeader(token));
//         const existingItem = cartRes.data.items?.find(item => 
//           item.id === rewardData.productId || item.product_id === rewardData.productId
//         );
        
//         if (!existingItem) {
//           console.log('[APPLY REWARD] Adding reward product to cart:', rewardData.productId);
//           await store.post('/cart/add-item', {
//             id: rewardData.productId,
//             quantity: 1,
//           }, tokenHeader(token));
//         } else {
//           console.log('[APPLY REWARD] Product already in cart:', rewardData.productId);
//         }
//       } catch (error) {
//         console.error('[APPLY REWARD] Error adding product to cart:', error);
//         // Continue anyway - reward can still be applied to existing cart
//       }
//     }
    
//     // Get updated cart - middleware will apply reward modifications automatically
//     const cartRes = await store.get('/cart', tokenHeader(token));
//     const cart = cartRes.data;
    
//     maybeRotateToken(req, res, cartRes);
    
//     res.json({ 
//       success: true,
//       rewardApplied: true,
//       rewardType: rewardData.type,
//       productAdded: ['free_item', 'product_discount'].includes(rewardData.type),
//       message: 'Reward successfully applied to cart'
//     });
    
//   } catch (error) {
//     console.error('[APPLY REWARD] Error:', error);
//     res.status(500).json({ error: 'Failed to apply reward' });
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
//       remainingSeconds: Math.max(0, Math.floor((activeReward.expiresAt - new Date()) / 1000)),
//       sessionId: activeReward.sessionId,
//       discountPercentage: activeReward.rewardData.discountPercentage || null,
//       productId: activeReward.rewardData.productId || null
//     });
//   } catch (error) {
//     console.error('[ACTIVE REWARD] Error:', error);
//     res.status(500).json({ error: 'Failed to check active reward' });
//   }
// });

// // ---- EXISTING CART ROUTES (keep all your existing routes) ----

// // Add item to cart (simple or variation)
// // router.post('/items', async (req, res) => {
// //   try {
// //     const token = await ensureCartToken(req, res);
// //     const { id, quantity = 1, variation } = req.body || {};

// //     if (!id) return res.status(400).json({ message: 'Product id is required' });

// //     let variationArr = [];
// //     if (Array.isArray(variation)) {
// //       variationArr = variation;
// //     } else if (variation && typeof variation === 'object') {
// //       variationArr = Object.entries(variation).map(([attribute, value]) => ({ attribute, value }));
// //     }

// //     const r = await store.post(
// //       '/cart/add-item',
// //       { id, quantity, variation: variationArr },
// //       tokenHeader(token)
// //     );
// //     maybeRotateToken(req, res, r);
// //     res.json(r.data);
// //   } catch (e) {
// //     res.status(e.response?.status || 500).json(e.response?.data || { message: e.message });
// //   }
// // });
// router.post('/items', async (req, res) => {
//   console.log("🛒 [Add to Cart] Incoming request:", req.body);

//   try {
//     // Step 1: Ensure cart token
//     const token = await ensureCartToken(req, res);
//     console.log("🔑 [Cart Token] Retrieved token:", token ? "✅ Present" : "❌ Missing");

//     const { id, quantity = 1, variation } = req.body || {};

//     if (!id) {
//       console.error("❌ Missing product id in request");
//       return res.status(400).json({ message: 'Product id is required' });
//     }

//     // Step 2: Prepare variation data
//     let variationArr = [];
//     if (Array.isArray(variation)) {
//       variationArr = variation;
//     } else if (variation && typeof variation === 'object') {
//       variationArr = Object.entries(variation).map(([attribute, value]) => ({ attribute, value }));
//     }

//     console.log("🧩 [Variation Data]:", variationArr);

//     // Step 3: Send request to WooCommerce Store API
//     console.log("🌐 [WooCommerce API] Sending POST /cart/add-item ...");

//     const r = await store.post(
//       '/cart/add-item',
//       { id, quantity, variation: variationArr },
//       tokenHeader(token)
//     );

//     console.log("✅ [WooCommerce Response] Status:", r.status);
//     console.log("🧾 [WooCommerce Response] Data:", r.data);

//     // Step 4: Rotate token if needed
//     maybeRotateToken(req, res, r);
//     console.log("🔄 [Cart Token] Checked and rotated if required");

//     // Step 5: Respond to frontend
//     return res.status(200).json(r.data);

//   } catch (e) {
//     console.error("💥 [Add to Cart] Error caught:");
//     if (e.response) {
//       console.error("🧨 WooCommerce responded with error:", {
//         status: e.response.status,
//         data: e.response.data,
//       });
//       return res
//         .status(e.response.status)
//         .json(e.response.data || { message: "WooCommerce error occurred" });
//     } else if (e.request) {
//       console.error("📡 No response from WooCommerce:", e.request);
//       return res.status(504).json({ message: "No response from WooCommerce server" });
//     } else {
//       console.error("⚙️ Internal error:", e.message);
//       return res.status(500).json({ message: e.message });
//     }
//   }
// });

// // Update item quantity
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
//     res.json(r.data);
//   } catch (e) {
//     res.status(e.response?.status || 500).json(e.response?.data || { message: e.message });
//   }
// });

// // Remove item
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
//     res.json(r.data);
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

// // Update customer addresses/email/phone (needed for shipping rates)
// router.post('/customer', async (req, res) => {
//   try {
//     const customerData = req.body
//     console.log('update-customer body:', customerData);
//     const token = await ensureCartToken(req, res);
//     console.log('TOKEN:', token);
//     const r = await store.post('/cart/update-customer', customerData, tokenHeader(token));
//     console.log('update-customer response:', r.data);
//     maybeRotateToken(req, res, r);
//     res.json(r.data);
//   } catch (e) {
//     res.status(e.response?.status || 500).json(e.response?.data || { message: e.message });
//   }
// });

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

// // ---- CHECKOUT ROUTES ----

// // Get checkout draft (order context)
// router.get('/checkout', async (req, res) => {
//   try {
//     const token = await ensureCartToken(req, res);
//     const r = await store.get('/checkout', tokenHeader(token));
//     maybeRotateToken(req, res, r);
//     res.json(r.data);
//   } catch (e) {
//     res.status(e.response?.status || 500).json(e.response?.data || { message: e.message });
//   }
// });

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

// //     // Fetch cart for totals - middleware will apply rewards automatically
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

// //     console.log('[STRIPE INTENT] Creating payment intent for amount:', amount);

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
// router.post('/checkout/intent', async (req, res) => {
//   try {
//     const token = await ensureCartToken(req, res);

//     // Fetch cart for totals
//     const cartRes = await store.get('/cart', tokenHeader(token));
//     maybeRotateToken(req, res, cartRes);

//     const cart = cartRes.data;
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
//       },
//     });

//     res.json({ clientSecret: pi.client_secret, id: pi.id });
//   } catch (err) {
//     console.error('Stripe intent error:', err);
//     res.status(500).json({ error: 'Failed to create PaymentIntent' });
//   }
// });

// // Complete checkout after successful payment
// router.post('/checkout/complete', async (req, res) => {
//   try {
//     const { paymentIntentId, wooCustomerId } = req.body;
//     const pi = await stripe.paymentIntents.retrieve(paymentIntentId);
//     if (pi.status !== 'succeeded') {
//       return res.status(400).json({ error: `PaymentIntent not succeeded: ${pi.status}` });
//     }

//     const token = await ensureCartToken(req, res);
//     // Get cart with reward modifications applied automatically by middleware
//     const cartRes = await store.get('/cart', tokenHeader(token));
//     const cart = cartRes.data;

//     console.log('[CHECKOUT COMPLETE] Processing order with reward-modified cart');

//     // Build order with the reward-modified prices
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

//     // Build line_items with reward-modified prices
//     const line_items = (cart?.items || []).map(it => {
//       const baseItem = {
//         product_id: Number(it?.id),
//         quantity: Number(it?.quantity || 1),
//       };

//       // If this is a reward item, we need to apply the discount at the order level
//       if (it.is_reward_item) {
//         console.log('[CHECKOUT COMPLETE] Processing reward item:', it.name, 'type:', it.reward_type);
        
//         // Add custom price for reward items
//         if (it.reward_type === 'free_item') {
//           baseItem.subtotal = '0';
//           baseItem.total = '0';
//         } else if (it.prices?.price) {
//           // Use the discounted price from the reward calculation
//           const discountedTotal = (parseInt(it.prices.price) * it.quantity).toString();
//           baseItem.subtotal = discountedTotal;
//           baseItem.total = discountedTotal;
//         }
//       }

//       return baseItem;
//     });

//     if (!line_items.length) {
//       return res.status(400).json({ error: 'Cart is empty.' });
//     }

//     // Rest of checkout completion logic...
//     const orderPayload = pruneEmpty({
//       customer_id: wooCustomerId ? Number(wooCustomerId) : undefined,
//       payment_method: 'stripe_manual',
//       payment_method_title: 'Stripe',
//       set_paid: true,
//       transaction_id: pi.id,
//       currency: cart?.totals?.currency_code || 'USD',
//       billing,
//       shipping,
//       line_items,
//       meta_data: [
//         { key: 'cart_token', value: token },
//         { key: 'stripe_pi', value: pi.id },
//         ...(cart.active_reward ? [{ key: 'reward_applied', value: JSON.stringify(cart.active_reward) }] : [])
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


// export default router;

// Updated cartRoutes.js - Handle both cookies and headers
import express from 'express';
import axios from 'axios';
import cookieParser from 'cookie-parser';
import admin from '../config/firebase.js';
import stripe from '../config/stripe.js';
import { 
  getRewardSession, 
  updateRewardSession, 
  getRewardByCartToken,
  verifyRewardToken 
} from '../utils/rewardSession.js';

const router = express.Router();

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

// ---- ENHANCED TOKEN HELPERS ----

// const isProd = process.env.NODE_ENV === 'production';
const isProd = true;

/**
 * Get cart token from request (supports both cookies and headers)
 */
function getTokenFromRequest(req) {
  // First try to get from header (mobile apps)
  let token = req.headers['cart-token'] || req.headers['Cart-Token'];
  
  // Fallback to cookie (web browsers)
  if (!token) {
    token = req.cookies?.cart_token;
  }
  
  console.log('[getTokenFromRequest] Token source:', token ? (req.headers['cart-token'] ? 'header' : 'cookie') : 'none');
  return token;
}

/**
 * Set cart token in response (both cookie and header)
 */
function setTokenResponse(res, token) {
  if (!token) return;
  
  // Set as cookie for web browsers
  res.cookie('cart_token', token, {
    httpOnly: true,
    sameSite: isProd ? 'none' : 'lax',
    secure: isProd,
    maxAge: 30 * 24 * 60 * 60 * 1000, // 30 days
  });
  
  // Also set in header for mobile apps to read
  res.setHeader('Cart-Token', token);
  
  console.log('[setTokenResponse] Token set in cookie and header:', token);
}

/**
 * Clear cart token from response (both cookie and header)
 */
function clearTokenResponse(res) {
  res.clearCookie('cart_token', {
    httpOnly: true,
    sameSite: isProd ? 'none' : 'lax',
    secure: isProd,
    path: '/',
  });
  res.setHeader('Cart-Token', '');
  console.log('[clearTokenResponse] Token cleared');
}

/**
 * Ensure cart token exists (get from request or create new)
 */
async function ensureCartToken(req, res) {
  let token = getTokenFromRequest(req);
  
  if (!token) {
    console.log('[ensureCartToken] No token found, creating new cart');
    // Create new cart to get token
    const r = await store.get('/cart');
    token = r.headers['cart-token'];
    
    if (!token) {
      throw new Error('Cart-Token not returned by Store API');
    }
    
    setTokenResponse(res, token);
    console.log('[ensureCartToken] New token created:', token);
  } else {
    console.log('[ensureCartToken] Using existing token:', token);
  }
  
  return token;
}

/**
 * Update token if it changed in response
 */
function maybeRotateToken(req, res, r) {
  const newToken = r.headers?.['cart-token'];
  const currentToken = getTokenFromRequest(req);
  
  if (newToken && newToken !== currentToken) {
    console.log('[maybeRotateToken] Token rotated:', newToken);
    setTokenResponse(res, newToken);
  }
}

/**
 * Create headers for Store API request
 */
const tokenHeader = (token) => ({ 
  headers: { 
    'Cart-Token': token || '',
    'Content-Type': 'application/json',
  } 
});

// ---- REWARD UTILITY FUNCTIONS ----
function applyRewardToCart(cart, rewardData) {
  if (!cart || !cart.items || !rewardData) return cart;
  
  console.log('[applyRewardToCart] Applying reward:', rewardData.type, 'to', cart.items.length, 'items');
  
  const modifiedCart = JSON.parse(JSON.stringify(cart));
  
  switch (rewardData.type) {
    case 'free_item':
      modifiedCart.items = cart.items.map(item => {
        if ((item.id === rewardData.productId || item.product_id === rewardData.productId)) {
          console.log('[applyRewardToCart] Making item free:', item.name);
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
            },
            is_reward_item: true,
            reward_type: 'free_item'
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
          console.log('[applyRewardToCart] Discounting item:', item.name, 'from', originalPrice, 'to', discountedPrice);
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
            },
            is_reward_item: true,
            reward_type: 'product_discount',
            reward_discount_percentage: rewardData.discountPercentage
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
          },
          is_reward_item: true,
          reward_type: 'sitewide_discount',
          reward_discount_percentage: rewardData.discountPercentage
        };
      });
      break;
      
    case 'vendor_discount':
      modifiedCart.items = cart.items.map(item => {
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
            },
            is_reward_item: true,
            reward_type: 'vendor_discount',
            reward_discount_percentage: rewardData.discountPercentage
          };
        }
        return item;
      });
      break;
  }
  
  modifiedCart.totals = recalculateCartTotals(modifiedCart);
  
  console.log('[applyRewardToCart] Cart totals after reward:', modifiedCart.totals);
  return modifiedCart;
}

function recalculateCartTotals(cart) {
  const totals = { ...cart.totals };
  
  let newSubtotal = 0;
  cart.items.forEach(item => {
    const itemTotal = parseInt(item.totals?.line_total || '0');
    newSubtotal += itemTotal;
  });
  
  totals.total_items = newSubtotal.toString();
  
  const shipping = parseInt(totals.total_shipping || '0');
  const tax = parseInt(totals.total_tax || '0');
  
  totals.total_price = (newSubtotal + shipping + tax).toString();
  
  return totals;
}

// ---- REWARD MIDDLEWARE ----
router.get('/', async (req, res, next) => {
  if (
    req.method === 'GET' &&
    (
      req.path === '/' ||
      req.path.startsWith('/cart') ||
      req.path.startsWith('/checkout')
    )
  ) {
    try {
      console.log('[REWARD MIDDLEWARE] Triggered for path:', req.path);

      const token = getTokenFromRequest(req);
      if (!token) return next();
      
      const activeReward = getRewardByCartToken(token);
      if (!activeReward || activeReward.expiresAt < new Date()) {
        return next();
      }

      console.log('[REWARD MIDDLEWARE] Found active reward:', activeReward.rewardData.type);

      const originalJson = res.json;
      res.json = function(data) {
        if (data && typeof data === 'object' && Array.isArray(data.items)) {
          console.log('[REWARD MIDDLEWARE] Modifying cart response with reward data');
          
          const modifiedData = applyRewardToCart(data, activeReward.rewardData);
          
          modifiedData.active_reward = {
            type: activeReward.rewardData.type,
            expiresAt: activeReward.expiresAt,
            remainingSeconds: Math.max(0, Math.floor((activeReward.expiresAt - new Date()) / 1000)),
            sessionId: activeReward.sessionId,
            discountPercentage: activeReward.rewardData.discountPercentage || null,
            productId: activeReward.rewardData.productId || null
          };
          
          return originalJson.call(this, modifiedData);
        }
        return originalJson.call(this, data);
      };
      
    } catch (error) {
      console.error('[REWARD MIDDLEWARE] Error:', error);
    }
  }
  next();
});

// ---- CART ROUTES ----

// Get current cart
router.get('/', async (req, res) => {
  try {
    const token = await ensureCartToken(req, res);
    const r = await store.get('/cart', tokenHeader(token));
    maybeRotateToken(req, res, r);
    const rewardToken = req.headers['reward-token'];
    if (rewardToken) {
      const rewardData = verifyRewardToken(rewardToken);
      if (rewardData) {
        console.log('[JWT] Applying reward to cart from token:', rewardData);
        r.data = applyRewardToCart(r.data, rewardData);
      }
    }

    res.json(r.data);
  } catch (e) {
    console.error('[GET CART] Error:', e);
    res.status(e.response?.status || 500).json(e.response?.data || { message: e.message });
  }
});

// Apply reward to cart session
router.post('/apply-reward', async (req, res) => {
  try {
    const { sessionId } = req.body;
    if (!sessionId) {
      return res.status(400).json({ error: 'Session ID is required' });
    }

    const token = await ensureCartToken(req, res);
    
    const rewardSession = getRewardSession(sessionId);
    if (!rewardSession || rewardSession.expiresAt < new Date()) {
      return res.status(400).json({ error: 'Reward session expired or invalid' });
    }
    
    console.log('[APPLY REWARD] Applying reward session:', sessionId, 'type:', rewardSession.rewardData.type);
    
    rewardSession.cartToken = token;
    updateRewardSession(sessionId, rewardSession);
    
    const { rewardData } = rewardSession;
    
    if (rewardData.type === 'free_item' || rewardData.type === 'product_discount') {
      try {
        const cartRes = await store.get('/cart', tokenHeader(token));
        const existingItem = cartRes.data.items?.find(item => 
          item.id === rewardData.productId || item.product_id === rewardData.productId
        );
        
        if (!existingItem) {
          console.log('[APPLY REWARD] Adding reward product to cart:', rewardData.productId);
          await store.post('/cart/add-item', {
            id: rewardData.productId,
            quantity: 1,
          }, tokenHeader(token));
        } else {
          console.log('[APPLY REWARD] Product already in cart:', rewardData.productId);
        }
      } catch (error) {
        console.error('[APPLY REWARD] Error adding product to cart:', error);
      }
    }
    
    const cartRes = await store.get('/cart', tokenHeader(token));
    maybeRotateToken(req, res, cartRes);
    
    res.json({ 
      success: true,
      rewardApplied: true,
      rewardType: rewardData.type,
      productAdded: ['free_item', 'product_discount'].includes(rewardData.type),
      message: 'Reward successfully applied to cart'
    });
    
  } catch (error) {
    console.error('[APPLY REWARD] Error:', error);
    res.status(500).json({ error: 'Failed to apply reward' });
  }
});

// Check active reward for current cart
router.get('/active-reward', async (req, res) => {
  try {
    const token = getTokenFromRequest(req);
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
      remainingSeconds: Math.max(0, Math.floor((activeReward.expiresAt - new Date()) / 1000)),
      sessionId: activeReward.sessionId,
      discountPercentage: activeReward.rewardData.discountPercentage || null,
      productId: activeReward.rewardData.productId || null
    });
  } catch (error) {
    console.error('[ACTIVE REWARD] Error:', error);
    res.status(500).json({ error: 'Failed to check active reward' });
  }
});

// Add item to cart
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

// Update customer
router.post('/customer', async (req, res) => {
  try {
    const customerData = req.body;
    const token = await ensureCartToken(req, res);
    const r = await store.post('/cart/update-customer', customerData, tokenHeader(token));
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

// Clear cart
router.delete('/clear', async (req, res) => {
  try {
    const token = await ensureCartToken(req, res);
    const { resetToken = false } = req.body || {};

    await emptyStoreCart(token);

    if (resetToken) {
      clearTokenResponse(res);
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

// Get checkout
router.get('/checkout', async (req, res) => {
  try {
    const token = await ensureCartToken(req, res);
    const r = await store.get('/checkout', tokenHeader(token));
    maybeRotateToken(req, res, r);
    const rewardToken = req.headers['reward-token'];
    if (rewardToken) {
      const rewardData = verifyRewardToken(rewardToken);
      if (rewardData) {
        console.log('[JWT] Applying reward during checkout:', rewardData.type);
        r.data = applyRewardToCart(r.data, rewardData);
      }
    }

    res.json(r.data);
  } catch (e) {
    res.status(e.response?.status || 500).json(e.response?.data || { message: e.message });
  }
});

// Update checkout
router.put('/checkout', async (req, res) => {
  try {
    const token = await ensureCartToken(req, res);
    const r = await store.put(
      '/checkout',
      req.body,
      { ...tokenHeader(token), params: { __experimental_calc_totals: true } }
    );
    maybeRotateToken(req, res, r);
    const rewardToken = req.headers['reward-token'];
    if (rewardToken) {
      const rewardData = verifyRewardToken(rewardToken);
      if (rewardData) {
        console.log('[JWT] Applying reward during checkout:', rewardData.type);
        r.data = applyRewardToCart(r.data, rewardData);
      }
    }

    res.json(r.data);
  } catch (e) {
    res.status(e.response?.status || 500).json(e.response?.data || { message: e.message });
  }
});

// Place order
router.post('/checkout', async (req, res) => {
  try {
    const token = await ensureCartToken(req, res);
    const { wooCustomerId, ...checkoutBody } = req.body || {};

    const r = await store.post('/checkout', checkoutBody, tokenHeader(token));
    maybeRotateToken(req, res, r);

    const data = r.data;                 
    const orderId = data?.order_id || data?.id;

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

// Create payment intent
router.post('/checkout/intent', async (req, res) => {
  try {
    const token = await ensureCartToken(req, res);
    const cartRes = await store.get('/cart', tokenHeader(token));
    const rewardToken = req.headers['reward-token'];
    if (rewardToken) {
      const rewardData = verifyRewardToken(rewardToken);
      if (rewardData) {
        console.log('[JWT] Applying reward before PaymentIntent:', rewardData.type);
        cartRes.data = applyRewardToCart(cartRes.data, rewardData);
      }
    }
    maybeRotateToken(req, res, cartRes);

    const cart = cartRes.data;
    const amount = Number(cart?.totals?.total_price || 0);
    if (!Number.isFinite(amount) || amount <= 0) {
      return res.status(400).json({ error: 'Cart has no payable total' });
    }

    const { uid, wooCustomerId } = req.body;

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

// Complete checkout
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

    const line_items = (cart?.items || []).map(it => {
      const baseItem = {
        product_id: Number(it?.id),
        quantity: Number(it?.quantity || 1),
      };

      if (it.is_reward_item) {
        if (it.reward_type === 'free_item') {
          baseItem.subtotal = '0';
          baseItem.total = '0';
        } else if (it.prices?.price) {
          const discountedTotal = (parseInt(it.prices.price) * it.quantity).toString();
          baseItem.subtotal = discountedTotal;
          baseItem.total = discountedTotal;
        }
      }

      return baseItem;
    });

    if (!line_items.length) {
      return res.status(400).json({ error: 'Cart is empty.' });
    }

    const orderPayload = pruneEmpty({
      customer_id: wooCustomerId ? Number(wooCustomerId) : undefined,
      payment_method: 'stripe_manual',
      payment_method_title: 'Stripe',
      set_paid: true,
      transaction_id: pi.id,
      currency: cart?.totals?.currency_code || 'USD',
      billing,
      shipping,
      line_items,
      meta_data: [
        { key: 'cart_token', value: token },
        { key: 'stripe_pi', value: pi.id },
        ...(cart.active_reward ? [{ key: 'reward_applied', value: JSON.stringify(cart.active_reward) }] : [])
      ],
    });

    const orderRes = await wc.post('/orders', orderPayload);

    try {
      await emptyStoreCart(token);
    } catch (err) {
      console.warn('emptyStoreCart failed:', err?.response?.data || err?.message || err);
    }
    clearTokenResponse(res);

    return res.json({ order: orderRes.data, cartCleared: true });
  } catch (err) {
    console.error('Woo order creation error:', err?.response?.data || err);
    res.status(500).json({ error: 'Failed to complete checkout' });
  }
});

// Get orders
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

// Get order by ID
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