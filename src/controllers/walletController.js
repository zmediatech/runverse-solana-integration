// import admin from '../config/firebase.js';

// // Create wallet for a user
// export const createWallet = async (uid) => {
//   const db = admin.firestore();
//   if (!uid) throw new Error('User ID is required');

//   const walletRef = db.collection('wallets').doc(uid);
//   const doc = await walletRef.get();

//   if (doc.exists) {
//     throw new Error('Wallet already exists');
//   }

//   await walletRef.set({
//     balance: 0,
//     createdAt: admin.firestore.FieldValue.serverTimestamp(),
//     updatedAt: admin.firestore.FieldValue.serverTimestamp(),
//     transactions: [],
//   });

//   return { message: 'Wallet created successfully' };
// };

// // Get wallet by user ID
// export const getWallet = async (req, res) => {
//   const db = admin.firestore();
//   const { uid } = req.params;

//   try {
//     const walletRef = db.collection('wallets').doc(uid);
//     const doc = await walletRef.get();

//     if (!doc.exists) {
//       return res.status(404).json({ error: 'Wallet not found' });
//     }

//     const walletData = doc.data();
//     // Reverse the transactions array if it exists
//     if (walletData.transactions && Array.isArray(walletData.transactions)) {
//       walletData.transactions = walletData.transactions.slice().reverse();
//     }

//     res.json(walletData);
//   } catch (error) {
//     console.error('Get wallet error:', error);
//     res.status(500).json({ error: 'Internal Server Error' });
//   }
// };

// // Add tokens to wallet
// export const addTokens = async (uid, amount, description) => {
//   const db = admin.firestore();
//   if (!uid || !amount) {
//     console.log('addTokens error: User ID and amount are required');
//     throw new Error('User ID and amount are required');
//   }

//   const walletRef = db.collection('wallets').doc(uid);

//   await db.runTransaction(async (transaction) => {
//     const walletDoc = await transaction.get(walletRef);
//     if (!walletDoc.exists) {
//       console.log(`addTokens error: Wallet not found for uid ${uid}`);
//       throw new Error('Wallet not found');
//     }

//     const currentBalance = walletDoc.data().balance || 0;
//     const newBalance = currentBalance + amount;

//     console.log(`addTokens: Adding ${amount} tokens to uid ${uid}. Old balance: ${currentBalance}, New balance: ${newBalance}`);

//     transaction.update(walletRef, {
//       balance: newBalance,
//       updatedAt: admin.firestore.FieldValue.serverTimestamp(),
//       transactions: admin.firestore.FieldValue.arrayUnion({
//         type: 'credit',
//         amount,
//         description: description || 'Tokens added',
//         timestamp: new Date()
//       }),
//     });
//   });

//   console.log(`addTokens: Tokens added successfully for uid ${uid}`);
//   return { success: true, message: 'Tokens added successfully' };
// };

// export const withdrawTokens = async (req, res) => {
//   const db = admin.firestore();
//   const { uid, amount, description } = req.body;
//   if (!uid || !amount) return res.status(400).json({ error: 'User ID and amount are required' });

//   try {
//     const walletRef = db.collection('wallets').doc(uid);

//     await db.runTransaction(async (transaction) => {
//       const walletDoc = await transaction.get(walletRef);
//       if (!walletDoc.exists) throw new Error('Wallet not found');

//       const currentBalance = walletDoc.data().balance || 0;
//       if (currentBalance < amount) throw new Error('Insufficient balance');

//       // const newBalance = currentBalance - amount;

//       transaction.update(walletRef, {
//         // balance: newBalance, // Commented out: do not deduct balance yet
//         updatedAt: admin.firestore.FieldValue.serverTimestamp(),
//         transactions: admin.firestore.FieldValue.arrayUnion({
//           type: 'debit',
//           amount,
//           description: (description ? description + ' - ' : '') + 'Pending for approval',
//           timestamp: new Date(),
//         }),
//       });
//     });

//     res.json({ message: 'Withdrawal request submitted and pending approval' });
//   } catch (error) {
//     console.error('Withdraw tokens error:', error);
//     res.status(500).json({ error: error.message || 'Internal Server Error' });
//   }
// };

