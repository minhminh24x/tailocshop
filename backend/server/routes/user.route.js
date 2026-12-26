// File: backend/server/routes/user.route.js
import express from 'express';
import { userValidation } from '../validations/user.validation.js';
import { userController } from '../controllers/user.controller.js';
import { protect, authorize } from '../middleware/auth.middleware.js';
import validate from '../middleware/validate.js';

const router = express.Router();

// Authenticated user self-service routes
router.put(
  '/change-password',
  protect,
  validate(userValidation.changeMyPassword),
  userController.changeMyPassword
);

router.get('/profile', protect, userController.getMyProfile);

// Admin user management routes
router
  .route('/')
  .post(
    protect,
    authorize('ADMIN'),
    validate(userValidation.adminCreateUser),
    userController.adminCreateUser
  )
  .get(
    protect,
    authorize('ADMIN', 'MANAGER'),
    userController.adminGetUsers
  );

router.get(
  '/:userId',
  protect,
  authorize('ADMIN', 'MANAGER'),
  validate(userValidation.getUserDetail),
  userController.adminGetUserDetail
);

router.put(
  '/:userId/ban',
  protect,
  authorize('ADMIN'),
  validate(userValidation.adminBanUser),
  userController.adminBanUser
);

export default router;
