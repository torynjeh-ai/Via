const { Router } = require('express');
const { authenticate } = require('../middleware/auth');
const { getMe, updateMe, getMyGroups, getNotifications, markRead, setupProfile, updateProfilePicture, removeProfilePicture, updateLocation } = require('../controllers/userController');

const router = Router();

router.use(authenticate);

router.get('/me', getMe);
router.patch('/me', updateMe);
router.post('/me/setup-profile', setupProfile);
router.post('/me/profile-picture', updateProfilePicture);
router.delete('/me/profile-picture', removeProfilePicture);
router.post('/me/location', updateLocation);
router.get('/me/groups', getMyGroups);
router.get('/me/notifications', getNotifications);
router.patch('/me/notifications/:id/read', markRead);

// Save FCM token for push notifications
router.post('/me/fcm-token', async (req, res, next) => {
  try {
    const { token } = req.body;
    if (!token) return res.status(400).json({ success: false, message: 'Token required' });
    const { query } = require('../config/database');
    await query('UPDATE users SET fcm_token = $1 WHERE id = $2', [token, req.user.id]);
    res.json({ success: true });
  } catch (error) { next(error); }
});

module.exports = router;
