
// Fixed rewardSession.js - Session management utility
import crypto from 'crypto';
import jwt from 'jsonwebtoken';

const REWARD_SECRET = process.env.REWARD_SECRET

// In-memory store for active reward sessions (use Redis in production)
const activeRewardSessions = new Map();

export function generateSessionId() {
  return crypto.randomBytes(16).toString('hex');
}

export function storeRewardSession(sessionId, rewardSession) {
  console.log('Storing reward session:', sessionId, rewardSession.rewardData.type);
  activeRewardSessions.set(sessionId, rewardSession);
  
  // Auto-cleanup after 15 minutes
  setTimeout(() => {
    console.log('Auto-cleaning expired session:', sessionId);
    activeRewardSessions.delete(sessionId);
  }, 15 * 60 * 1000);
  
  return sessionId;
}

export function getRewardSession(sessionId) {
  const session = activeRewardSessions.get(sessionId);
  if (!session) {
    console.log('Session not found:', sessionId);
    return null;
  }
  
  // Check if expired
  if (session.expiresAt < new Date()) {
    console.log('Session expired:', sessionId);
    activeRewardSessions.delete(sessionId);
    return null;
  }
  
  return session;
}

export function updateRewardSession(sessionId, updatedSession) {
  if (activeRewardSessions.has(sessionId)) {
    console.log('Updating reward session:', sessionId);
    activeRewardSessions.set(sessionId, updatedSession);
    return true;
  }
  console.log('Session not found for update:', sessionId);
  return false;
}

export function getRewardByCartToken(cartToken) {
  console.log('Looking for reward by cart token:', cartToken);
  
  for (const [sessionId, session] of activeRewardSessions.entries()) {
    if (session.cartToken === cartToken) {
      // Check if expired
      if (session.expiresAt < new Date()) {
        console.log('Found expired session for cart token:', sessionId);
        activeRewardSessions.delete(sessionId);
        return null;
      }
      console.log('Found active reward for cart token:', sessionId, session.rewardData.type);
      return { ...session, sessionId };
    }
  }
  console.log('No active reward found for cart token');
  return null;
}

export function clearRewardSession(sessionId) {
  console.log('Clearing reward session:', sessionId);
  return activeRewardSessions.delete(sessionId);
}

export function getAllActiveSessions() {
  const now = new Date();
  const activeSessions = [];
  
  for (const [sessionId, session] of activeRewardSessions.entries()) {
    if (session.expiresAt >= now) {
      activeSessions.push({ sessionId, ...session });
    } else {
      // Clean up expired sessions
      console.log('Cleaning up expired session:', sessionId);
      activeRewardSessions.delete(sessionId);
    }
  }
  
  console.log('Active sessions count:', activeSessions.length);
  return activeSessions;
}

// Debug function to see all active sessions
export function debugActiveSessions() {
  console.log('=== ACTIVE REWARD SESSIONS DEBUG ===');
  console.log('Total sessions:', activeRewardSessions.size);
  
  for (const [sessionId, session] of activeRewardSessions.entries()) {
    console.log(`Session ${sessionId}:`, {
      type: session.rewardData.type,
      cartToken: session.cartToken,
      expiresAt: session.expiresAt,
      expired: session.expiresAt < new Date()
    });
  }
  console.log('=== END DEBUG ===');
}

export function createRewardToken(rewardData) {
  const payload = {
    ...rewardData,
    exp: Math.floor(Date.now() / 1000) + 15 * 60, // 15 min
  };
  return jwt.sign(payload, REWARD_SECRET);
}

export function verifyRewardToken(token) {
  try {
    return jwt.verify(token, REWARD_SECRET);
  } catch (e) {
    console.error('[verifyRewardToken] Invalid token', e.message);
    return null;
  }
}