import cron from 'node-cron';
import admin from '../config/firebase.js';

async function cleanupExpiredOTPs() {
  try {
    const db = admin.firestore();
    const now = admin.firestore.Timestamp.now();
    
    const expiredOTPs = await db.collection('password_reset_otps')
      .where('expiresAt', '<', now)
      .get();
    
    if (expiredOTPs.empty) {
      console.log('No expired OTPs to clean up');
      return { deleted: 0 };
    }
    
    const batch = db.batch();
    expiredOTPs.forEach(doc => {
      batch.delete(doc.ref);
    });
    
    await batch.commit();
    console.log(`✅ Cleaned up ${expiredOTPs.size} expired OTPs at ${new Date().toISOString()}`);
    
    return { deleted: expiredOTPs.size };
  } catch (error) {
    console.error('❌ OTP cleanup failed:', error);
    throw error;
  }
}

export function startOTPCleanupJob() {
  // Run every hour at minute 0
  cron.schedule('0 * * * *', async () => {
    console.log('🔄 Running scheduled OTP cleanup...');
    try {
      await cleanupExpiredOTPs();
    } catch (error) {
      console.error('Cleanup job failed:', error);
    }
  }, {
    scheduled: true,
    timezone: "UTC"
  });
  
  console.log('✅ OTP cleanup cron job initialized - runs every hour');
}

// Export for manual testing
export { cleanupExpiredOTPs };