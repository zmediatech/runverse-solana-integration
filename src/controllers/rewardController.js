// rewardController.js - Updated with session management
import admin from '../config/firebase.js';
import Reward from '../models/Reward.js';
import jwt from 'jsonwebtoken';
import dotenv from 'dotenv';
import { 
  generateSessionId, 
  storeRewardSession, 
  getRewardSession,
  clearRewardSession,
  createRewardToken
} from '../utils/rewardSession.js';

dotenv.config();

// NEW: Activate reward for in-app use (replaces the redirect URL approach)
export const activateReward = async (req, res) => {
  const { uid, rewardId } = req.body;

  console.log(`[activateReward] Request received: uid=${uid}, rewardId=${rewardId}`);

  if (!uid || !rewardId) {
    console.warn('[activateReward] Missing UID or reward ID');
    return res.status(400).json({ error: 'UID and reward ID are required' });
  }

  try {
    // Fetch user from Firebase
    const db = admin.firestore();
    const userRef = db.collection('users').doc(uid);
    const userDoc = await userRef.get();

    if (!userDoc.exists) {
      console.warn(`[activateReward] User not found: uid=${uid}`);
      return res.status(404).json({ error: 'User not found' });
    }

    const userData = userDoc.data();

    if (!userData.wooCustomerId) {
      console.warn(`[activateReward] WooCommerce customer ID not linked for uid=${uid}`);
      return res.status(400).json({ error: 'WooCommerce customer ID not linked' });
    }

    if (!userData.rewards || !userData.rewards.includes(rewardId)) {
      console.warn(`[activateReward] Reward not found in user rewards: rewardId=${rewardId}`);
      return res.status(400).json({ error: 'Reward not found in user rewards' });
    }

    // Fetch reward from MongoDB
    const rewardData = await Reward.findById(rewardId).lean();
    if (!rewardData) {
      console.warn(`[activateReward] Reward not found in DB: rewardId=${rewardId}`);
      return res.status(404).json({ error: 'Reward not found' });
    }
    if (rewardData.type === 'free_item') {
      rewardData.discountPercentage = 100;
      console.log(`[activateReward] Reward fetched: ${rewardData}`);
    }
    console.log(`[activateReward] Reward fetched: ${rewardData}`);

    // Create reward session (15 minutes)
    const sessionId = generateSessionId();
    const rewardSession = {
      uid,
      wooCustomerId: userData.wooCustomerId,
      rewardData,
      expiresAt: new Date(Date.now() + 15 * 60 * 1000), // 15 minutes
      cartToken: null // Will be set when cart operations begin
    };

    storeRewardSession(sessionId, rewardSession);
    console.log(`[activateReward] Reward session stored: sessionId=${sessionId}`);

    // Update user reward state in Firebase (move to redeemed)
    const newRewards = userData.rewards.filter(r => r !== rewardId);
    const redeemedRewards = userData.redeemedRewards || [];
    redeemedRewards.push(rewardId);

    await userRef.update({
      rewards: newRewards,
      redeemedRewards,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    console.log(`[activateReward] User rewards updated for uid=${uid}`);
    const rewardToken = createRewardToken(rewardData);

    // Return session info to client
    res.json({
      success: true,
      sessionId,
      rewardData,
      rewardToken,
      expiresAt: rewardSession.expiresAt,
      redirectTo: getRedirectDestination(rewardData.type)
    });
    console.log(`[activateReward] Response sent for sessionId=${sessionId}`);
  } catch (error) {
    console.error('Error activating reward:', error);
    res.status(500).json({ error: 'Failed to activate reward' });
  }
};

function getRedirectDestination(rewardType) {
  switch (rewardType) {
    case 'free_item':
    case 'product_discount':
      return 'cart'; // Add product to cart first, then show cart
    case 'sitewide_discount':
      return 'shop'; // Go to shop with sitewide discount
    case 'vendor_discount':
      return 'shop'; // Go to shop, vendor products will have discount
    default:
      return 'shop';
  }
}

// Check if reward session is still active
export const checkRewardStatus = async (req, res) => {
  const { sessionId } = req.params;
  
  try {
    const rewardSession = getRewardSession(sessionId);
    
    if (!rewardSession) {
      return res.status(404).json({ error: 'Reward session not found or expired' });
    }
    
    const remainingTime = rewardSession.expiresAt - new Date();
    
    res.json({
      active: true,
      rewardData: rewardSession.rewardData,
      expiresAt: rewardSession.expiresAt,
      remainingSeconds: Math.max(0, Math.floor(remainingTime / 1000))
    });
  } catch (error) {
    console.error('Error checking reward status:', error);
    res.status(500).json({ error: 'Failed to check reward status' });
  }
};

// Clear/cancel reward session
export const cancelReward = async (req, res) => {
  const { sessionId } = req.body;
  
  try {
    const cleared = clearRewardSession(sessionId);
    
    if (!cleared) {
      return res.status(404).json({ error: 'Reward session not found' });
    }
    
    res.json({ message: 'Reward session cleared successfully' });
  } catch (error) {
    console.error('Error clearing reward session:', error);
    res.status(500).json({ error: 'Failed to clear reward session' });
  }
};

// Keep existing functions (redeemReward is for old URL-based flow)
export const redeemReward = async (req, res) => {
  const { uid, rewardId } = req.body;

  if (!uid || !rewardId) {
    return res.status(400).json({ error: 'UID and reward ID are required' });
  }

  try {
    // Fetch user from Firebase (still Firebase for users)
    const db = admin.firestore();
    const userRef = db.collection('users').doc(uid);
    const userDoc = await userRef.get();

    if (!userDoc.exists) {
      return res.status(404).json({ error: 'User not found' });
    }

    const userData = userDoc.data();

    if (!userData.wooCustomerId) {
      return res.status(400).json({ error: 'WooCommerce customer ID not linked' });
    }

    if (!userData.rewards || !userData.rewards.includes(rewardId)) {
      return res.status(400).json({ error: 'Reward not found in user rewards' });
    }

    // Fetch reward from MongoDB
    const rewardData = await Reward.findById(rewardId).lean();
    if (!rewardData) {
      return res.status(404).json({ error: 'Reward not found' });
    }

    // Update user reward state in Firebase
    const newRewards = userData.rewards.filter(r => r !== rewardId);
    const redeemedRewards = userData.redeemedRewards || [];
    redeemedRewards.push(rewardId);

    await userRef.update({
      rewards: newRewards,
      redeemedRewards,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    // Generate JWT token
    const token = jwt.sign(
      { uid, wooCustomerId: userData.wooCustomerId },
      process.env.JWT_SECRET,
      { expiresIn: '15m' }
    );

    const encodedReward = encodeURIComponent(JSON.stringify(rewardData));
    const rewardLoginUrl = `https://multivendor.zmedia.com.pk/rewardlogin?token=${token}&reward=${encodedReward}`;

    res.json({ rewardLoginUrl });
  } catch (error) {
    console.error('Error redeeming reward:', error);
    res.status(500).json({ error: 'Failed to redeem reward' });
  }
};

export const createReward = async (req, res) => {
  try {
    const {
      name,
      desc,
      type,
      productId,
      vendorId,
      discountPercentage,
      productPicture,
      status = 'active',
    } = req.body;

    if (!name || !desc || !type) {
      return res.status(400).json({ error: 'Name, description, and type are required' });
    }

    // Type-specific validations
    if (type === 'free_item' && !productId) {
      return res.status(400).json({ error: 'productId is required for free_item type' });
    }
    if (type === 'product_discount') {
      if (!productId || typeof discountPercentage !== 'number') {
        return res.status(400).json({ error: 'productId and discountPercentage required for product_discount' });
      }
    }
    if (type === 'vendor_discount') {
      if (!vendorId || typeof discountPercentage !== 'number') {
        return res.status(400).json({ error: 'vendorId and discountPercentage required for vendor_discount' });
      }
    }
    if (type === 'sitewide_discount' && typeof discountPercentage !== 'number') {
      return res.status(400).json({ error: 'discountPercentage required for sitewide_discount' });
    }

    const reward = new Reward({
      name,
      desc,
      type,
      status,
      productPicture:
        type === 'sitewide_discount' || type === 'vendor_discount'
          ? 'https://cdn-icons-png.flaticon.com/512/3593/3593464.png'
          : productPicture || '',
      productId: type === 'free_item' || type === 'product_discount' ? productId : undefined,
      vendorId: type === 'vendor_discount' ? vendorId : undefined,
      discountPercentage:
        type === 'product_discount' || type === 'vendor_discount' || type === 'sitewide_discount'
          ? discountPercentage
          : undefined,
    });

    const saved = await reward.save();
    res.status(201).json(saved);
  } catch (error) {
    console.error('Error creating reward:', error);
    res.status(500).json({ error: 'Failed to create reward' });
  }
};

export const getRewards = async (req, res) => {
  try {
    const { status } = req.query;
    const filter = status ? { status } : {};
    const rewards = await Reward.find(filter).lean();
    res.status(200).json(rewards);
  } catch (error) {
    console.error('Error fetching rewards:', error);
    res.status(500).json({ error: 'Failed to fetch rewards' });
  }
};

export const getRewardById = async (req, res) => {
  try {
    const { id } = req.params;
    const reward = await Reward.findById(id).lean();
    if (!reward) {
      return res.status(404).json({ error: 'Reward not found' });
    }
    res.status(200).json(reward);
  } catch (error) {
    console.error('Error fetching reward:', error);
    res.status(500).json({ error: 'Failed to fetch reward' });
  }
};

export const updateReward = async (req, res) => {
  try {
    const { id } = req.params;
    const updates = { ...req.body };

    if (typeof updates.tokens === 'string' && !isNaN(updates.tokens)) {
      updates.tokens = Number(updates.tokens);
    }

    const existing = await Reward.findById(id);
    if (!existing) {
      return res.status(404).json({ error: 'Reward not found' });
    }

    if (existing.type === 'sitewide_discount' || existing.type === 'vendor_discount') {
      updates.productPicture = 'https://cdn-icons-png.flaticon.com/512/3593/3593464.png';
    }

    const updated = await Reward.findByIdAndUpdate(id, updates, { new: true });
    res.status(200).json(updated);
  } catch (error) {
    console.error('Error updating reward:', error);
    res.status(500).json({ error: 'Failed to update reward' });
  }
};

export const deleteReward = async (req, res) => {
  try {
    const { id } = req.params;
    const reward = await Reward.findById(id);
    if (!reward) {
      return res.status(404).json({ error: 'Reward not found' });
    }

    await Reward.findByIdAndDelete(id);
    res.status(200).json({ message: 'Reward deleted successfully' });
  } catch (error) {
    console.error('Error deleting reward:', error);
    res.status(500).json({ error: 'Failed to delete reward' });
  }
};