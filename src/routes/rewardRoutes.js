// rewardRoutes.js - Add these routes to your reward router
import express from 'express';
import { 
  activateReward, 
  checkRewardStatus, 
  cancelReward,
  redeemReward, 
  createReward, 
  getRewards, 
  getRewardById, 
  updateReward, 
  deleteReward 
} from '../controllers/rewardController.js';

const router = express.Router();

// NEW ROUTES for in-app reward system
router.post('/activate', activateReward);           // POST /api/rewards/activate
router.get('/status/:sessionId', checkRewardStatus); // GET /api/rewards/status/12345
router.post('/cancel', cancelReward);               // POST /api/rewards/cancel

// EXISTING ROUTES (keep these for backward compatibility)
router.post('/redeem', redeemReward);               // POST /api/rewards/redeem (old URL-based)
router.post('/', createReward);                     // POST /api/rewards
router.get('/', getRewards);                        // GET /api/rewards
router.get('/:id', getRewardById);                  // GET /api/rewards/12345
router.put('/:id', updateReward);                   // PUT /api/rewards/12345
router.delete('/:id', deleteReward);                // DELETE /api/rewards/12345

export default router;