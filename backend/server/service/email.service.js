// File: backend/server/service/email.service.js
import httpStatus from 'http-status';
import ApiError from '../utils/ApiError.js';
import { getMailerTransporter, getFromAddress, getEmailConfig } from '../lib/mailer.js';
import { escapeHtml } from '../utils/sanitize.js';

/**
 * Send temporary password email to newly created Staff/Supplier accounts
 */
const sendTemporaryPasswordEmail = async (toEmail, inGameName, temporaryPassword) => {
  const safeName = escapeHtml(inGameName);
  const safeEmail = escapeHtml(toEmail);
  const safeTempPass = escapeHtml(temporaryPassword);

  const mailOptions = {
    from: getFromAddress(),
    to: toEmail,
    subject: 'Tài khoản của bạn tại Tài Lộc Shop đã được tạo',
    html: `
      <p>Xin chào ${safeName},</p>
      <p>Một tài khoản đã được tạo cho bạn trên hệ thống Tài Lộc Shop.</p>
      <p>Vui lòng sử dụng thông tin dưới đây để đăng nhập:</p>
      <ul>
        <li><strong>Email:</strong> ${safeEmail}</li>
        <li><strong>Mật khẩu tạm thời:</strong> <code>${safeTempPass}</code></li>
      </ul>
      <p>Bạn sẽ bị <strong>bắt buộc</strong> đổi mật khẩu này ngay sau khi đăng nhập lần đầu tiên.</p>
      <p>Trân trọng,<br>Tài Lộc Shop</p>
    `,
  };

  try {
    const transporter = getMailerTransporter();
    const info = await transporter.sendMail(mailOptions);
    if (process.env.NODE_ENV !== 'production') console.log('[Email] Temp password sent:', info.messageId);
  } catch (error) {
    throw new ApiError(
      httpStatus.INTERNAL_SERVER_ERROR,
      `Không thể gửi email: ${error.message}`
    );
  }
};

/**
 * Send order completion email to customer
 */
const sendOrderCompletionEmail = async (orderData) => {
  const {
    customerEmail,
    customerName,
    orderNumber,
    orderDetails = [],
    totalAmountCoin = 0,
    totalAmountUsd = 0,
    staffName,
    completedAt,
  } = orderData;

  const safeCustomerName = escapeHtml(customerName || 'Khách hàng');
  const safeOrderNumber = escapeHtml(String(orderNumber || ''));
  const safeStaffName = escapeHtml(staffName || 'Admin');
  const { user: supportEmail } = getEmailConfig();

  const itemsHtml = orderDetails
    .map((detail) => {
      const safeItemName = escapeHtml(detail.itemName || 'Vật phẩm');
      const safeUnit = escapeHtml(detail.unitAtPurchase || '');
      const safeCurrency = escapeHtml(detail.currencyAtPurchase || 'COIN');
      return `
        <tr>
          <td style="padding: 8px; border-bottom: 1px solid #475569;">${safeItemName}</td>
          <td style="padding: 8px; border-bottom: 1px solid #475569; text-align: center;">${detail.quantity}${safeUnit ? ` (${safeUnit})` : ''}</td>
          <td style="padding: 8px; border-bottom: 1px solid #475569; text-align: right;">${detail.totalLineAmount} ${safeCurrency}</td>
        </tr>
      `;
    })
    .join('');

  let totalHtml = '';
  if (totalAmountCoin > 0) {
    totalHtml += `<p style="font-size: 18px; color: #f59e0b;"><strong>Tổng (Xu):</strong> ${totalAmountCoin.toLocaleString('vi-VN')} Xu</p>`;
  }
  if (totalAmountUsd > 0) {
    totalHtml += `<p style="font-size: 18px; color: #22c55e;"><strong>Tổng ($):</strong> $${totalAmountUsd.toLocaleString('vi-VN')}</p>`;
  }

  const frontendUrl = process.env.FRONTEND_URL || 'https://shop.minhminh24x.me';

  const mailOptions = {
    from: getFromAddress(),
    to: customerEmail,
    subject: `Đơn hàng #${safeOrderNumber} đã hoàn thành - Tài Lộc Shop`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; background: #1e293b; padding: 20px; border-radius: 12px;">
        <div style="text-align: center; margin-bottom: 20px;">
          <h1 style="color: #22c55e; margin: 0;">Đơn hàng hoàn thành!</h1>
          <p style="color: #94a3b8;">Cảm ơn bạn đã mua hàng tại Tài Lộc Shop</p>
        </div>

        <div style="background: #334155; padding: 16px; border-radius: 8px; margin-bottom: 20px;">
          <p style="color: #f8fafc; margin: 0 0 10px 0;">Xin chào <strong style="color: #fbbf24;">${safeCustomerName}</strong>,</p>
          <p style="color: #cbd5e1; margin: 0;">Đơn hàng <strong style="color: #60a5fa;">#${safeOrderNumber}</strong> của bạn đã được giao thành công!</p>
        </div>

        <div style="background: #334155; padding: 16px; border-radius: 8px; margin-bottom: 20px;">
          <h3 style="color: #f8fafc; margin: 0 0 10px 0;">Chi tiết đơn hàng</h3>
          <table style="width: 100%; color: #cbd5e1; border-collapse: collapse;">
            <thead>
              <tr style="background: #475569;">
                <th style="padding: 8px; text-align: left;">Vật phẩm</th>
                <th style="padding: 8px; text-align: center;">SL</th>
                <th style="padding: 8px; text-align: right;">Thành tiền</th>
              </tr>
            </thead>
            <tbody>
              ${itemsHtml}
            </tbody>
          </table>
          <div style="margin-top: 16px; text-align: right;">
            ${totalHtml}
          </div>
        </div>

        <div style="background: #334155; padding: 16px; border-radius: 8px; margin-bottom: 20px;">
          <p style="color: #cbd5e1; margin: 0;">
            <strong>Nhân viên phục vụ:</strong> <span style="color: #60a5fa;">${safeStaffName}</span><br>
            <strong>Hoàn thành lúc:</strong> ${new Date(completedAt).toLocaleString('vi-VN')}
          </p>
        </div>

        <div style="background: linear-gradient(to right, #fbbf24, #f59e0b); padding: 16px; border-radius: 8px; text-align: center; margin-bottom: 20px;">
          <h3 style="color: #1e293b; margin: 0 0 10px 0;">Đánh giá dịch vụ</h3>
          <p style="color: #1e293b; margin: 0 0 10px 0; font-size: 14px;">
            Hãy cho chúng tôi biết trải nghiệm của bạn!
          </p>
          <a href="${frontendUrl}/my-orders"
             style="display: inline-block; background: #1e293b; color: #fbbf24; padding: 10px 20px; border-radius: 8px; text-decoration: none; font-weight: bold;">
            Đánh giá ngay
          </a>
        </div>

        <div style="text-align: center; color: #64748b; font-size: 12px;">
          <p>Tài Lộc Shop - Cảm ơn bạn đã tin tưởng!</p>
          ${supportEmail ? `<p>Liên hệ: ${escapeHtml(supportEmail)}</p>` : ''}
        </div>
      </div>
    `,
  };

  try {
    const transporter = getMailerTransporter();
    const info = await transporter.sendMail(mailOptions);
    if (process.env.NODE_ENV !== 'production') console.log('[Email] Order completion sent:', info.messageId);
  } catch (error) {
    console.error('[Email] Failed to send completion email:', error.message);
  }
};

export const emailService = {
  sendTemporaryPasswordEmail,
  sendOrderCompletionEmail,
};