// // Spend tokens from wallet
// // export const spendTokens = async (req, res) => {
// //   const db = admin.firestore();
// //   const { uid, amount, description } = req.body;
// //   if (!uid || !amount) return res.status(400).json({ error: 'User ID and amount are required' });

// //   try {
// //     const walletRef = db.collection('wallets').doc(uid);

// //     await db.runTransaction(async (transaction) => {
// //       const walletDoc = await transaction.get(walletRef);
// //       if (!walletDoc.exists) throw new Error('Wallet not found');

// //       const currentBalance = walletDoc.data().balance || 0;
// //       if (currentBalance < amount) throw new Error('Insufficient balance');

// //       const newBalance = currentBalance - amount;

// //       transaction.update(walletRef, {
// //         balance: newBalance,
// //         updatedAt: admin.firestore.FieldValue.serverTimestamp(),
// //         transactions: admin.firestore.FieldValue.arrayUnion({
// //           type: 'debit',
// //           amount,
// //           description: description || 'Tokens spent',
// //           timestamp: admin.firestore.FieldValue.serverTimestamp(),
// //         }),
// //       });
// //     });

// //     res.json({ message: 'Tokens spent successfully' });
// //   } catch (error) {
// //     console.error('Spend tokens error:', error);
// //     res.status(500).json({ error: error.message || 'Internal Server Error' });
// //   }
// // };

import Wallet from '../models/Wallet.js';
import * as web3 from '@solana/web3.js';
// Load main wallet keypair from env (base58 private key)
const mainSecret = JSON.parse(process.env.MAIN_WALLET_SECRET);
const mainKeypair = web3.Keypair.fromSecretKey(new Uint8Array(mainSecret));
const connection = new web3.Connection(process.env.SOLANA_RPC_URL, 'confirmed');

// ✅ Create wallet for a user
export const createWallet = async (uid) => {
  if (!uid) throw new Error('User ID is required');

  const existing = await Wallet.findOne({ uid });
  if (existing) throw new Error('Wallet already exists');

  const wallet = new Wallet({
    uid,
    balance: 0,
    transactions: [],
  });

  await wallet.save();
  return { message: 'Wallet created successfully' };
};

// ✅ Get wallet by user ID
export const getWallet = async (req, res) => {
  const { uid } = req.params;

  try {
    const wallet = await Wallet.findOne({ uid }).lean();
    if (!wallet) return res.status(404).json({ error: 'Wallet not found' });

    if (wallet.transactions && Array.isArray(wallet.transactions)) {
      wallet.transactions = wallet.transactions.slice().reverse(); // reverse like Firestore
    }

    res.json(wallet);
  } catch (error) {
    console.error('Get wallet error:', error);
    res.status(500).json({ error: 'Internal Server Error' });
  }
};

// ✅ Add tokens to wallet
export const addTokens = async (uid, amount, description) => {
  if (!uid || !amount) {
    console.log('addTokens error: User ID and amount are required');
    throw new Error('User ID and amount are required');
  }

  const wallet = await Wallet.findOne({ uid });
  if (!wallet) {
    console.log(`addTokens error: Wallet not found for uid ${uid}`);
    throw new Error('Wallet not found');
  }

  const currentBalance = wallet.balance;
  const newBalance = currentBalance + amount;

  console.log(`addTokens: Adding ${amount} tokens to uid ${uid}. Old balance: ${currentBalance}, New balance: ${newBalance}`);

  wallet.balance = newBalance;
  wallet.updatedAt = new Date();
  wallet.transactions.push({
    type: 'credit',
    amount,
    description: description || 'Tokens added',
    timestamp: new Date(),
  });

  await wallet.save();

  console.log(`addTokens: Tokens added successfully for uid ${uid}`);
  return { success: true, message: 'Tokens added successfully' };
};

// ✅ Submit withdrawal request (does NOT deduct balance yet)
// export const withdrawTokens = async (req, res) => {
//   const { uid, amount, description } = req.body;

//   if (!uid || !amount) {
//     return res.status(400).json({ error: 'User ID and amount are required' });
//   }

