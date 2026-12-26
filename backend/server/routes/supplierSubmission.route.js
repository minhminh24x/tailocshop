// File: backend/server/routes/supplierSubmission.route.js
import express from 'express';
import { protect, authorize } from '../middleware/auth.middleware.js';
import validate from '../middleware/validate.js';
import { supplierSubmissionValidation } from '../validations/supplierSubmission.validation.js';
import { supplierSubmissionController } from '../controllers/supplierSubmission.controller.js';

const router = express.Router();

router
  .route('/')
  .post(
    protect,
    authorize('SUPPLIER'),
    validate(supplierSubmissionValidation.createSubmission),
    supplierSubmissionController.handleCreateSubmission
  )
  .get(
    protect,
    authorize('ADMIN', 'MANAGER', 'STAFF', 'SUPPLIER'),
    supplierSubmissionController.handleGetSubmissions
  );

// Alias /my for backward compatibility with supplier clients
router.get(
  '/my',
  protect,
  authorize('SUPPLIER'),
  supplierSubmissionController.handleGetSubmissions
);

router
  .route('/:submissionId')
  .get(
    protect,
    authorize('ADMIN', 'MANAGER', 'STAFF', 'SUPPLIER'),
    validate(supplierSubmissionValidation.getSubmissionById),
    supplierSubmissionController.handleGetSubmissionById
  );

router.put(
  '/:submissionId/approve',
  protect,
  authorize('ADMIN', 'MANAGER', 'STAFF'),
  validate(supplierSubmissionValidation.approveSubmission),
  supplierSubmissionController.handleApproveSubmission
);

router.put(
  '/:submissionId/reject',
  protect,
  authorize('ADMIN', 'MANAGER', 'STAFF'),
  validate(supplierSubmissionValidation.rejectSubmission),
  supplierSubmissionController.handleRejectSubmission
);

export default router;
