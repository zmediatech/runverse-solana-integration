// import stripe from '../config/stripe.js';
// import admin from '../config/firebase.js';
// import { allocateTokensToUser } from './blockchainController.js'; // Import token allocation function

// export const createCheckoutSession = async (req, res) => {
//   const { uid, plan } = req.body;

//   if (!uid || !plan) {
//     return res.status(400).json({ error: 'UID and plan are required' });
//   }

//   try {
//     // Fetch user email from Firebase
//     const user = await admin.auth().getUser(uid);
//     const email = user.email;

//     // For demo: using real price IDs (lookup keys)
//     const priceMap = {
//       '5': 'price_1RLfpSFPqM9tTwLl1jQNi1gU',  
//       '10': 'price_1RLfpSFPqM9tTwLleZZsWcyE',
//       '30': 'price_1RLfpSFPqM9tTwLlWg28fu5C',
//     };

//     const session = await stripe.checkout.sessions.create({
//       mode: 'payment',
//       customer_email: email,
//       payment_method_types: ['card'],
//       line_items: [
//         {
//           price: priceMap[plan],
//           quantity: 1,
//         },
//       ],
//       metadata: {
//         firebaseUID: uid,
//         plan: plan,
//       },
//       success_url: 'https://your-app.com/success?session_id={CHECKOUT_SESSION_ID}',   // Replace with your success URL
//       cancel_url: 'https://your-app.com/cancel', // Replace with your cancel URL
//     });

//     res.json({ url: session.url });
//   } catch (error) {
//     console.error('Stripe checkout error:', error);
//     res.status(500).json({ error: 'Failed to create Checkout Session' });
//   }
// };

// export const createPaymentIntent = async (req, res) => {
//   const { uid, plan } = req.body;

//   if (!uid || !plan) {
//     return res.status(400).json({ error: 'UID and plan are required' });
//   }

//   try {
//     const user = await admin.auth().getUser(uid);
//     const email = user.email;

//     const amountMap = {
//       '5': 500,
//       '10': 1000,
//       '30': 3000,
//     };

//     const amount = amountMap[plan];

//     if (!amount) return res.status(400).json({ error: 'Invalid plan selected' });

//     const paymentIntent = await stripe.paymentIntents.create({
//       amount,
//       currency: 'usd',
//       metadata: {
//         firebaseUID: uid,
//         plan,
//         email,
//       },
//     });

//     res.status(200).json({ clientSecret: paymentIntent.client_secret });
//   } catch (err) {
//     console.error('Failed to create PaymentIntent', err);
//     res.status(500).json({ error: 'Internal Server Error' });
//   }
// };

// // export const createPaymentSheet = async (req, res) => {
// //   const { uid, plan } = req.body;

// //   if (!uid || !plan) {
// //     return res.status(400).json({ error: 'UID and plan are required' });
// //   }

// //   try {
// //     // Get email from Firebase
// //     const user = await admin.auth().getUser(uid);
// //     const email = user.email;

// //     // Price mapping
// //     const priceMap = {
// //       '5': 500,
// //       '10': 1000,
// //       '30': 3000,
// //     };

// //     const amount = priceMap[plan];
// //     if (!amount) {
// //       return res.status(400).json({ error: 'Invalid plan' });
// //     }

// //     // 🔹 Create or reuse Stripe Customer
// //     let customerId;

// //     // Check if Stripe Customer ID is already saved in Firestore
// //     const userDoc = await admin.firestore().collection('users').doc(uid).get();
// //     if (userDoc.exists && userDoc.data().stripeCustomerId) {
// //       customerId = userDoc.data().stripeCustomerId;
// //     } else {
// //       const customer = await stripe.customers.create({
// //         email,
// //         metadata: { firebaseUID: uid },
// //       });

// //       customerId = customer.id;

// //       await admin.firestore().collection('users').doc(uid).set(
// //         { stripeCustomerId: customerId },
// //         { merge: true }
// //       );
// //     }

// //     // 🔹 Create Ephemeral Key
// //     const ephemeralKey = await stripe.ephemeralKeys.create(
// //       { customer: customerId },
// //       { apiVersion: '2024-04-10' }
// //     );

// //     // 🔹 Create PaymentIntent
// //     const paymentIntent = await stripe.paymentIntents.create({
// //       amount,
// //       currency: 'usd',
// //       customer: customerId,
// //       metadata: {
// //         firebaseUID: uid,
// //         plan,
// //       },
// //     });