//   try {
//     const wallet = await Wallet.findOne({ uid });
//     if (!wallet) return res.status(404).json({ error: 'Wallet not found' });

//     const currentBalance = wallet.balance;
//     if (currentBalance < amount) {
//       return res.status(400).json({ error: 'Insufficient balance' });
//     }

//     wallet.transactions.push({
//       type: 'debit',
//       amount,
//       description: (description ? description + ' - ' : '') + 'Pending for approval',
//       timestamp: new Date(),
//     });

//     wallet.updatedAt = new Date();
//     await wallet.save();

//     res.json({ message: 'Withdrawal request submitted and pending approval' });
//   } catch (error) {
//     console.error('Withdraw tokens error:', error);
//     res.status(500).json({ error: error.message || 'Internal Server Error' });
//   }
// };
// ✅ Withdraw tokens (deducts balance, transfers SOL on devnet, records tx)
export const withdrawTokens = async (req, res) => {
  const { uid, amount, description, walletAddress } = req.body;

  if (!uid || !amount || !walletAddress) {
    return res.status(400).json({ error: 'User ID, amount, and wallet address are required' });
  }

  try {
    const wallet = await Wallet.findOne({ uid });
    if (!wallet) return res.status(404).json({ error: 'Wallet not found' });

    const currentBalance = wallet.balance;
    
    if (currentBalance < amount) {
      return res.status(400).json({ error: 'Insufficient balance' });
    }

    // Validate user's Solana address
    let toPubkey;
    try {
      toPubkey = new web3.PublicKey(walletAddress);
    } catch (error) {
      return res.status(400).json({ error: 'Invalid Solana wallet address' });
    }

    // Calculate SOL amount (amount / 1000) in lamports (1 SOL = 1e9 lamports)
    const solAmount = amount / 1000;
    const lamports = Math.floor(solAmount * web3.LAMPORTS_PER_SOL);  // Use floor to avoid fractional lamports

    if (lamports <= 0) {
      return res.status(400).json({ error: 'Amount too small to transfer' });
    }

    // Create transfer transaction
    const transaction = new web3.Transaction().add(
      web3.SystemProgram.transfer({
        fromPubkey: mainKeypair.publicKey,
        toPubkey,
        lamports,
      })
    );

    // Sign and send
    const signature = await web3.sendAndConfirmTransaction(
      connection,
      transaction,
      [mainKeypair]
    );

    // If successful, deduct from app balance and record
    const newBalance = currentBalance - amount;
    wallet.balance = newBalance;
    wallet.updatedAt = new Date();
    wallet.transactions.push({
      type: 'debit',
      amount,
      description: (description ? description + ' - ' : '') + `Withdrawn to ${walletAddress} (SOL tx: ${signature})`,
      timestamp: new Date(),
      solTxSignature: signature,  // Optional: Store separately for easy querying
    });

    await wallet.save();

    res.json({ message: 'Withdrawal successful', txSignature: signature });
  } catch (error) {
    console.error('Withdraw tokens error:', error);
    res.status(500).json({ error: error.message || 'Internal Server Error' });
  }
};

// ✅ Spend tokens (finalized debit - optional feature)
export const spendTokens = async (req, res) => {
  const { uid, amount, description } = req.body;

  if (!uid || !amount) {
    return res.status(400).json({ error: 'User ID and amount are required' });
  }

  try {
    const wallet = await Wallet.findOne({ uid });
    if (!wallet) return res.status(404).json({ error: 'Wallet not found' });

    const currentBalance = wallet.balance;
    if (currentBalance < amount) {
      return res.status(400).json({ error: 'Insufficient balance' });
    }

    const newBalance = currentBalance - amount;

    wallet.balance = newBalance;
    wallet.updatedAt = new Date();
    wallet.transactions.push({
      type: 'debit',
      amount,
      description: description || 'Tokens spent',
      timestamp: new Date(),
    });

    await wallet.save();
    res.json({ message: 'Tokens spent successfully' });
  } catch (error) {
    console.error('Spend tokens error:', error);
    res.status(500).json({ error: error.message || 'Internal Server Error' });
  }
};