// //     res.status(200).json({
// //       paymentIntent: paymentIntent.client_secret,
// //       ephemeralKey: ephemeralKey.secret,
// //       customer: customerId,
// //       paymentIntentId: paymentIntent.id,
// //     });
// //   } catch (err) {
// //     console.error('Stripe PaymentSheet setup error:', err);
// //     res.status(500).json({ error: 'Payment sheet creation failed' });
// //   }
// // };

// export const createPaymentSheet = async (req, res) => {
//   const { uid, packageId } = req.body;

//   if (!uid || !packageId) {
//     return res.status(400).json({ error: 'UID and packageId are required' });
//   }

//   try {
//     // Fetch package details from Firestore
//     const pkgDoc = await admin.firestore().collection('packages').doc(packageId).get();
//     if (!pkgDoc.exists || pkgDoc.data().status !== 'active') {
//       return res.status(400).json({ error: 'Invalid or inactive package' });
//     }

//     const { name, distance, price, type } = pkgDoc.data();

//     // Create or reuse Stripe Customer
//     let customerId;
//     const userDoc = await admin.firestore().collection('users').doc(uid).get();
//     if (userDoc.exists && userDoc.data().stripeCustomerId) {
//       customerId = userDoc.data().stripeCustomerId;
//     } else {
//       const customer = await stripe.customers.create({
//         email: (await admin.auth().getUser(uid)).email,
//         metadata: { firebaseUID: uid },
//       });

//       customerId = customer.id;

//       await admin.firestore().collection('users').doc(uid).set(
//         { stripeCustomerId: customerId },
//         { merge: true }
//       );
//     }

//     // Create Ephemeral Key
//     const ephemeralKey = await stripe.ephemeralKeys.create(
//       { customer: customerId },
//       { apiVersion: '2024-04-10' }
//     );

//     // Create PaymentIntent with dynamic price and metadata
//     const paymentIntent = await stripe.paymentIntents.create({
//       amount: price,
//       currency: 'usd',
//       customer: customerId,
//       metadata: {
//         firebaseUID: uid,
//         packageId,
//         packageName: name,
//         type,
//       },
//     });

//     res.status(200).json({
//       paymentIntent: paymentIntent.client_secret,
//       ephemeralKey: ephemeralKey.secret,
//       customer: customerId,
//       paymentIntentId: paymentIntent.id,
//     });
//   } catch (err) {
//     console.error('Stripe PaymentSheet setup error:', err);
//     res.status(500).json({ error: 'Payment sheet creation failed' });
//   }
// };

// export const payWithWallet = async (req, res) => {
//   const { uid, packageId } = req.body;

//   if (!uid || !packageId) {
//     return res.status(400).json({ error: 'UID and packageId are required' });
//   }

//   const db = admin.firestore();
//   const userRef = db.collection('users').doc(uid);
//   const walletRef = db.collection('wallets').doc(uid);
//   const packageRef = db.collection('packages').doc(packageId);

//   try {
//     const [userSnap, walletSnap, pkgSnap] = await Promise.all([
//       userRef.get(),
//       walletRef.get(),
//       packageRef.get(),
//     ]);

//     if (!userSnap.exists) return res.status(404).json({ error: 'User not found' });
//     if (!walletSnap.exists) return res.status(404).json({ error: 'Wallet not found' });
//     if (!pkgSnap.exists || pkgSnap.data().status !== 'active') {
//       return res.status(400).json({ error: 'Invalid or inactive package' });
//     }

//     const wallet = walletSnap.data();
//     const pkg = pkgSnap.data();
//     const eventId = pkg.eventId; // Get eventId from the package

//     joinLuckyDraw(eventId, uid); // Call joinLuckyDraw function with eventId and uid

//     if (wallet.balance < pkg.mvtPrice) {
//       return res.status(400).json({ error: 'Insufficient wallet balance' });
//     }

//     const achievementQuery = await db
//       .collection('achievements')
//       .where('pkg_id', '==', packageId)
//       .limit(1)
//       .get();

//     let totalMilestones = 0;
//     if (!achievementQuery.empty) {
//       totalMilestones = achievementQuery.docs[0].data().milestone_count || 0;
//     }

//     // Generate the server timestamp outside of the transaction
//     const createdAt = admin.firestore.Timestamp.now();

//     // Prepare the new transaction object
//     const newTransaction = {
//       type: 'debit',
//       amount: pkg.mvtPrice,
//       description: `Package purchase: ${pkg.name}`,
//       packageId,
//       createdAt, // Use concrete timestamp
//     };

//     // Update wallet: deduct balance and push transaction
//     await walletRef.update({
//       balance: admin.firestore.FieldValue.increment(-pkg.mvtPrice),
//       updatedAt: admin.firestore.FieldValue.serverTimestamp(),
//       transactions: admin.firestore.FieldValue.arrayUnion(newTransaction),
//     });

//     // Update user document
//     await userRef.set(
//       {
//         packageId,
//         status: 'active',
//         paid: true,
//         type: 'premium',
//         goal: Number(pkg.distance),
//         totalMilestones,
//         completedMilestones: 0,
//         payment_data: {
//           method: 'wallet',
//           amount_total: pkg.mvtPrice,
//           currency: 'MVT',
//           payment_status: 'succeeded',
//           paid_at: admin.firestore.FieldValue.serverTimestamp(),
//         },
//       },
//       { merge: true }
//     );

//     // Allocate tokens
//     try {
//       const result = await allocateTokensToUser(uid, 'packages', 'Package reward', { pkgId: packageId });
      
//       // Ensure that result has a message or handle undefined result
//       if (result && result.message) {
//         console.log(result.message);
//       } else {
//         console.log('Token allocation was successful, but no message returned');
//       }
//     } catch (err) {
//       console.error('Token allocation failed:', err.message || err);
//     }

//     res.status(200).json({ message: 'Wallet payment successful and user updated' });
//   } catch (err) {
//     console.error('Wallet payment error:', err);
//     res.status(500).json({ error: 'Internal server error' });
//   }
// };

// MongoDB version of paymentController
import stripe from '../config/stripe.js';
import Package from '../models/Package.js';
import Wallet from '../models/Wallet.js';
import Achievement from '../models/Achievement.js';
import admin from '../config/firebase.js';
import { allocateTokensToUser } from './blockchainController.js';
import { joinLuckyDraw } from './luckyDrawController.js';

export const createPaymentIntent = async (req, res) => {
  const { uid, packageId } = req.body;

  if (!uid || !packageId) {
    return res.status(400).json({ error: 'UID and packageId are required' });
  }

  try {
    // Fetch package details
    const pkg = await Package.findById(packageId);
    if (!pkg || pkg.status !== 'active') {
      return res.status(400).json({ error: 'Invalid or inactive package' });
    }

    const { name, price, type } = pkg;
    console.log('Package Details:', { name, price, type });  // Log package details

    // Fetch or create Stripe customer
    let customerId;
    const userDoc = await admin.firestore().collection('users').doc(uid).get();
    if (userDoc.exists && userDoc.data().stripeCustomerId) {
      customerId = userDoc.data().stripeCustomerId;
    } else {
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

    console.log('Customer ID:', customerId);  // Log customer ID

    // Create Payment Intent
    const paymentIntent = await stripe.paymentIntents.create({
      amount: price, // Amount in cents
      currency: 'usd',
      customer: customerId,
      metadata: {
        firebaseUID: uid,
        packageId,
        packageName: name,
        type,
      },
    });

    console.log('Payment Intent created:', paymentIntent);  // Log payment intent details

    // Send the Payment Intent client secret back to the frontend
    res.status(200).json({
      clientSecret: paymentIntent.client_secret,
    });
  } catch (err) {
    console.error('Stripe Payment Intent creation error:', err);
    res.status(500).json({ error: 'Payment intent creation failed' });
  }
};

export const payWithWallet = async (req, res) => {
  const { uid, packageId } = req.body;
  
  // Input validation
  if (!uid || !packageId) {
    return res.status(400).json({ 
      success: false, 
      error: 'UID and packageId are required' 
    });
  }

  try {
    // Fetch required data
    const [wallet, pkg, achievement] = await Promise.all([
      Wallet.findOne({ uid }),
      Package.findById(packageId),
      Achievement.findOne({ pkg_id: packageId })
    ]);

    // Validation checks
    if (!wallet) {
      return res.status(404).json({ 
        success: false, 
        error: 'Wallet not found' 
      });
    }

    if (!pkg || pkg.status !== 'active') {
      return res.status(400).json({ 
        success: false, 
        error: 'Invalid or inactive package' 
      });
    }

    if (pkg.mvtPrice <= 0) {
      return res.status(400).json({ 
        success: false, 
        error: 'Invalid package price' 
      });
    }

    if (wallet.balance < pkg.mvtPrice) {
      return res.status(400).json({ 
        success: false, 
        error: 'Insufficient wallet balance',
        currentBalance: wallet.balance,
        requiredAmount: pkg.mvtPrice
      });
    }

    // Try to join lucky draw (non-blocking)
    try {
      if (pkg.eventId) {
        console.log(`Attempting to join lucky draw for event ID: ${pkg.eventId}`);
        const lres = await joinLuckyDraw(pkg.eventId, uid);
        console.log(lres.status, lres.message);
      }
    } catch (error) {
      console.log("Lucky draw cannot be joined:", error.message);
      // Continue with payment even if lucky draw fails
    }

    const totalMilestones = achievement?.milestone_count || 0;
    const createdAt = new Date();

    // Create transaction record
    const newTransaction = {
      type: 'debit',
      amount: pkg.mvtPrice,
      description: `Package purchase: ${pkg.name}`,
      timestamp: createdAt
    };

    // Update wallet
    wallet.balance -= pkg.mvtPrice;
    wallet.transactions.push(newTransaction);
    wallet.updatedAt = new Date();

    // Save wallet changes
    await wallet.save();

    // Update user in Firestore
    const userUpdateData = {
      packageId,
      status: 'active',
      paid: true,
      type: 'premium',
      goal: Number(pkg.distance),
      totalMilestones,
      completedMilestones: 0,
      payment_data: {
        method: 'wallet',
        amount_total: pkg.mvtPrice,
        currency: 'MVT',
        payment_status: 'succeeded',
        paid_at: admin.firestore.FieldValue.serverTimestamp(),
      },
    };

    await admin.firestore()
      .collection('users')
      .doc(uid)
      .set(userUpdateData, { merge: true });

    // Allocate tokens (non-blocking)
    try {
      const result = await allocateTokensToUser(uid, 'packages', 'Package reward', { pkgId: packageId });
      console.log('Token allocation:', result?.message || 'successful');
    } catch (err) {
      console.error('Token allocation failed:', err.message || err);
      // Don't fail the payment if token allocation fails
    }

    // Success response
    res.status(200).json({ 
      success: true,
      message: 'Wallet payment successful and user updated',
      data: {
        transactionId: newTransaction.timestamp,
        remainingBalance: wallet.balance,
        packageName: pkg.name
      }
    });

  } catch (err) {
    console.error('Wallet payment error:', err);
    res.status(500).json({ 
      success: false, 
      error: 'Internal server error',
      details: process.env.NODE_ENV === 'development' ? err.message : undefined
    });
  }
};

// export const createPaymentSheet = async (req, res) => {
//   const { uid, packageId } = req.body;
//   if (!uid || !packageId) return res.status(400).json({ error: 'UID and packageId are required' });

//   try {
//     const pkg = await Package.findById(packageId);
//     if (!pkg || pkg.status !== 'active') {
//       return res.status(400).json({ error: 'Invalid or inactive package' });
//     }

//     const { name, distance, price, type } = pkg;

//     let customerId;
//     const userDoc = await admin.firestore().collection('users').doc(uid).get();
//     if (userDoc.exists && userDoc.data().stripeCustomerId) {
//       customerId = userDoc.data().stripeCustomerId;
//     } else {
//       const customer = await stripe.customers.create({
//         email: (await admin.auth().getUser(uid)).email,
//         metadata: { firebaseUID: uid },
//       });
//       customerId = customer.id;
//       await admin.firestore().collection('users').doc(uid).set(
//         { stripeCustomerId: customerId },
//         { merge: true }
//       );
//     }

//     const ephemeralKey = await stripe.ephemeralKeys.create(
//       { customer: customerId },
//       { apiVersion: '2024-04-10' }
//     );

//     const paymentIntent = await stripe.paymentIntents.create({
//       amount: price,
//       currency: 'usd',
//       customer: customerId,
//       metadata: {
//         firebaseUID: uid,
//         packageId,
//         packageName: name,
//         type,
//       },
//     });

//     res.status(200).json({
//       paymentIntent: paymentIntent.client_secret,
//       ephemeralKey: ephemeralKey.secret,
//       customer: customerId,
//       paymentIntentId: paymentIntent.id,
//     });
//   } catch (err) {
//     console.error('Stripe PaymentSheet setup error:', err);
//     res.status(500).json({ error: 'Payment sheet creation failed' });
//   }
// };

// router.post('/createCheckoutSession', async (req, res) => {
//   const { uid, packageId } = req.body;
//   if (!uid || !packageId) {
//     return res.status(400).json({ error: 'UID and packageId are required' });
//   }

//   try {
//     // Fetch package details
//     const pkg = await Package.findById(packageId);
//     if (!pkg || pkg.status !== 'active') {
//       return res.status(400).json({ error: 'Invalid or inactive package' });
//     }

//     const { name, price, type } = pkg;

//     // Fetch or create Stripe customer
//     let customerId;
//     const userDoc = await admin.firestore().collection('users').doc(uid).get();
//     if (userDoc.exists && userDoc.data().stripeCustomerId) {
//       customerId = userDoc.data().stripeCustomerId;
//     } else {
//       const user = await admin.auth().getUser(uid);
//       const customer = await stripe.customers.create({
//         email: user.email,
//         metadata: { firebaseUID: uid },
//       });
//       customerId = customer.id;
//       await admin.firestore().collection('users').doc(uid).set(
//         { stripeCustomerId: customerId },
//         { merge: true }
//       );
//     }

//     // Create Checkout Session
//     const session = await stripe.checkout.sessions.create({
//       payment_method_types: ['card'],
//       line_items: [
//         {
//           price_data: {
//             currency: 'usd',
//             product_data: {
//               name: name,
//               metadata: { type: type, packageId: packageId },
//             },
//             unit_amount: price * 100, // Amount in cents
//           },
//           quantity: 1,
//         },
//       ],
//       customer: customerId,
//       mode: 'payment',
//       success_url: `https://your-website.com/success?session_id={CHECKOUT_SESSION_ID}`,
//       cancel_url: `https://your-website.com/cancel`,
//     });

//     // Send back the checkout session URL
//     res.status(200).json({ checkoutUrl: session.url });
//   } catch (err) {
//     console.error('Stripe Checkout Session creation error:', err);
//     res.status(500).json({ error: 'Checkout session creation failed' });
//   }
// });
export const createPaymentSheet = async (req, res) => {
  const { uid, packageId, premiumOnly } = req.body;
  
  // Validate input - either packageId or premiumOnly must be provided
  if (!uid || (!packageId && !premiumOnly)) {
    return res.status(400).json({ error: 'UID and either packageId or premiumOnly flag are required' });
  }

  try {
    let price, name, type, metadata;

    // Handle premium-only subscription (no package)
    if (premiumOnly) {
      // Set your premium subscription price here (in cents)
      price = 999; // Example: $9.99
      name = 'Premium Subscription';
      type = 'premium';
      metadata = {
        firebaseUID: uid,
        premiumOnly: 'true',
        type: 'premium',
      };
    } else {
      // Original package flow
      const pkg = await Package.findById(packageId);
      if (!pkg || pkg.status !== 'active') {
        return res.status(400).json({ error: 'Invalid or inactive package' });
      }

      price = pkg.price;
      name = pkg.name;
      type = pkg.type;
      metadata = {
        firebaseUID: uid,
        packageId,
        packageName: name,
        type,
      };
    }

    // Get or create Stripe customer
    let customerId;
    const userDoc = await admin.firestore().collection('users').doc(uid).get();
    if (userDoc.exists && userDoc.data().stripeCustomerId) {
      customerId = userDoc.data().stripeCustomerId;
    } else {
      const customer = await stripe.customers.create({
        email: (await admin.auth().getUser(uid)).email,
        metadata: { firebaseUID: uid },
      });
      customerId = customer.id;
      await admin.firestore().collection('users').doc(uid).set(
        { stripeCustomerId: customerId },
        { merge: true }
      );
    }

    const ephemeralKey = await stripe.ephemeralKeys.create(
      { customer: customerId },
      { apiVersion: '2024-04-10' }
    );

    const paymentIntent = await stripe.paymentIntents.create({
      amount: price,
      currency: 'usd',
      customer: customerId,
      metadata,
    });

    res.status(200).json({
      paymentIntent: paymentIntent.client_secret,
      ephemeralKey: ephemeralKey.secret,
      customer: customerId,
      paymentIntentId: paymentIntent.id,
    });
  } catch (err) {
    console.error('Stripe PaymentSheet setup error:', err);
    res.status(500).json({ error: 'Payment sheet creation failed' });
  }
};

export const createCheckoutSession = async (req, res) => {
  const { uid, packageId, successUrl, cancelUrl } = req.body;
  if (!uid || !packageId || !successUrl || !cancelUrl) {
    return res.status(400).json({ error: 'UID, packageId, successUrl, and cancelUrl are required' });
  }

  try {
    // Fetch package details
    const pkg = await Package.findById(packageId);
    if (!pkg || pkg.status !== 'active') {
      return res.status(400).json({ error: 'Invalid or inactive package' });
    }

    const { name, price, type } = pkg;

    // Fetch or create Stripe customer
    let customerId;
    const userDoc = await admin.firestore().collection('users').doc(uid).get();
    if (userDoc.exists && userDoc.data().stripeCustomerId) {
      customerId = userDoc.data().stripeCustomerId;
    } else {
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

    // Create Checkout Session with dynamic URLs passed from the frontend
    const session = await stripe.checkout.sessions.create({
      payment_method_types: ['card'],
      line_items: [
        {
          price_data: {
            currency: 'usd',
            product_data: {
              name: name,
              metadata: { type: type, packageId: packageId },
            },
            unit_amount: price, // Amount in cents
          },
          quantity: 1,
        },
      ],
      customer: customerId,
      mode: 'payment',
      success_url: successUrl,  // Passed from frontend
      cancel_url: cancelUrl,    // Passed from frontend
    });

    // Send back the checkout session URL
    res.status(200).json({ checkoutUrl: session.url });
  } catch (err) {
    console.error('Stripe Checkout Session creation error:', err);
    res.status(500).json({ error: 'Checkout session creation failed' });
  }
};

// export const payWithWallet = async (req, res) => {
//   const { uid, packageId } = req.body;
//   if (!uid || !packageId) return res.status(400).json({ error: 'UID and packageId are required' });

//   try {
//     const [wallet, pkg, achievement] = await Promise.all([
//       Wallet.findOne({ uid }),
//       Package.findById(packageId),
//       Achievement.findOne({ pkg_id: packageId })
//     ]);

//     if (!wallet) return res.status(404).json({ error: 'Wallet not found' });
//     if (!pkg || pkg.status !== 'active') return res.status(400).json({ error: 'Invalid or inactive package' });

//     try {
//       const eventId = pkg.eventId;
//       joinLuckyDraw(eventId, uid);
//     }catch(error){
//       console.log("Lucky draw cannot be joined!!")
//     }

//     if (wallet.balance < pkg.price) {
//       return res.status(400).json({ error: 'Insufficient wallet balance' });
//     }

//     const totalMilestones = achievement?.milestone_count || 0;
//     const createdAt = new Date();

//     const newTransaction = {
//       type: 'debit',
//       amount: pkg.price,
//       description: `Package purchase: ${pkg.name}`,
//       timestamp: createdAt
//     };

//     wallet.balance -= pkg.price;
//     wallet.transactions.push(newTransaction);
//     wallet.updatedAt = new Date();
//     await wallet.save();

//     await admin.firestore().collection('users').doc(uid).set(
//       {
//         packageId,
//         status: 'active',
//         paid: true,
//         type: 'premium',
//         goal: Number(pkg.distance),
//         totalMilestones,
//         completedMilestones: 0,
//         payment_data: {
//           method: 'wallet',
//           amount_total: pkg.price,
//           currency: 'MVT',
//           payment_status: 'succeeded',
//           paid_at: admin.firestore.FieldValue.serverTimestamp(),
//         },
//       },
//       { merge: true }
//     );

//     try {
//       const result = await allocateTokensToUser(uid, 'packages', 'Package reward', { pkgId: packageId });
//       console.log(result?.message || 'Token allocation successful');
//     } catch (err) {
//       console.error('Token allocation failed:', err.message || err);
//     }

//     res.status(200).json({ message: 'Wallet payment successful and user updated' });
//   } catch (err) {
//     console.error('Wallet payment error:', err);
//     res.status(500).json({ error: 'Internal server error' });
//   }
// };

