import admin from '../config/firebase.js';
import axios from 'axios';
import nodemailer from "nodemailer";
import dotenv from "dotenv";
import { uploadToWordPress } from '../utils/uploadToWordPress.js';
import { createWooCommerceCustomer } from '../utils/woocommerce.js';
import jwt from 'jsonwebtoken';
import { createWallet } from './walletController.js'; // Import createWallet function
import { allocateTokensToUser } from '../controllers/blockchainController.js'; // Import allocateTokensToUser function
import { sendPushNotification, sendPushNotificationToMultipleDevices } from '../utils/sendPushNotification.js'; // Import sendPushNotification function
import Map from '../models/Map.js';
import Event from '../models/Event.js';
import Package from '../models/Package.js';
import UserHistory from '../models/UserHistory.js';
import BlockchainSetting from '../models/BlockchainSetting.js';
import Badge from '../models/Badge.js';
import Reward from '../models/Reward.js';
import Achievement from '../models/Achievement.js';
import Spinner from '../models/Spinner.js';
// import admin from '../config/firebase.js';
// import { allocateTokensToUser } from './blockchainController.js';
// import Badge from '../models/Badge.js';
// import Reward from '../models/Reward.js';
// import Spinner from '../models/Spinner.js';

dotenv.config();

function generateOTP() {
  return Math.floor(100000 + Math.random() * 900000).toString();
}

const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: parseInt(process.env.SMTP_PORT),  // Convert port to integer
  secure: process.env.SMTP_PORT === "465",  // Use SSL for port 465
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASS,
  },
});

// STEP 1: REQUEST OTP - Send OTP to user's email
export async function requestPasswordResetOTP(req, res) {
  const { email } = req.body;

  if (!email) {
    console.log("Email not provided in the request");
    return res.status(400).json({ error: "Email is required" });
  }

  try {
    // Check if user with the email exists
    console.log(`Checking if user with email ${email} exists`);
    await admin.auth().getUserByEmail(email);
    console.log(`User with email ${email} found`);
  } catch (error) {
    if (error.code === 'auth/user-not-found') {
      console.log(`User with email ${email} does not exist`);
      return res.status(404).json({ error: "User with this email does not exist" });
    }
    console.error(`Error fetching user by email: ${error.message}`);
    return res.status(500).json({ error: "Internal server error" });
  }

  try {
    // Generate OTP
    const otp = generateOTP();
    const expiresAt = Date.now() + 10 * 60 * 1000; // OTP expires in 10 minutes

    // Store OTP in Firestore
    const db = admin.firestore();
    await db.collection('password_reset_otps').doc(email).set({
      otp,
      expiresAt: admin.firestore.Timestamp.fromMillis(expiresAt),
      verified: false,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    console.log(`OTP generated and stored in Firestore for ${email}: ${otp}`);

    // Send OTP via email
    const mailOptions = {
      from: `Runverse <${process.env.EMAIL_USER}>`,
      to: email,
      subject: "Password Reset OTP - Runverse",
      html: `
      <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto;">
        <div style="background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); padding: 30px; text-align: center; border-radius: 10px 10px 0 0;">
          <h1 style="color: #fff; margin: 0; font-size: 28px;">Runverse</h1>
        </div>
        
        <div style="background: #f9f9f9; padding: 30px; border-radius: 0 0 10px 10px;">
          <h2 style="color: #667eea; margin-top: 0;">Password Reset Request</h2>
          <p>Dear User,</p>
          <p>We received a request to reset your password for your Runverse account. Use the OTP below to verify your identity:</p>
          
          <div style="background: #fff; border: 2px dashed #667eea; border-radius: 8px; padding: 20px; text-align: center; margin: 25px 0;">
            <p style="margin: 0; color: #666; font-size: 14px;">Your OTP Code</p>
            <h1 style="margin: 10px 0; color: #667eea; font-size: 42px; letter-spacing: 8px; font-family: 'Courier New', monospace;">${otp}</h1>
            <p style="margin: 0; color: #999; font-size: 12px;">Valid for 10 minutes</p>
          </div>

          <div style="background: #fff3cd; border-left: 4px solid #ffc107; padding: 15px; margin: 20px 0; border-radius: 4px;">
            <p style="margin: 0; color: #856404;"><strong>⚠️ Security Notice:</strong></p>
            <ul style="margin: 10px 0; padding-left: 20px; color: #856404;">
              <li>Never share this OTP with anyone</li>
              <li>Runverse staff will never ask for your OTP</li>
              <li>This OTP expires in 10 minutes</li>
            </ul>
          </div>

          <p>If you didn't request a password reset, please ignore this email and ensure your account is secure.</p>
          
          <hr style="border: none; height: 1px; background: #ddd; margin: 25px 0;">
          
          <p style="color: #666; font-size: 13px; margin: 0;">
            Need help? Contact us at <a href="mailto:${process.env.EMAIL_USER}" style="color: #667eea;">${process.env.EMAIL_USER}</a>
          </p>
        </div>
        
        <div style="text-align: center; padding: 20px; color: #999; font-size: 12px;">
          <p>© ${new Date().getFullYear()} Runverse. All rights reserved.</p>
        </div>
      </div>
      `,
    };

    await transporter.sendMail(mailOptions);
    console.log(`OTP email sent successfully to ${email}`);

    return res.status(200).json({
      status: 'success',
      message: "OTP sent successfully to your email",
      expiresIn: 600 // seconds
    });
  } catch (err) {
    console.error(`Error sending OTP: ${err.message}`);
    return res.status(500).json({ error: "Failed to send OTP" });
  }
}

// STEP 2: VERIFY OTP - Validate the OTP entered by user
export async function verifyPasswordResetOTP(req, res) {
  const { email, otp } = req.body;

  if (!email || !otp) {
    return res.status(400).json({ error: "Email and OTP are required" });
  }

  try {
    // Get OTP document from Firestore
    const db = admin.firestore();
    const otpDoc = await db.collection('password_reset_otps').doc(email).get();

    if (!otpDoc.exists) {
      return res.status(400).json({ 
        error: "No OTP found for this email. Please request a new OTP",
        code: "OTP_NOT_FOUND"
      });
    }

    const stored = otpDoc.data();
    const expiresAtMillis = stored.expiresAt.toMillis();

    // Check if OTP has expired
    if (Date.now() > expiresAtMillis) {
      await db.collection('password_reset_otps').doc(email).delete();
      return res.status(400).json({ 
        error: "OTP has expired. Please request a new OTP",
        code: "OTP_EXPIRED"
      });
    }

    // Verify OTP
    if (stored.otp !== otp.trim()) {
      return res.status(400).json({ 
        error: "Invalid OTP. Please check and try again",
        code: "INVALID_OTP"
      });
    }

    // OTP is valid - mark as verified in Firestore
    await db.collection('password_reset_otps').doc(email).update({ 
      verified: true,
      verifiedAt: admin.firestore.FieldValue.serverTimestamp()
    });

    console.log(`OTP verified successfully for ${email}`);

    return res.status(200).json({
      status: 'success',
      message: "OTP verified successfully. You can now reset your password",
      verified: true
    });
  } catch (err) {
    console.error(`Error verifying OTP: ${err.message}`);
    return res.status(500).json({ error: "Failed to verify OTP" });
  }
}

// STEP 3: RESET PASSWORD - Change password after OTP verification
export async function resetPasswordWithOTP(req, res) {
  const { email, otp, newPassword } = req.body;

  if (!email || !otp || !newPassword) {
    return res.status(400).json({ error: "Email, OTP, and new password are required" });
  }

  // Validate password strength
  if (newPassword.length < 6) {
    return res.status(400).json({ 
      error: "Password must be at least 6 characters long",
      code: "WEAK_PASSWORD"
    });
  }

  try {
    // Verify OTP one more time from Firestore
    const db = admin.firestore();
    const otpDoc = await db.collection('password_reset_otps').doc(email).get();

    if (!otpDoc.exists) {
      return res.status(400).json({ 
        error: "No OTP found. Please request a new OTP",
        code: "OTP_NOT_FOUND"
      });
    }

    const stored = otpDoc.data();
    const expiresAtMillis = stored.expiresAt.toMillis();

    if (Date.now() > expiresAtMillis) {
      await db.collection('password_reset_otps').doc(email).delete();
      return res.status(400).json({ 
        error: "OTP has expired. Please request a new OTP",
        code: "OTP_EXPIRED"
      });
    }

    if (stored.otp !== otp.trim()) {
      return res.status(400).json({ 
        error: "Invalid OTP",
        code: "INVALID_OTP"
      });
    }

    if (!stored.verified) {
      return res.status(400).json({ 
        error: "OTP not verified. Please verify OTP first",
        code: "OTP_NOT_VERIFIED"
      });
    }

    // Get user by email
    const userRecord = await admin.auth().getUserByEmail(email);
    const uid = userRecord.uid;

    // Update password in Firebase Auth
    await admin.auth().updateUser(uid, { password: newPassword });
    console.log(`Password updated successfully for ${email}`);

    // Delete OTP from Firestore after successful password reset
    await db.collection('password_reset_otps').doc(email).delete();
    console.log(`OTP deleted from Firestore for ${email}`);

    // Send confirmation notification
    try {
      const userDoc = await db.collection('users').doc(uid).get();
      
      if (userDoc.exists) {
        const fcmToken = userDoc.data().fcmToken;
        if (fcmToken) {
          await sendPushNotification(
            fcmToken, 
            'Password Changed Successfully', 
            'Your Runverse password has been reset successfully!'
          );
        }
      }
    } catch (notificationError) {
      console.error('Error sending notification:', notificationError);
      // Don't fail the request if notification fails
    }

    // Send confirmation email
    try {
      const mailOptions = {
        from: `Runverse <${process.env.EMAIL_USER}>`,
        to: email,
        subject: 'Password Changed Successfully - Runverse',
        html: `
        <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto;">
          <div style="background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); padding: 30px; text-align: center; border-radius: 10px 10px 0 0;">
            <h1 style="color: #fff; margin: 0; font-size: 28px;">Runverse</h1>
          </div>
          
          <div style="background: #f9f9f9; padding: 30px; border-radius: 0 0 10px 10px;">
            <div style="text-align: center; margin-bottom: 20px;">
              <div style="display: inline-block; background: #d4edda; border-radius: 50%; padding: 15px;">
                <span style="color: #155724; font-size: 40px;">✓</span>
              </div>
            </div>
            
            <h2 style="color: #667eea; text-align: center; margin-top: 0;">Password Changed Successfully!</h2>
            <p>Dear User,</p>
            <p>Your Runverse account password has been successfully reset.</p>
            
            <div style="background: #fff; border-left: 4px solid #28a745; padding: 15px; margin: 20px 0; border-radius: 4px;">
              <p style="margin: 0; color: #155724;"><strong>✓ What's next?</strong></p>
              <ul style="margin: 10px 0; padding-left: 20px; color: #155724;">
                <li>You can now log in with your new password</li>
                <li>Keep your password safe and secure</li>
                <li>Never share your password with anyone</li>
              </ul>
            </div>

            <div style="background: #fff3cd; border-left: 4px solid #ffc107; padding: 15px; margin: 20px 0; border-radius: 4px;">
              <p style="margin: 0; color: #856404;"><strong>⚠️ Didn't make this change?</strong></p>
              <p style="margin: 10px 0; color: #856404;">
                If you did not request this password change, please contact our support team immediately at 
                <a href="mailto:${process.env.EMAIL_USER}" style="color: #667eea;">${process.env.EMAIL_USER}</a>
              </p>
            </div>
            
            <hr style="border: none; height: 1px; background: #ddd; margin: 25px 0;">
            
            <p style="color: #666; font-size: 13px; margin: 0;">
              Need help? Contact us at <a href="mailto:${process.env.EMAIL_USER}" style="color: #667eea;">${process.env.EMAIL_USER}</a>
            </p>
          </div>
          
          <div style="text-align: center; padding: 20px; color: #999; font-size: 12px;">
            <p>© ${new Date().getFullYear()} Runverse. All rights reserved.</p>
          </div>
        </div>
        `,
      };

      await transporter.sendMail(mailOptions);
      console.log(`Password reset confirmation email sent to ${email}`);
    } catch (emailError) {
      console.error('Error sending confirmation email:', emailError);
      // Don't fail the request if email fails
    }

    return res.status(200).json({
      status: 'success',
      message: 'Password reset successfully. You can now login with your new password',
    });
  } catch (err) {
    console.error(`Error resetting password: ${err.message}`);
    
    if (err.code === 'auth/user-not-found') {
      return res.status(404).json({ error: "User not found" });
    }
    
    return res.status(500).json({ error: "Failed to reset password" });
  }
}

// OPTIONAL: Resend OTP if user didn't receive it
export async function resendPasswordResetOTP(req, res) {
  const { email } = req.body;

  if (!email) {
    return res.status(400).json({ error: "Email is required" });
  }

  try {
    // Check if there's an existing non-expired OTP in Firestore
    const db = admin.firestore();
    const otpDoc = await db.collection('password_reset_otps').doc(email).get();
    
    // If OTP exists and not expired, inform user
    if (otpDoc.exists) {
      const existing = otpDoc.data();
      const expiresAtMillis = existing.expiresAt.toMillis();
      
      if (Date.now() < expiresAtMillis) {
        const remainingTime = Math.ceil((expiresAtMillis - Date.now()) / 1000);
        return res.status(429).json({ 
          error: `Please wait ${remainingTime} seconds before requesting a new OTP`,
          code: "TOO_MANY_REQUESTS",
          remainingTime
        });
      }
    }

    // Delete old OTP and proceed with new one
    if (otpDoc.exists) {
      await db.collection('password_reset_otps').doc(email).delete();
    }
    
    // Call the request OTP function
    return requestPasswordResetOTP(req, res);
  } catch (err) {
    console.error(`Error resending OTP: ${err.message}`);
    return res.status(500).json({ error: "Failed to resend OTP" });
  }
}

// CLEANUP FUNCTION: Remove expired OTPs from Firestore
// This can be run as a scheduled Cloud Function or cron job
export async function cleanupExpiredOTPs() {
  try {
    const db = admin.firestore();
    const now = admin.firestore.Timestamp.now();
    
    const expiredOTPs = await db.collection('password_reset_otps')
      .where('expiresAt', '<', now)
      .get();
    
    const batch = db.batch();
    expiredOTPs.forEach(doc => {
      batch.delete(doc.ref);
    });
    
    await batch.commit();
    console.log(`Cleaned up ${expiredOTPs.size} expired OTPs`);
    
    return { deleted: expiredOTPs.size };
  } catch (error) {
    console.error('Error cleaning up expired OTPs:', error);
    throw error;
  }
}

// GENERATE LOGIN TOKEN FOR WOOCOMMERCE
export async function generateLoginToken(req, res) {
  const { uid } = req.params;
  const db = admin.firestore();

  try {
    const userDoc = await db.collection('users').doc(uid).get();
    if (!userDoc.exists) {
      return res.status(404).json({ error: 'User not found' });
    }

    const userData = userDoc.data();

    if (!userData.wooCustomerId) {
      return res.status(400).json({ error: 'WooCommerce customer ID not linked' });
    }

    // Payload includes Firebase UID and WooCommerce customer ID
    const payload = {
      uid,
      wooCustomerId: userData.wooCustomerId,
    };

    const token = jwt.sign(payload, process.env.JWT_SECRET, {
      expiresIn: process.env.JWT_EXPIRES_IN || '15m', // Set default expiry if env var not set
    });

    const url = `https://multivendor.zmedia.com.pk/autologin?token=${token}`;

    return res.status(200).json({ url });
  } catch (error) {
    console.error('Error generating login token:', error);
    return res.status(500).json({ error: 'Failed to generate login token' });
  }
}

// Verify JWT token and return WooCommerce customer ID
export async function verifyWooToken(req, res) {
  const { token } = req.body;

  if (!token) {
    return res.status(400).json({ error: 'Token is required' });
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    const wooCustomerId = decoded.wooCustomerId;
    if (!wooCustomerId) {
      return res.status(401).json({ error: 'Invalid token: missing WooCommerce customer ID' });
    }

    // Optionally: Validate wooCustomerId exists in your WordPress DB or Firebase here

    return res.status(200).json({ wooCustomerId });
  } catch (err) {
    console.error('Token verification failed:', err);
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
}

// REGISTER USER
// export async function registerUser(req, res) {
//   const db = admin.firestore();
//   let { email, password, name } = req.body;

//   if (!email || !password || !name) {
//     return res.status(400).json({ error: 'Email, password, and name are required' });
//   }

//   try {
//     // Create user in Firebase Auth
//     const userRecord = await admin.auth().createUser({
//       email,
//       password,
//       displayName: name
//     });

//     const [firstName, ...lastParts] = name.trim().split(' ');
//     const lastName = lastParts.length ? lastParts.join(' ') : '';

//     // Create WooCommerce customer
//     let wooCustomerId = null;
//     try {
//       wooCustomerId = await createWooCommerceCustomer(email, firstName, lastName, email.split('@')[0]);
//     } catch (wooError) {
//       console.error('WooCommerce customer creation failed:', wooError);
//       // Optionally handle error or continue without wooCustomerId
//     }

//     // Create wallet for the user
//     try {
//       await createWallet(userRecord.uid);
//       const result = await allocateTokensToUser(
//         userRecord.uid,          // User's UID
//         'registration',          // Category
//         'Registration reward',   // Reason
//         {}                       // Metadata (empty for registration)
//       );
//       console.log(result.message);
//     } catch (walletError) {
//       console.error('Wallet creation failed:', walletError);
//       // Optionally handle error or continue
//     }

//     // Add to Firestore with incomplete status
//     await db.collection('users').doc(userRecord.uid).set({
//       email,
//       name,
//       status: 'inactive',
//       paid: false,
//       wooCustomerId,
//       type: 'free',
//       createdAt: admin.firestore.FieldValue.serverTimestamp(),
//       fcmToken: userRecord.fcmToken || ''
//     });

//     const fcmToken = userRecord.fcmToken; // You should store this token during the registration process
//     if (fcmToken) {
//       try {
//       await sendPushNotification(
//         fcmToken,
//         'Welcome to Runverse!',
//         'Your account has been created successfully. As part of your registration, a store account has also been created for you. You can visit and access the Runverse store anytime directly from the app to explore exclusive products and offers.'
//       );
//       } catch (err) {
//       // Do nothing if push notification fails
//       }
//     }

//     // Send Email Notification for Registration
//     const mailOptions = {
//       from: process.env.EMAIL_USER,
//       to: email,
//       subject: 'Welcome to Runverse',
//       html: `
//       <div style="font-family: Arial, sans-serif; color: #333;">
//         <h2>Welcome to Runverse!</h2>
//         <p>Thank you for registering at Runverse. We are excited to have you on board.</p>
//         <p>
//         As part of your registration, a store account has also been created for you. 
//         You can visit and access the Runverse store anytime directly from the app to explore exclusive products and offers.
//         </p>
//         <p>
//         If you have any questions or need assistance, feel free to reply to this email.
//         </p>
//         <br>
//         <p>Best regards,<br><strong>The Runverse Team</strong></p>
//       </div>
//       `,
//     };

//     await transporter.sendMail(mailOptions);

//     return res.status(201).json({
//       message: 'User registered successfully',
//       uid: userRecord.uid,
//       email: userRecord.email,
//       name: userRecord.displayName,
//       wooCustomerId,
//       type: 'free',
//       status: 'inactive',
//     });
//   } catch (err) {
//     console.error('Registration error:', err);
//     return res.status(500).json({ error: err.message });
//   }
// }

export async function registerUser(req, res) {
  const db = admin.firestore();
  let { email, password, name, fcmToken } = req.body; // Added fcmToken to destructuring

  if (!email || !password || !name) {
    return res.status(400).json({ error: 'Email, password, and name are required' });
  }

  try {
    // Create user in Firebase Auth
    const userRecord = await admin.auth().createUser({
      email,
      password,
      displayName: name
    });

    const [firstName, ...lastParts] = name.trim().split(' ');
    const lastName = lastParts.length ? lastParts.join(' ') : '';

    // --- Create WooCommerce customer ---
    let wooCustomerId = null;
    try {
      wooCustomerId = await createWooCommerceCustomer(email, firstName, lastName, email.split('@')[0]);
    } catch (wooError) {
      console.error('WooCommerce customer creation failed:', wooError.message);
      // Log the error but continue registration.
      // You might want to notify an admin or retry this later.
    }

    // --- Create wallet for the user and allocate registration tokens ---
    try {
      await createWallet(userRecord.uid);
      const result = await allocateTokensToUser(
        userRecord.uid,          // User's UID
        'registration',          // Category
        'Registration reward',   // Reason
        {}                       // Metadata (empty for registration)
      );
      console.log(result.message);
    } catch (walletError) {
      console.error('Wallet creation or token allocation failed:', walletError.message);
      // Log the error but continue registration.
    }

    // --- Add user data to Firestore ---
    await db.collection('users').doc(userRecord.uid).set({
      email,
      name,
      status: 'inactive', // Or 'active' if you don't require email verification
      paid: false,
      wooCustomerId,
      type: 'free',
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      fcmToken: fcmToken || '' // Use fcmToken from req.body, default to empty string
    });

    // --- Send Push Notification (if fcmToken is provided) ---
    if (fcmToken) {
      try {
        await sendPushNotification(
          fcmToken,
          'Welcome to Runverse!',
          'Your account has been created successfully. As part of your registration, a store account has also been created for you. You can visit and access the Runverse store anytime directly from the app to explore exclusive products and offers.'
        );
      } catch (pushError) {
        console.error('Error sending welcome push notification:', pushError.message);
        // Do nothing if push notification fails, as it's not critical for registration success.
      }
    }

    // --- Send Email Notification for Registration ---
    const mailOptions = {
      from: process.env.EMAIL_USER,
      to: email,
      subject: 'Welcome to Runverse',
      html: `
      <div style="font-family: Arial, sans-serif; color: #333;">
        <h2>Welcome to Runverse!</h2>
        <p>Thank you for registering at Runverse. We are excited to have you on board.</p>
        <p>
        As part of your registration, a store account has also been created for you.
        You can visit and access the Runverse store anytime directly from the app to explore exclusive products and offers.
        </p>
        <p>
        If you have any questions or need assistance, feel free to reply to this email.
        </p>
        <br>
        <p>Best regards,<br><strong>The Runverse Team</strong></p>
      </div>
      `,
    };

    try {
      await transporter.sendMail(mailOptions);
    } catch (mailError) {
      console.error('Error sending welcome email:', mailError.message);
      // Log the error but continue registration, as email sending might be flaky.
    }


    return res.status(201).json({
      message: 'User registered successfully',
      uid: userRecord.uid,
      email: userRecord.email,
      name: userRecord.displayName,
      wooCustomerId,
      type: 'free',
      status: 'inactive',
    });

  } catch (err) {
    console.error('Registration error:', err);

    // Firebase Auth errors have a 'code' property
    const firebaseErrorCode = err.code;

    switch (firebaseErrorCode) {
      case 'auth/email-already-in-use':
        return res.status(409).json({
          error: 'Email is already in use. Please use a different email or log in.',
          code: 'EMAIL_ALREADY_IN_USE'
        });
      case 'auth/invalid-email':
        return res.status(400).json({
          error: 'The email address is not valid.',
          code: 'INVALID_EMAIL'
        });
      case 'auth/weak-password':
        return res.status(400).json({
          error: 'The password is too weak. Please use a stronger password (min 6 characters).',
          code: 'WEAK_PASSWORD'
        });
      default:
        // Catch any other unexpected errors
        return res.status(500).json({
          error: err.message || 'An unexpected error occurred during registration. Please try again.',
          code: firebaseErrorCode || 'UNEXPECTED_ERROR'
        });
    }
  }
}

// LOGIN USER
// export async function loginUser(req, res) {
//   let { email, password, fcmToken } = req.body;

//   if (!email || !password) {
//     return res.status(400).json({ error: 'Email and password are required' });
//   }

//   try {
//     const response = await axios.post(
//       `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${process.env.FB_API_KEY}`,
//       {
//         email,
//         password,
//         returnSecureToken: true,
//       }
//     );

//     const { idToken, refreshToken, localId } = response.data;

//     try {
//       const result = await allocateTokensToUser(
//         localId,         // User's UID
//         'login',         // Category
//         'Login reward',  // Reason
//         {}               // Metadata (empty for login)
//       );
//       console.log(result.message);
//     } catch (tokenError) {
//       console.error('Token allocation failed:', tokenError);
//     }

//     // If fcmToken is provided in the request, update it in Firestore
//     try {
//       if (fcmToken) {
//       const db = admin.firestore();
//       await db.collection('users').doc(localId).update({ fcmToken });

//       // Send notification if fcmToken is provided
//       await sendPushNotification(fcmToken, 'Login Successful', 'Welcome back to Runverse!');
//       } else {
//       // If no fcmToken in the request, try to fetch it from Firestore
//       const db = admin.firestore();
//       const userDoc = await db.collection('users').doc(localId).get();

//       if (userDoc.exists) {
//         fcmToken = userDoc.data().fcmToken || '';

//         // If fcmToken found, send notification
//         if (fcmToken) {
//         await sendPushNotification(fcmToken, 'Login Successful', 'Welcome back to Runverse!');
//         } else {
//         console.log('No FCM token found in Firestore for this user');
//         }
//       } else {
//         console.log('User not found in Firestore');
//       }
//       }
//     } catch (error) {
//       console.error(error);
//     }

//     return res.status(200).json({
//       message: 'Login successful',
//       uid: localId,
//       idToken,
//       refreshToken,
//     });
//   } catch (err) {
//     console.error('Login error:', err.response?.data || err.message);
//     return res.status(401).json({
//       error: err.response?.data?.error?.message || 'Invalid credentials',
//     });
//   }
// }

// export async function loginUser(req, res) {
//   let { email, password, fcmToken } = req.body;

//   if (!email || !password) {
//     return res.status(400).json({ error: 'Email and password are required' });
//   }

//   try {
//     const response = await axios.post(
//       `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${process.env.FB_API_KEY}`,
//       {
//         email,
//         password,
//         returnSecureToken: true,
//       }
//     );

//     const { idToken, refreshToken, localId } = response.data;
//     const db = admin.firestore(); // Initialize Firestore here

//     // --- Token Allocation (Login Reward) ---
//     try {
//       const result = await allocateTokensToUser(
//         localId,          // User's UID
//         'login',          // Category
//         'Login reward',   // Reason
//         {}                // Metadata (empty for login)
//       );
//       console.log(result.message);
//     } catch (tokenError) {
//       console.error('Token allocation failed:', tokenError);
//       // Decide if you want to return an error here or continue with login.
//       // For now, it just logs and proceeds with login success.
//     }

//     // --- Check and Create WooCommerce Customer ID if missing ---
//     let userDoc = await db.collection('users').doc(localId).get();
//     let wooCustomerId = userDoc.exists ? userDoc.data().wooCustomerId : null;

//     if (!wooCustomerId) {
//       console.log(`WooCommerce ID missing for user ${localId}. Attempting to create.`);
//       try {
//         // Fetch user details from Firebase Auth to get displayName for WooCommerce
//         const authUserRecord = await admin.auth().getUser(localId);
//         const name = authUserRecord.displayName || '';
//         const [firstName, ...lastParts] = name.trim().split(' ');
//         const lastName = lastParts.length ? lastParts.join(' ') : '';
//         const username = authUserRecord.email.split('@')[0]; // Use part of email as username

//         wooCustomerId = await createWooCommerceCustomer(authUserRecord.email, firstName, lastName, username);

//         // Update Firestore with the new wooCustomerId
//         await db.collection('users').doc(localId).update({ wooCustomerId });
//         console.log(`WooCommerce ID created and updated for user ${localId}: ${wooCustomerId}`);
//       } catch (wooError) {
//         console.error('Error creating WooCommerce customer during login:', wooError.message);
//         // Log the error but allow login to proceed.
//         // You might want to notify an admin or have a retry mechanism.
//       }
//     } else {
//       console.log(`WooCommerce ID already exists for user ${localId}: ${wooCustomerId}`);
//     }


//     // --- FCM Token Update and Notification ---
//     try {
//       const usersRef = db.collection('users').doc(localId);

//       // (Re)read user doc to have latest
//       let userDoc = await usersRef.get();
//       let notificationTokenToSend = fcmToken || ''; // Initialize with provided fcmToken

//       if (fcmToken) {
//         // Update FCM token in Firestore if provided in the request
//         // await db.collection('users').doc(localId).update({ fcmToken });
//         await usersRef.set({ fcmToken }, { merge: true });
//       } else {
//         // If no fcmToken in the request, try to fetch it from Firestore
//         // Re-fetch userDoc if it was not found or if we need the latest data after wooCustomerId update
//         if (!userDoc.exists) userDoc = await usersRef.get();
//         if (userDoc.exists) {
//           notificationTokenToSend = userDoc.data().fcmToken || '';
//         }
//       }

//       // Send notification if a valid fcmToken is available
//       if (notificationTokenToSend) {
//         await sendPushNotification(
//           notificationTokenToSend,
//           'Login Successful',
//           'Welcome back to Runverse!',
//           '/app/home' // optional: where to go on click
//         );
//       } else {
//         console.log('No FCM token found or provided for sending login notification.');
//       }
//     } catch (error) {
//       console.error('Error handling FCM token or sending notification:', error);
//       // This error usually shouldn't prevent login success unless critical
//     }

//     return res.status(200).json({
//       message: 'Login successful',
//       uid: localId,
//       idToken,
//       refreshToken,
//       wooCustomerId, // Include wooCustomerId in the response
//     });
//   } catch (err) {
//     console.error('Login error:', err.response?.data || err.message);

//     const firebaseErrorCode = err.response?.data?.error?.message;

//     switch (firebaseErrorCode) {
//       case 'EMAIL_NOT_FOUND':
//         return res.status(401).json({
//           error: 'Profile does not exist. Please check your email or register.',
//           code: 'EMAIL_NOT_FOUND'
//         });
//       case 'INVALID_PASSWORD':
//         return res.status(401).json({
//           error: 'Wrong credentials. Please check your password.',
//           code: 'INVALID_PASSWORD'
//         });
//       case 'USER_DISABLED':
//         // Send email notification to the user about their disabled account
//         try {
//           const mailOptions = {
//             from: process.env.EMAIL_USER,
//             to: email, // Send email to the user who tried to log in
//             subject: 'Account Disabled - Runverse',
//             html: `
//             <div style="font-family: Arial, sans-serif; color: #333;">
//               <h2>Your Runverse Account Has Been Disabled</h2>
//               <p>Dear User,</p>
//               <p>We regret to inform you that your account associated with the email address <strong>${email}</strong> has been disabled.</p>
//               <p>If you believe this is an error or would like to reactivate your account, please contact our support team for assistance.</p>
//               <p>Best regards,<br><strong>The Runverse Team</strong></p>
//             </div>
//             `,
//           };
//           await transporter.sendMail(mailOptions);
//           console.log(`Disabled account email sent to ${email}`);
//         } catch (mailError) {
//           console.error('Error sending disabled account email:', mailError.message);
//           // Log the error but continue to send the API response
//         }
//         return res.status(403).json({
//           error: 'Your account has been disabled. Please contact support.',
//           code: 'USER_DISABLED'
//         });
//       case 'TOO_MANY_ATTEMPTS_TRY_LATER':
//         return res.status(429).json({
//           error: 'Too many failed login attempts. Please try again later.',
//           code: 'TOO_MANY_ATTEMPTS_TRY_LATER'
//         });
//       case 'INVALID_EMAIL':
//         return res.status(400).json({
//           error: 'Invalid email format.',
//           code: 'INVALID_EMAIL'
//         });
//       default:
//         return res.status(401).json({
//           error: firebaseErrorCode || 'An unexpected error occurred during login. Please try again.',
//           code: firebaseErrorCode || 'UNEXPECTED_ERROR'
//         });
//     }
//   }
// }

export async function loginUser(req, res) {
  let { email, password, fcmToken } = req.body;

  if (!email || !password) {
    return res.status(400).json({ error: 'Email and password are required' });
  }

  try {
    const response = await axios.post(
      `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${process.env.FB_API_KEY}`,
      {
        email,
        password,
        returnSecureToken: true,
      }
    );

    const { idToken, refreshToken, localId } = response.data;
    const db = admin.firestore(); // Initialize Firestore here

    // --- Check if wallet exists, create if missing ---
    let walletExists = true;
    try {
      // Import and check if wallet exists
      const { getWalletByUserId } = await import('./walletController.js');
      await getWalletByUserId(localId);
      console.log(`✅ Wallet exists for user ${localId}`);
    } catch (walletCheckError) {
      if (walletCheckError.message === 'Wallet not found') {
        console.log(`⚠️ Wallet missing for user ${localId}. Creating now...`);
        try {
          await createWallet(localId);
          console.log(`✅ Wallet created successfully for user ${localId}`);
          walletExists = true;
        } catch (walletCreateError) {
          console.error('❌ Failed to create wallet:', walletCreateError.message);
          walletExists = false;
        }
      } else {
        console.error('❌ Error checking wallet:', walletCheckError.message);
        walletExists = false;
      }
    }

    // --- Token Allocation (Login Reward) - only if wallet exists ---
    if (walletExists) {
      try {
        const result = await allocateTokensToUser(
          localId,          // User's UID
          'login',          // Category
          'Login reward',   // Reason
          {}                // Metadata (empty for login)
        );
        console.log(`✅ ${result.message}`);
      } catch (tokenError) {
        console.error('❌ Token allocation failed:', tokenError.message);
        // Log but continue with login
      }
    } else {
      console.warn(`⚠️ Skipping token allocation for user ${localId} - wallet issue`);
    }

    // --- Check and Create WooCommerce Customer ID if missing ---
    let userDoc = await db.collection('users').doc(localId).get();
    let wooCustomerId = userDoc.exists ? userDoc.data().wooCustomerId : null;

    if (!wooCustomerId) {
      console.log(`WooCommerce ID missing for user ${localId}. Attempting to create.`);
      try {
        // Fetch user details from Firebase Auth to get displayName for WooCommerce
        const authUserRecord = await admin.auth().getUser(localId);
        const name = authUserRecord.displayName || '';
        const [firstName, ...lastParts] = name.trim().split(' ');
        const lastName = lastParts.length ? lastParts.join(' ') : '';
        const username = authUserRecord.email.split('@')[0]; // Use part of email as username

        wooCustomerId = await createWooCommerceCustomer(authUserRecord.email, firstName, lastName, username);

        // Update Firestore with the new wooCustomerId
        await db.collection('users').doc(localId).update({ wooCustomerId });
        console.log(`✅ WooCommerce ID created and updated for user ${localId}: ${wooCustomerId}`);
      } catch (wooError) {
        console.error('❌ Error creating WooCommerce customer during login:', wooError.message);
        // Log the error but allow login to proceed.
      }
    } else {
      console.log(`WooCommerce ID already exists for user ${localId}: ${wooCustomerId}`);
    }

    // --- FCM Token Update and Notification ---
    try {
      const usersRef = db.collection('users').doc(localId);

      // (Re)read user doc to have latest
      let userDoc = await usersRef.get();
      let notificationTokenToSend = fcmToken || ''; // Initialize with provided fcmToken

      if (fcmToken) {
        // Update FCM token in Firestore if provided in the request
        await usersRef.set({ fcmToken }, { merge: true });
      } else {
        // If no fcmToken in the request, try to fetch it from Firestore
        if (!userDoc.exists) userDoc = await usersRef.get();
        if (userDoc.exists) {
          notificationTokenToSend = userDoc.data().fcmToken || '';
        }
      }

      // Send notification if a valid fcmToken is available
      if (notificationTokenToSend) {
        await sendPushNotification(
          notificationTokenToSend,
          'Login Successful',
          'Welcome back to Runverse!',
          '/app/home' // optional: where to go on click
        );
      } else {
        console.log('No FCM token found or provided for sending login notification.');
      }
    } catch (error) {
      console.error('Error handling FCM token or sending notification:', error);
      // This error usually shouldn't prevent login success unless critical
    }

    return res.status(200).json({
      message: 'Login successful',
      uid: localId,
      idToken,
      refreshToken,
      wooCustomerId, // Include wooCustomerId in the response
    });
  } catch (err) {
    console.error('Login error:', err.response?.data || err.message);

    const firebaseErrorCode = err.response?.data?.error?.message;

    switch (firebaseErrorCode) {
      case 'EMAIL_NOT_FOUND':
        return res.status(401).json({
          error: 'Profile does not exist. Please check your email or register.',
          code: 'EMAIL_NOT_FOUND'
        });
      case 'INVALID_PASSWORD':
        return res.status(401).json({
          error: 'Wrong credentials. Please check your password.',
          code: 'INVALID_PASSWORD'
        });
      case 'INVALID_LOGIN_CREDENTIALS':
        return res.status(401).json({
          error: 'Invalid login credentials. Please check your email and password.',
          code: 'INVALID_LOGIN_CREDENTIALS'
        });
      case 'USER_DISABLED':
        // Send email notification to the user about their disabled account
        try {
          const mailOptions = {
            from: `Runverse <${process.env.EMAIL_USER}>`,
            to: email, // Send email to the user who tried to log in
            subject: 'Account Disabled - Runverse',
            html: `
            <div style="font-family: Arial, sans-serif; color: #333;">
              <h2>Your Runverse Account Has Been Disabled</h2>
              <p>Dear User,</p>
              <p>We regret to inform you that your account associated with the email address <strong>${email}</strong> has been disabled.</p>
              <p>If you believe this is an error or would like to reactivate your account, please contact our support team for assistance.</p>
              <p>Best regards,<br><strong>The Runverse Team</strong></p>
            </div>
            `,
          };
          await transporter.sendMail(mailOptions);
          console.log(`Disabled account email sent to ${email}`);
        } catch (mailError) {
          console.error('Error sending disabled account email:', mailError.message);
          // Log the error but continue to send the API response
        }
        return res.status(403).json({
          error: 'Your account has been disabled. Please contact support.',
          code: 'USER_DISABLED'
        });
      case 'TOO_MANY_ATTEMPTS_TRY_LATER':
        return res.status(429).json({
          error: 'Too many failed login attempts. Please try again later.',
          code: 'TOO_MANY_ATTEMPTS_TRY_LATER'
        });
      case 'INVALID_EMAIL':
        return res.status(400).json({
          error: 'Invalid email format.',
          code: 'INVALID_EMAIL'
        });
      default:
        return res.status(401).json({
          error: firebaseErrorCode || 'An unexpected error occurred during login. Please try again.',
          code: firebaseErrorCode || 'UNEXPECTED_ERROR'
        });
    }
  }
}

export const oauthLogin = async (req, res) => {
  const { idToken, provider } = req.body;

  if (!idToken || !provider) {
    return res.status(400).json({ 
      error: "ID Token and provider are required",
      code: "MISSING_CREDENTIALS"
    });
  }

  try {
    // Pick correct token key for Firebase
    const tokenKey = provider === "facebook.com" ? "access_token" : "id_token";

    let response;
    let userData = {};
    let email = '';
    let displayName = '';
    let photoUrl = '';
    let localId = '';

    if (provider === "apple.com") {
      // Apple Sign-In handling
      const decodedToken = jwt.decode(idToken, { complete: true });

      if (!decodedToken) {
        return res.status(401).json({ 
          error: "Invalid Apple ID token. Please try again.",
          code: "INVALID_APPLE_TOKEN"
        });
      }

      // Extract user information from the Apple idToken
      localId = decodedToken.payload.sub;
      email = decodedToken.payload.email;
      displayName = decodedToken.payload.name || '';
      photoUrl = '';

      userData = {
        id: localId,
        email: email,
        name: displayName,
        picture: photoUrl
      };

      response = { 
        data: { 
          idToken: idToken, 
          localId: localId, 
          email: email, 
          displayName: displayName, 
          photoUrl: photoUrl,
          refreshToken: '' // Apple doesn't provide refresh token in this flow
        } 
      };

    } else {
      // For Google and Facebook login
      try {
        response = await axios.post(
          `https://identitytoolkit.googleapis.com/v1/accounts:signInWithIdp?key=${process.env.FB_API_KEY}`,
          {
            postBody: `${tokenKey}=${idToken}&providerId=${provider}`,
            requestUri: req.get("origin") || "http://localhost",
            returnSecureToken: true,
            returnIdpCredential: true,
          }
        );
      } catch (authError) {
        // Handle Firebase Identity Platform errors
        const errorCode = authError.response?.data?.error?.message;
        
        if (errorCode === 'FEDERATED_USER_ID_ALREADY_LINKED') {
          return res.status(409).json({
            error: "This account is already linked to another user. Please try a different sign-in method.",
            code: "ACCOUNT_ALREADY_LINKED"
          });
        }
        
        if (errorCode === 'EMAIL_EXISTS') {
          return res.status(409).json({
            error: "An account with this email already exists. Please use a different sign-in method or reset your password.",
            code: "EMAIL_ALREADY_EXISTS"
          });
        }

        // Re-throw to be caught by outer catch block
        throw authError;
      }
    }

    const {
      idToken: firebaseToken,
      refreshToken,
      localId: responseLocalId,
      email: responseEmail,
      displayName: responseDisplayName,
      photoUrl: responsePhotoUrl,
    } = response.data;

    // Use response data or previously extracted data
    localId = localId || responseLocalId;
    email = email || responseEmail;
    displayName = displayName || responseDisplayName;
    photoUrl = photoUrl || responsePhotoUrl;

    // Validate email exists
    if (!email) {
      return res.status(400).json({
        error: "Email not provided by OAuth provider. Please ensure you've granted email permission.",
        code: "EMAIL_NOT_PROVIDED"
      });
    }

    const db = admin.firestore();
    
    // Check if email is already registered with a different provider
    try {
      const existingUser = await admin.auth().getUserByEmail(email);
      
      // If user exists but with different provider
      if (existingUser.uid !== localId) {
        const existingProviders = existingUser.providerData.map(p => p.providerId);
        const providerNames = {
          'google.com': 'Google',
          'facebook.com': 'Facebook',
          'apple.com': 'Apple',
          'password': 'Email/Password'
        };
        
        const providerList = existingProviders
          .map(p => providerNames[p] || p)
          .join(', ');
        
        return res.status(409).json({
          error: `This email is already registered using ${providerList}. Please sign in with that method instead.`,
          code: "DIFFERENT_SIGNIN_METHOD",
          existingProviders: existingProviders
        });
      }
    } catch (userCheckError) {
      // User doesn't exist yet, which is fine for new registrations
      if (userCheckError.code !== 'auth/user-not-found') {
        console.error('Error checking existing user:', userCheckError);
      }
    }

    const userRef = db.collection("users").doc(localId);
    const userDoc = await userRef.get();

    let wooCustomerId;

    if (!userDoc.exists) {
      // New user — create WooCommerce customer
      const [firstName, ...lastParts] = (displayName || "").trim().split(" ");
      const lastName = lastParts.length ? lastParts.join(" ") : "";

      try {
        wooCustomerId = await createWooCommerceCustomer(
          email,
          firstName,
          lastName,
          email.split("@")[0]
        );
      } catch (wooError) {
        console.error("WooCommerce customer creation failed:", wooError.message);
        // Continue without WooCommerce ID - can be created later
      }

      const newUserData = {
        email,
        name: displayName || email.split('@')[0],
        picture: photoUrl || '',
        status: "inactive",
        paid: false,
        wooCustomerId: wooCustomerId || null,
        type: 'free',
        provider: provider,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
        fcmToken: ''
      };

      // Save user data first
      await userRef.set(newUserData);
      console.log(`User document created for ${localId}`);

      // Create wallet for the new user
      let walletCreated = false;
      try {
        await createWallet(localId);
        walletCreated = true;
        console.log(`✅ Wallet created successfully for user ${localId}`);
      } catch (walletError) {
        console.error('❌ Wallet creation failed:', walletError.message);
        // Don't continue to token allocation if wallet creation fails
      }

      // Allocate registration tokens only if wallet was created successfully
      if (walletCreated) {
        try {
          const result = await allocateTokensToUser(
            localId,
            "registration",
            "Registration reward",
            { provider }
          );
          console.log(`✅ ${result.message}`);
        } catch (tokenError) {
          console.error("❌ Token allocation failed:", tokenError.message);
        }
      } else {
        console.warn(`⚠️ Skipping token allocation for user ${localId} - wallet creation failed`);
      }

      // Send push notification if FCM token is available
      try {
        const userRecord = await admin.auth().getUser(localId);
        const fcmToken = userRecord.customClaims?.fcmToken;
        if (fcmToken) {
          await sendPushNotification(
            fcmToken,
            "Welcome to Runverse!",
            "Your account has been created successfully. A store account has also been created for you."
          );
        }
      } catch (pushError) {
        console.error('Push notification error:', pushError.message);
        // Don't fail registration if push fails
      }

      // Send welcome email
      try {
        const mailOptions = {
          from: `Runverse <${process.env.EMAIL_USER}>`,
          to: email,
          subject: "Welcome to Runverse",
          html: `
            <div style="font-family: Arial, sans-serif; color: #333;">
              <h2>Welcome to Runverse!</h2>
              <p>Thank you for registering at Runverse using ${provider === 'google.com' ? 'Google' : provider === 'facebook.com' ? 'Facebook' : 'Apple'}. We are excited to have you on board.</p>
              <p>As part of your registration, a store account has also been created for you. You can explore exclusive products and offers anytime from the app.</p>
              <br>
              <p>Best regards,<br><strong>The Runverse Team</strong></p>
            </div>
          `,
        };
        await transporter.sendMail(mailOptions);
      } catch (emailError) {
        console.error('Email sending error:', emailError.message);
        // Don't fail registration if email fails
      }

    } else {
      // Existing user — ensure WooCommerce ID
      const existingUserData = userDoc.data();
      wooCustomerId = existingUserData.wooCustomerId;

      // Check if user account is disabled
      if (existingUserData.status === 'disabled') {
        return res.status(403).json({
          error: "Your account has been disabled. Please contact support for assistance.",
          code: "ACCOUNT_DISABLED"
        });
      }

      // Create WooCommerce customer if missing
      if (!wooCustomerId) {
        const [firstName, ...lastParts] = (
          displayName || existingUserData.name || ""
        )
          .trim()
          .split(" ");
        const lastName = lastParts.length ? lastParts.join(" ") : "";

        try {
          wooCustomerId = await createWooCommerceCustomer(
            email,
            firstName,
            lastName,
            email.split("@")[0]
          );
          await userRef.update({ wooCustomerId });
          console.log(`WooCommerce customer created for existing user ${localId}`);
        } catch (wooError) {
          console.error("WooCommerce customer creation failed:", wooError.message);
        }
      }

      // Allocate login tokens for returning users
      try {
        const result = await allocateTokensToUser(
          localId,
          "login",
          "Login reward",
          { provider }
        );
        console.log(result.message);
      } catch (tokenError) {
        console.error("Token allocation failed:", tokenError.message);
      }
    }

    return res.status(200).json({
      message: "OAuth login successful",
      uid: localId,
      idToken: firebaseToken || idToken,
      refreshToken: refreshToken || '',
      wooCustomerId: wooCustomerId || null,
      isNewUser: !userDoc.exists
    });

  } catch (err) {
    console.error("OAuth login error:", err.response?.data || err.message);

    // Handle specific Firebase errors
    const firebaseError = err.response?.data?.error?.message;

    switch (firebaseError) {
      case 'INVALID_IDP_RESPONSE':
        return res.status(401).json({
          error: "Invalid response from OAuth provider. Please try again.",
          code: "INVALID_IDP_RESPONSE"
        });

      case 'USER_DISABLED':
        return res.status(403).json({
          error: "Your account has been disabled. Please contact support.",
          code: "USER_DISABLED"
        });

      case 'OPERATION_NOT_ALLOWED':
        return res.status(403).json({
          error: "This sign-in method is not enabled. Please contact support.",
          code: "SIGNIN_METHOD_DISABLED"
        });

      case 'INVALID_ID_TOKEN':
        return res.status(401).json({
          error: "Invalid or expired token. Please try signing in again.",
          code: "INVALID_TOKEN"
        });

      case 'CREDENTIAL_TOO_OLD_LOGIN_AGAIN':
        return res.status(401).json({
          error: "Your session has expired. Please sign in again.",
          code: "SESSION_EXPIRED"
        });

      case 'TOKEN_EXPIRED':
        return res.status(401).json({
          error: "Token has expired. Please try signing in again.",
          code: "TOKEN_EXPIRED"
        });

      case 'INVALID_PROVIDER_ID':
        return res.status(400).json({
          error: "Invalid OAuth provider. Supported providers: Google, Facebook, Apple.",
          code: "INVALID_PROVIDER"
        });

      default:
        // Generic error for unknown cases
        return res.status(500).json({
          error: "An unexpected error occurred during OAuth login. Please try again.",
          code: firebaseError || "OAUTH_LOGIN_FAILED",
          details: process.env.NODE_ENV === 'development' ? err.message : undefined
        });
    }
  }
};

// OAUTH LOGIN
// export const oauthLogin = async (req, res) => {
//   const { idToken, provider } = req.body;

//   if (!idToken || !provider) {
//     return res.status(400).json({ error: 'ID Token and provider are required' });
//   }

//   try {
//     // Exchange third-party token for Firebase credentials
//     const response = await axios.post(
//       `https://identitytoolkit.googleapis.com/v1/accounts:signInWithIdp?key=${process.env.FB_API_KEY}`,
//       {
//         postBody: `id_token=${idToken}&providerId=${provider}`,
//         requestUri: req.get('origin') || 'http://localhost',
//         returnSecureToken: true,
//         returnIdpCredential: true,
//       }
//     );

//     const { idToken: firebaseToken, refreshToken, localId, email, displayName, photoUrl } = response.data;

//     const db = admin.firestore();
//     const userRef = db.collection('users').doc(localId);
//     const userDoc = await userRef.get();

//     let wooCustomerId;

//     if (!userDoc.exists) {
//       // New user — create WooCommerce customer
//       const [firstName, ...lastParts] = (displayName || '').trim().split(' ');
//       const lastName = lastParts.length ? lastParts.join(' ') : '';

//       try {
//         wooCustomerId = await createWooCommerceCustomer(email, firstName, lastName, email.split('@')[0]);
//       } catch (wooError) {
//         console.error('WooCommerce customer creation failed:', wooError);
//         // Optionally handle error or continue without wooCustomerId
//       }

//       const userData = {
//         email,
//         name: displayName,
//         picture: photoUrl,
//         status: 'inactive',
//         paid: false,
//         wooCustomerId,
//         createdAt: admin.firestore.FieldValue.serverTimestamp(),
//       };

//       try {
//         const result = await allocateTokensToUser(
//           localId,         // User's UID
//           'login',         // Category
//           'Login reward',  // Reason
//           {}               // Metadata (empty for login)
//         );
//         console.log(result.message);
//       } catch (tokenError) {
//         console.error('Token allocation failed:', tokenError);
//         // Optionally handle error or continue
//       }

//       await userRef.set(userData);

//       const fcmToken = userRecord.fcmToken; // You should store this token during the registration process
//     if (fcmToken) {
//       await sendPushNotification(fcmToken, 'Welcome to Runverse!', 'Your account has been created successfully. As part of your registration, a store account has also been created for you. You can visit and access the Runverse store anytime directly from the app to explore exclusive products and offers.');
//     }

//     // Send Email Notification for Registration
//     const mailOptions = {
//       from: process.env.EMAIL_USER,
//       to: email,
//       subject: 'Welcome to Runverse',
//       html: `
//       <div style="font-family: Arial, sans-serif; color: #333;">
//         <h2>Welcome to Runverse!</h2>
//         <p>Thank you for registering at Runverse. We are excited to have you on board.</p>
//         <p>
//         As part of your registration, a store account has also been created for you. 
//         You can visit and access the Runverse store anytime directly from the app to explore exclusive products and offers.
//         </p>
//         <p>
//         If you have any questions or need assistance, feel free to reply to this email.
//         </p>
//         <br>
//         <p>Best regards,<br><strong>The Runverse Team</strong></p>
//       </div>
//       `,
//     };

//     await transporter.sendMail(mailOptions);
//     } else {
//       // Existing user — check if WooCommerce ID exists
//       const userData = userDoc.data();
//       wooCustomerId = userData.wooCustomerId;

//       if (!wooCustomerId) {
//         // Create WooCommerce customer if not exists
//         const [firstName, ...lastParts] = (displayName || userData.name || '').trim().split(' ');
//         const lastName = lastParts.length ? lastParts.join(' ') : '';

//         try {
//           wooCustomerId = await createWooCommerceCustomer(email, firstName, lastName, email.split('@')[0]);
//           await userRef.update({ wooCustomerId });
//         } catch (wooError) {
//           console.error('WooCommerce customer creation failed:', wooError);
//           // Optionally handle error here
//         }

//       }
//     }
    

//     return res.status(200).json({
//       message: 'OAuth login successful',
//       uid: localId,
//       idToken: firebaseToken,
//       refreshToken,
//       wooCustomerId,
//     });
//   } catch (err) {
//     console.error('OAuth login error:', err.response?.data || err.message);
//     return res.status(401).json({
//       error: err.response?.data?.error?.message || 'OAuth login failed',
//     });
//   }
// };

// LOGOUT USER
// const jwt = require('jsonwebtoken'); // Install this package using 'npm install jsonwebtoken'

// export const oauthLogin = async (req, res) => {
//   const { idToken, provider } = req.body;

//   if (!idToken || !provider) {
//     return res.status(400).json({ error: "ID Token and provider are required" });
//   }

//   try {
//     // Pick correct token key for Firebase
//     const tokenKey = provider === "facebook.com" ? "access_token" : "id_token";

//     let response;
//     let userData = {};

//     if (provider === "apple.com") {
//       // Apple Sign-In handling
//       const decodedToken = jwt.decode(idToken, { complete: true });

//       if (!decodedToken) {
//         return res.status(401).json({ error: "Invalid Apple idToken" });
//       }

//       // Extract user information from the Apple idToken
//       userData = {
//         id: decodedToken.payload.sub, // Apple user ID
//         email: decodedToken.payload.email, // Email (if available)
//         name: decodedToken.payload.name || '', // Full name (if available)
//       };
      
//       // Apple may not provide a picture URL, set a default or leave empty
//       userData.picture = ''; 

//       response = { data: { idToken: idToken, localId: userData.id, email: userData.email, displayName: userData.name, photoUrl: userData.picture } };

//     } else {
//       // For Google and Facebook login, we keep the previous flow
//       response = await axios.post(
//         `https://identitytoolkit.googleapis.com/v1/accounts:signInWithIdp?key=${process.env.FB_API_KEY}`,
//         {
//           postBody: `${tokenKey}=${idToken}&providerId=${provider}`,
//           requestUri: req.get("origin") || "http://localhost",
//           returnSecureToken: true,
//           returnIdpCredential: true,
//         }
//       );
//     }

//     const {
//       idToken: firebaseToken,
//       refreshToken,
//       localId,
//       email,
//       displayName,
//       photoUrl,
//     } = response.data;

//     const db = admin.firestore();
//     const userRef = db.collection("users").doc(localId);
//     const userDoc = await userRef.get();

//     let wooCustomerId;

//     if (!userDoc.exists) {
//       // New user — create WooCommerce customer
//       const [firstName, ...lastParts] = (displayName || "").trim().split(" ");
//       const lastName = lastParts.length ? lastParts.join(" ") : "";

//       try {
//         wooCustomerId = await createWooCommerceCustomer(
//           email,
//           firstName,
//           lastName,
//           email.split("@")[0]
//         );
//       } catch (wooError) {
//         console.error("WooCommerce customer creation failed:", wooError);
//       }

//       const userData = {
//         email,
//         name: displayName,
//         picture: photoUrl,
//         status: "inactive",
//         paid: false,
//         wooCustomerId,
//         createdAt: admin.firestore.FieldValue.serverTimestamp(),
//       };

//       try {
//         const result = await allocateTokensToUser(
//           localId,
//           "login",
//           "Login reward",
//           {}
//         );
//         console.log(result.message);
//       } catch (tokenError) {
//         console.error("Token allocation failed:", tokenError);
//       }

//       await userRef.set(userData);

//       // Send FCM push if token exists
//       const userRecord = await admin.auth().getUser(localId);
//       const fcmToken = userRecord.customClaims?.fcmToken;
//       if (fcmToken) {
//         await sendPushNotification(
//           fcmToken,
//           "Welcome to Runverse!",
//           "Your account has been created successfully. A store account has also been created for you."
//         );
//       }

//       // Send Email Notification
//       const mailOptions = {
//         from: process.env.EMAIL_USER,
//         to: email,
//         subject: "Welcome to Runverse",
//         html: `
//           <div style="font-family: Arial, sans-serif; color: #333;">
//             <h2>Welcome to Runverse!</h2>
//             <p>Thank you for registering at Runverse. We are excited to have you on board.</p>
//             <p>As part of your registration, a store account has also been created for you. You can explore exclusive products and offers anytime from the app.</p>
//             <br>
//             <p>Best regards,<br><strong>The Runverse Team</strong></p>
//           </div>
//         `,
//       };
//       await transporter.sendMail(mailOptions);
//     } else {
//       // Existing user — ensure WooCommerce ID
//       const userData = userDoc.data();
//       wooCustomerId = userData.wooCustomerId;

//       if (!wooCustomerId) {
//         const [firstName, ...lastParts] = (
//           displayName || userData.name || ""
//         )
//           .trim()
//           .split(" ");
//         const lastName = lastParts.length ? lastParts.join(" ") : "";

//         try {
//           wooCustomerId = await createWooCommerceCustomer(
//             email,
//             firstName,
//             lastName,
//             email.split("@")[0]
//           );
//           await userRef.update({ wooCustomerId });
//         } catch (wooError) {
//           console.error("WooCommerce customer creation failed:", wooError);
//         }
//       }
//     }

//     return res.status(200).json({
//       message: "OAuth login successful",
//       uid: localId,
//       idToken: firebaseToken,
//       refreshToken,
//       wooCustomerId,
//     });
//   } catch (err) {
//     console.error("OAuth login error:", err.response?.data || err.message);
//     return res.status(401).json({
//       error: err.response?.data?.error?.message || "OAuth login failed",
//     });
//   }
// };

export async function logoutUser(req, res) {
  const { uid } = req.body;

  if (!uid) {
    return res.status(400).json({ error: 'UID is required' });
  }

  try {
    // Revoke all refresh tokens for the specified user
    await admin.auth().revokeRefreshTokens(uid);

    return res.status(200).json({
      message: 'User logged out successfully. Tokens revoked.',
    });
  } catch (error) {
    console.error('Logout error:', error);
    return res.status(500).json({ error: 'Failed to logout user' });
  }
}

// CHANGE PASSWORD
export async function changePassword(req, res) {
  const { uid, newPassword } = req.body;

  if (!uid || !newPassword) {
    return res.status(400).json({ error: 'User ID (uid) and new password are required' });
  }

  try {
    await admin.auth().updateUser(uid, { password: newPassword });

    let fcmToken;
    if (!fcmToken) {
      const db = admin.firestore();
      const userDoc = await db.collection('users').doc(uid).get();
      if (userDoc.exists) {
      fcmToken = userDoc.data().fcmToken || '';
      }
    }
    if (fcmToken) {
      await sendPushNotification(fcmToken, 'Change Successful', 'Your Runverse Password Has Been Changed!');
    }

    // Fetch user email using uid if not provided
    let userEmail = email;
    if (!userEmail && uid) {
      try {
      const userRecord = await admin.auth().getUser(uid);
      userEmail = userRecord.email;
      } catch (fetchErr) {
      console.error('Error fetching user email:', fetchErr);
      // If unable to fetch email, skip sending email
      userEmail = null;
      }
    }

    if (userEmail) {
      const mailOptions = {
      from: process.env.EMAIL_USER,
      to: userEmail,
      subject: 'Your Runverse Password Has Been Changed',
      html: `
      <div style="font-family: Arial, sans-serif; color: #333;">
        <h2>Password Changed Successfully</h2>
        <p>Your password for your Runverse account has been updated.</p>
        <p><strong>Your new password:</strong> <span style="color: #0066cc;">${newPassword}</span></p>
        <p>
        Please keep this password safe and do not share it with anyone.<br>
        If you did not request this change, please contact our support team immediately.
        </p>
        <br>
        <p>Best regards,<br><strong>The Runverse Team</strong></p>
      </div>
      `,
      };

      await transporter.sendMail(mailOptions);
    }

    return res.status(200).json({
      message: 'Password updated successfully',
    });
  } catch (err) {
    console.error('Change password error:', err);
    return res.status(500).json({ error: err.message });
  }

  
}

// FORGOT PASSWORD
export async function forgotPassword(req, res) {
  const { email } = req.body;

  if (!email) {
    console.log("Email not provided in the request");
    return res.status(400).json({ error: "Email is required" });
  }

  try {
    // Check if user with the email exists
    console.log(`Checking if user with email ${email} exists`);
    await admin.auth().getUserByEmail(email);
    console.log(`User with email ${email} found`);
  } catch (error) {
    // If user not found, throw error
    if (error.code === 'auth/user-not-found') {
      console.log(`User with email ${email} does not exist`);
      return res.status(404).json({ error: "User with this email does not exist" });
    }
    // For other errors, throw generic error
    console.error(`Error fetching user by email: ${error.message}`);
    return res.status(500).json({ error: "Internal server error" });
  }

  try {
    // Generate the password reset link
    console.log(`Generating password reset link for ${email}`);
    const resetLink = await admin.auth().generatePasswordResetLink(email);
    console.log(`Password reset link generated: ${resetLink}`);

    // Send the link via email
    const mailOptions = {
      from: `Runverse <${process.env.EMAIL_USER}>`,  // Set sender name
      to: email,
      subject: "Password Reset",
      html: `
      <div style="font-family: Arial, sans-serif; line-height: 1.5; color: #333;">
        <h2 style="color: #0066cc;">Password Reset Request</h2>
        <p>Dear User,</p>
        <p>We received a request to reset your password for your Runverse account. If you made this request, please click the link below to reset your password:</p>
        
        <br>
        
        <p><strong>Password Requirements:</strong></p>
        <ul>
          <li>At least 8 characters long</li>
          <li>Includes at least one uppercase letter</li>
          <li>Includes at least one number</li>
          <li>Includes at least one special character (e.g., !@#$%^&*)</li>
        </ul>

        <br>

        <!-- WARNING in BOLD RED -->
        <p style="color: red; font-weight: bold;">
          WARNING: YOU WON'T BE ABLE TO LOGIN TO THE APP IF YOU DON'T FOLLOW THESE INSTRUCTIONS WHEN RESETTING YOUR PASSWORD.
        </p>

        <br>
        
        <a href="${resetLink}" style="display: inline-block; padding: 10px 20px; color: #fff; background-color: #0066cc; text-decoration: none; border-radius: 5px;">Reset Password</a>
        <p>If you did not request a password reset, please ignore this email. Your account remains secure.</p>
        <p>If the button doesn't work, copy and paste the following link into your browser:</p>
        <p><a href="${resetLink}">${resetLink}</a></p>
        
        <p>Thank you,</p>
        <p><strong>The Runverse Team</strong></p>
        
        <hr style="border: none; height: 1px; background-color: #ddd;">
        <p style="font-size: 0.9em; color: #666;">If you have any questions or need assistance, feel free to reply to this email.</p>
      </div>
      `,
    };

    console.log(`Sending password reset email to ${email}`);
    await transporter.sendMail(mailOptions);
    console.log(`Password reset email sent successfully to ${email}`);

    return res.status(200).json({
      status: 'success', 
      message: "Password reset link sent successfully",
    });
  } catch (err) {
    console.error(`Error during password reset process: ${err.message}`);
    return res.status(500).json({ error: err.message });
  }
}

//GET ALL USERS
export async function getAllUsers(req, res) {
  const db = admin.firestore(); // Moved inside the function
  try {
    const { status, teamId, packageId } = req.query;
    let query = db.collection('users');

    if (status) query = query.where('status', '==', status);
    if (teamId) query = query.where('teamId', '==', teamId);
    if (packageId) query = query.where('packageId', '==', packageId);

    const snapshot = await query.orderBy('createdAt').get();
    const users = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));

    res.status(200).json(users);
  } catch (error) {
    console.error('Error fetching users:', error);
    res.status(500).json({ error: 'Failed to fetch users' });
  }
};

//GET USER BY ID
// export async function getUserById(req, res) {
//   const db = admin.firestore();

//   try {
//     const { uid } = req.params;
//     const userDoc = await db.collection('users').doc(uid).get();

//     if (!userDoc.exists) {
//       return res.status(404).json({ error: 'User not found' });
//     }

//     const userData = userDoc.data();

//     // Fetch package info if packageId exists
//     if (userData.packageId) {
//       const packageDoc = await db.collection('packages').doc(userData.packageId).get();
//       userData.package = packageDoc.exists ? packageDoc.data() : null;
//     }

//     // Fetch team info if teamId or team-id exists
//     const teamId = userData.teamId || userData["team-id"];
//     if (teamId) {
//       const teamDoc = await db.collection('teams').doc(teamId).get();
//       userData.team = teamDoc.exists ? teamDoc.data() : null;
//     }

//     res.status(200).json(userData);
//   } catch (error) {
//     console.error('Error fetching user by ID:', error);
//     res.status(500).json({ error: 'Failed to fetch user' });
//   }
// }

// export async function getUserById(req, res) {
//   const db = admin.firestore();
//   const { saveHistory } = await import('./historyController.js'); // Dynamically import to avoid circular deps

//   try {
//     const { uid } = req.params;
//     const userRef = db.collection('users').doc(uid);
//     const userDoc = await userRef.get();

//     if (!userDoc.exists) {
//       return res.status(404).json({ error: 'User not found' });
//     }

//     const userData = userDoc.data();

//     // Ensure type field exists
//     // Ensure type field exists and set to 'premium' if eventId exists
//     if (!userData.type) {
//       if (userData.eventId) {
//       userData.type = 'premium';
//       await userRef.update({ type: 'premium' });
//       } else {
//       userData.type = 'free';
//       await userRef.update({ type: 'free' });
//       }
//     }

//     // Premium user event check
//     if (userData.type === 'premium' && userData.eventId) {
//       const eventDoc = await db.collection('events').doc(userData.eventId).get();
//       if (eventDoc.exists) {
//         const eventData = eventDoc.data();
//         const now = new Date();
//         const eventEnd = eventData.endDate ? new Date(eventData.endDate) : null;
//         if (eventEnd && now > eventEnd) {
//           // Set user to free
//           userData.type = 'free';
//           await userRef.update({ type: 'free' });
//           // Save user history
//           await saveHistory(uid);
//         }
//       }
//     }

//     // Fetch package info
//     if (userData.packageId) {
//       const packageDoc = await db.collection('packages').doc(userData.packageId).get();
//       userData.package = packageDoc.exists ? packageDoc.data() : null;
//     }

//     // Fetch team info
//     const teamId = userData.teamId || userData["team-id"];
//     if (teamId) {
//       const teamDoc = await db.collection('teams').doc(teamId).get();
//       userData.team = teamDoc.exists ? teamDoc.data() : null;
//     }

//     // Fetch and aggregate user history stats
//     const historyRef = db.collection('userHistory').doc(uid).collection('history');
//     const snapshot = await historyRef.get();

//     const previousStats = {
//       distance: 0,
//       duration: 0,
//       calories: 0,
//       steps: 0
//     };

//     snapshot.forEach(doc => {
//       const stats = doc.data().stats || {};
//       previousStats.distance += stats.distance || 0;
//       previousStats.duration += stats.duration || 0;
//       previousStats.calories += stats.calories || 0;
//       previousStats.steps += stats.steps || 0;
//     });

//     // Round distance to 2 decimal places
//     previousStats.distance = Number(previousStats.distance.toFixed(2));

//     userData.previousStats = previousStats;

//     // Token allocation logic for all thresholds
//     if (previousStats.distance > 0) {
//       const configSnap = await db.collection('blockchain_config').doc('token_settings').get();
//       const config = configSnap.exists ? configSnap.data() : {};
//       const distanceConfig = config.distanceTokens || {};

//       const sortedThresholds = Object.keys(distanceConfig)
//         .map(Number)
//         .sort((a, b) => a - b);

//       const alreadyAllocated = userData.distanceTokensAllocated || {}; // track per threshold

//       for (let i = 0; i < sortedThresholds.length; i++) {
//         const threshold = sortedThresholds[i];
//         const tokenInfo = distanceConfig[threshold];

//         if (
//           previousStats.distance >= threshold &&
//           tokenInfo?.status === 'active' &&
//           !alreadyAllocated[threshold]
//         ) {
//           // Allocate tokens for this threshold
//           await allocateTokensToUser(
//             uid,
//             'runDistance',
//             `Reward for crossing ${threshold} km`,
//             { distance: threshold }
//           );

//           // Update allocation record
//           alreadyAllocated[threshold] = true;
//         }
//       }

//       // Save updated token allocation record
//       await userRef.update({ distanceTokensAllocated: alreadyAllocated });
//       userData.distanceTokensAllocated = alreadyAllocated;
//     }

//     res.status(200).json(userData);
//   } catch (error) {
//     console.error('Error fetching user by ID:', error);
//     res.status(500).json({ error: 'Failed to fetch user' });
//   }
// }

export async function getUserById(req, res) {
  const db = admin.firestore();
  const { saveHistory } = await import('./historyController.js');

  try {
    const { uid } = req.params;
    const userRef = db.collection('users').doc(uid);
    const userDoc = await userRef.get();

    if (!userDoc.exists) {
      return res.status(404).json({ error: 'User not found' });
    }

    const userData = userDoc.data();

    // Set default user type based on event
    if (!userData.type) {
      if (userData.eventId) {
        userData.type = 'premium';
        await userRef.update({ type: 'premium' });
      } else {
        userData.type = 'free';
        await userRef.update({ type: 'free' });
      }
    }

    // Check if event has expired
    if (userData.type === 'premium' && userData.eventId) {
      const eventData = await Event.findOne({ id: userData.eventId });
      if (eventData) {
        const now = new Date();
        const eventEnd = eventData.endDate;
        if (eventEnd && now > eventEnd) {
          userData.type = 'free';
          await userRef.update({ type: 'free' });
          await saveHistory(uid);
        }
      }
    }

    // Fetch package from MongoDB
    if (userData.packageId) {
      const packageDoc = await Package.findOne({ id: userData.packageId });
      userData.package = packageDoc || null;
    }

    // Fetch team from Firestore
    const teamId = userData.teamId || userData['team-id'];
    if (teamId) {
      const teamDoc = await db.collection('teams').doc(teamId).get();
      userData.team = teamDoc.exists ? teamDoc.data() : null;
    }

    // Aggregate history stats from MongoDB
    const historyDocs = await UserHistory.find({ uid });

    const previousStats = {
      distance: 0,
      duration: 0,
      calories: 0,
      steps: 0
    };

    for (const doc of historyDocs) {
      const stats = doc.stats || {};
      previousStats.distance += stats.distance || 0;
      previousStats.duration += stats.duration || 0;
      previousStats.calories += stats.calories || 0;
      previousStats.steps += stats.steps || 0;
    }

    previousStats.distance = Number(previousStats.distance.toFixed(2));
    userData.previousStats = previousStats;

    // Token allocation logic
    if (previousStats.distance > 0) {
      const config = await BlockchainSetting.findOne();
      const distanceConfig = config?.distanceTokens || {};

      const sortedThresholds = [...distanceConfig.keys()]
        .map(Number)
        .sort((a, b) => a - b);

      const alreadyAllocated = userData.distanceTokensAllocated || {};

      for (const threshold of sortedThresholds) {
        const tokenInfo = distanceConfig.get(threshold.toString());
        if (
          previousStats.distance >= threshold &&
          tokenInfo?.tokens &&
          config.distanceStatus === 'active' &&
          !alreadyAllocated[threshold]
        ) {
          await allocateTokensToUser(
            uid,
            'runDistance',
            `Reward for crossing ${threshold} km`,
            { distance: threshold }
          );

          alreadyAllocated[threshold] = true;
        }
      }

      await userRef.update({ distanceTokensAllocated: alreadyAllocated });
      userData.distanceTokensAllocated = alreadyAllocated;
    }

    res.status(200).json(userData);
  } catch (error) {
    console.error('Error fetching user by ID:', error);
    res.status(500).json({ error: 'Failed to fetch user' });
  }
}

// DELETE USER
export async function deleteUser(req, res) {
  const db = admin.firestore(); // Moved inside the function
  try {
    const { uid } = req.params;

    await admin.auth().deleteUser(uid);
    await db.collection('users').doc(uid).delete();

    res.status(200).json({ message: 'User deleted successfully' });
  } catch (error) {
    console.error('Error deleting user:', error);
    res.status(500).json({ error: 'Failed to delete user' });
  }
}

// UPDATE USER
export async function updateUser(req, res) {
  const db = admin.firestore(); // Firestore instance

  try {
    const { uid } = req.params;
    const userData = req.body || {};

    console.log('Uploaded file:', req.file);
    if (req.file) {
      const imageUrl = await uploadToWordPress(req.file);
      userData.picture = imageUrl;
      console.log('Image uploaded successfully:', imageUrl);
    }

    // Handle Firebase Auth status update
    if (userData.status) {
      try {
        const disableUser = ['inactive', 'disabled'].includes(userData.status);
        await admin.auth().updateUser(uid, { disabled: disableUser });
        console.log(`Firebase Auth user ${uid} status updated to disabled: ${disableUser}`);
      } catch (authUpdateError) {
        console.error(`Error updating Firebase Auth user status for ${uid}:`, authUpdateError.message);
      }
    }

    // Auto-set status to 'active' if gender/weight/height are present
    if (userData.gender || userData.weight || userData.height) {
      userData.status = 'active';
    }

    // If mapId is provided, fetch and serialize the map
    if (userData.mapId) {
      const map = await Map.findOne({ _id: userData.mapId }).lean();
      if (!map) {
        return res.status(404).json({ message: 'Map not found' });
      }

      // Serialize the map to remove ObjectId and unsupported fields
      userData.map = {
        id: map._id.toString(),
        name: map.name,
        img: map.img,
        area_type: map.area_type,
        eventId: map.eventId?.toString?.() || map.eventId,
        routes: map.routes || [],
        coordinates: map.coordinates || [],
        created_at: map.created_at?._seconds
          ? map.created_at // Firestore-ready timestamp
          : admin.firestore.Timestamp.fromDate(new Date(map.created_at)),
      };
    }

    console.log('Updating user data:', userData);
    await db.collection('users').doc(uid).update(userData);

    res.status(200).json({ message: 'User updated successfully' });
  } catch (error) {
    console.error('Error updating user:', error);
    res.status(500).json({ error: 'Failed to update user' });
  }
}

// GET USER TEAM
export async function getUserTeam(req, res) {
  const db = admin.firestore(); // Moved inside the function
  try {
    const { uid } = req.params;
    const userDoc = await db.collection('users').doc(uid).get();

    if (!userDoc.exists) {
      return res.status(404).json({ error: 'User not found' });
    }

    const { teamId } = userDoc.data();
    const teamDoc = await db.collection('teams').doc(teamId).get();

    if (!teamDoc.exists) {
      return res.status(404).json({ error: 'Team not found' });
    }

    res.status(200).json(teamDoc.data());
  } catch (error) {
    console.error('Error fetching user team:', error);
    res.status(500).json({ error: 'Failed to fetch user team' });
  }
}

// export async function addAchievements(req, res) {
//   const { uid } = req.params;
//   const { badgeId, rewardId, spinnerId } = req.body;

//   // If all are missing or null/undefined/empty, return error
//   if (!badgeId && !rewardId && !spinnerId) {
//     return res.status(400).json({ error: 'At least one of Badge ID, Reward ID, or Spinner ID is required' });
//   }

//   try {
//     const db = admin.firestore();  // Firestore instance inside the function
//     const userRef = db.collection('users').doc(uid);
//     const userDoc = await userRef.get();

//     if (!userDoc.exists) {
//       return res.status(404).json({ error: 'User not found' });
//     }

//     const userData = userDoc.data();
//     const updates = {};

//     // Helper function to check if a document exists in a collection
//     async function checkIfExists(collection, docId) {
//       if (!docId) return false;
//       const docRef = db.collection(collection).doc(docId);
//       const docSnapshot = await docRef.get();
//       return docSnapshot.exists;
//     }

//     let added = false;

//     // Handle badge
//     if (badgeId) {
//       const badgeExists = await checkIfExists('badges', badgeId);
//       if (!badgeExists) {
//         return res.status(400).json({ error: 'Invalid badge ID' });
//       }
//       const badges = userData.badges || [];
//       if (badges.includes(badgeId)) {
//         return res.status(400).json({ error: 'Badge already added to the user' });
//       }
//       // Allocate tokens for the badge
//       await allocateTokensToUser(uid, 'badges', 'Badge earned', { badgeId });  // Allocate tokens for the badge
//       updates.badges = admin.firestore.FieldValue.arrayUnion(badgeId);
//       added = true;
//     }

//     // Handle reward
//     if (rewardId) {
//       const rewardExists = await checkIfExists('rewards', rewardId);
//       if (!rewardExists) {
//         return res.status(400).json({ error: 'Invalid reward ID' });
//       }
//       const rewards = userData.rewards || [];
//       if (rewards.includes(rewardId)) {
//         return res.status(400).json({ error: 'Reward already added to the user' });
//       }
//       await allocateTokensToUser(uid, 'rewards', 'Reward earned', { rewardId });
//       updates.rewards = admin.firestore.FieldValue.arrayUnion(rewardId);
//       added = true;
//     }

//     // Handle spinner
//     if (spinnerId) {
//       const spinnerExists = await checkIfExists('spinners', spinnerId);
//       if (!spinnerExists) {
//         return res.status(400).json({ error: 'Invalid spinner ID' });
//       }
//       const spinners = userData.spinners || [];
//       if (spinners.includes(spinnerId)) {
//         return res.status(400).json({ error: 'Spinner already added to the user' });
//       }
//       updates.spinners = admin.firestore.FieldValue.arrayUnion(spinnerId);
//       added = true;
//     }

//     if (!added) {
//       return res.status(400).json({ error: 'No valid badge, reward, or spinner to add' });
//     }

//     // Initialize completedMilestones to 0 if it doesn't exist
//     if (!userData.completedMilestones) {
//       updates.completedMilestones = 1;  // Start with 1 if it's the first milestone
//     } else {
//       updates.completedMilestones = admin.firestore.FieldValue.increment(1);
//     }

//     await userRef.update(updates);

//     res.status(200).json({ message: 'Badge, reward, and/or spinner added successfully' });
//   } catch (error) {
//     console.error('Error adding badge, reward, or spinner to user:', error);
//     res.status(500).json({ error: 'Failed to add badge, reward, or spinner to user' });
//   }
// }

export async function addAchievements(req, res) {
  const { uid } = req.params;
  const { badgeId, rewardId, spinnerId } = req.body;

  if (!badgeId && !rewardId && !spinnerId) {
    return res.status(400).json({
      error: 'At least one of Badge ID, Reward ID, or Spinner ID is required'
    });
  }

  try {
    const db = admin.firestore();
    const userRef = db.collection('users').doc(uid);
    const userDoc = await userRef.get();

    if (!userDoc.exists) {
      return res.status(404).json({ error: 'User not found' });
    }

    const userData = userDoc.data();
    const updates = {};
    let added = false;

    // BADGE: MongoDB check
    if (badgeId) {
      const badgeExists = await Badge.exists({ id: badgeId });
      if (!badgeExists) {
        return res.status(400).json({ error: 'Invalid badge ID' });
      }
      const badges = userData.badges || [];
      if (badges.includes(badgeId)) {
        return res.status(400).json({ error: 'Badge already added to the user' });
      }
      await allocateTokensToUser(uid, 'badges', 'Badge earned', { badgeId });
      updates.badges = admin.firestore.FieldValue.arrayUnion(badgeId);
      added = true;
    }

    // REWARD: MongoDB check
    if (rewardId) {
      const rewardExists = await Reward.exists({ id: rewardId });
      if (!rewardExists) {
        return res.status(400).json({ error: 'Invalid reward ID' });
      }
      const rewards = userData.rewards || [];
      if (rewards.includes(rewardId)) {
        return res.status(400).json({ error: 'Reward already added to the user' });
      }
      await allocateTokensToUser(uid, 'rewards', 'Reward earned', { rewardId });
      updates.rewards = admin.firestore.FieldValue.arrayUnion(rewardId);
      added = true;
    }

    // SPINNER: MongoDB check
    if (spinnerId) {
      const spinnerExists = await Spinner.exists({ id: spinnerId });
      if (!spinnerExists) {
        return res.status(400).json({ error: 'Invalid spinner ID' });
      }
      const spinners = userData.spinners || [];
      if (spinners.includes(spinnerId)) {
        return res.status(400).json({ error: 'Spinner already added to the user' });
      }
      updates.spinners = admin.firestore.FieldValue.arrayUnion(spinnerId);
      added = true;
    }

    if (!added) {
      return res.status(400).json({ error: 'No valid badge, reward, or spinner to add' });
    }

    // Increment milestones
    if (!userData.completedMilestones) {
      updates.completedMilestones = 1;
    } else {
      updates.completedMilestones = admin.firestore.FieldValue.increment(1);
    }

    await userRef.update(updates);

    res.status(200).json({
      message: 'Badge, reward, and/or spinner added successfully'
    });
  } catch (error) {
    console.error('Error adding badge, reward, or spinner to user:', error);
    res.status(500).json({
      error: 'Failed to add badge, reward, or spinner to user'
    });
  }
}

// export async function scanQRAndClaimReward(req, res) {
//   const { uid } = req.params;
//   const { unique_id, reward_id } = req.body;

//   if (!unique_id || !reward_id) {
//     return res.status(400).json({ error: 'Both unique_id and reward_id are required' });
//   }

//   try {
//     const db = admin.firestore();
//     const userRef = db.collection('users').doc(uid);
//     const userDoc = await userRef.get();

//     if (!userDoc.exists) {
//       return res.status(404).json({ error: 'User not found' });
//     }

//     const userData = userDoc.data();
//     const updates = {};
//     let added = false;

//     // Helper to check if a document exists
//     async function checkIfExists(collection, docId) {
//       if (!docId) return false;
//       const docRef = db.collection(collection).doc(docId);
//       const docSnap = await docRef.get();
//       return docSnap.exists;
//     }

//     const rewardExists = await checkIfExists('rewards', reward_id);
//     if (!rewardExists) {
//       return res.status(400).json({ error: 'Invalid reward ID' });
//     }

//     const claimedQrMilestones = userData.claimedQrMilestones || [];
//     if (claimedQrMilestones.includes(unique_id)) {
//       return res.status(400).json({ error: 'QR code already claimed by the user' });
//     }

//     const rewards = userData.rewards || [];
//     if (rewards.includes(reward_id)) {
//       return res.status(400).json({ error: 'Reward already added to the user' });
//     }

//     // Allocate tokens and update user
//     await allocateTokensToUser(uid, 'rewards', 'QR reward earned', { rewardId: reward_id });

//     updates.claimedQrMilestones = admin.firestore.FieldValue.arrayUnion(unique_id);
//     updates.rewards = admin.firestore.FieldValue.arrayUnion(reward_id);
//     added = true;

//     if (!userData.completedMilestones) {
//       updates.completedMilestones = 1;
//     } else {
//       updates.completedMilestones = admin.firestore.FieldValue.increment(1);
//     }

//     await userRef.update(updates);

//     res.status(200).json({ message: 'QR reward claimed successfully' });
//   } catch (error) {
//     console.error('Error claiming QR reward:', error);
//     res.status(500).json({ error: 'Failed to claim QR reward' });
//   }
// }

// GET USER BADGES AND REWARDS

// export async function scanQRAndClaimReward(req, res) {
//   const { uid } = req.params;
//   const { unique_id, reward_id } = req.body;

//   if (!unique_id || !reward_id) {
//     return res.status(400).json({ error: 'Both unique_id and reward_id are required' });
//   }

//   try {
//     const db = admin.firestore();
//     const userRef = db.collection('users').doc(uid);
//     const userDoc = await userRef.get();

//     if (!userDoc.exists) {
//       return res.status(404).json({ error: 'User not found' });
//     }

//     const userData = userDoc.data();
//     const updates = {};
//     let added = false;

//     // Check reward exists in MongoDB
//     const rewardExists = await Reward.exists({ id: reward_id });
//     if (!rewardExists) {
//       return res.status(400).json({ error: 'Invalid reward ID' });
//     }

//     const claimedQrMilestones = userData.claimedQrMilestones || [];
//     if (claimedQrMilestones.includes(unique_id)) {
//       return res.status(400).json({ error: 'QR code already claimed by the user' });
//     }

//     const rewards = userData.rewards || [];
//     if (rewards.includes(reward_id)) {
//       return res.status(400).json({ error: 'Reward already added to the user' });
//     }

//     // Allocate tokens and prepare Firestore updates
//     await allocateTokensToUser(uid, 'rewards', 'QR reward earned', { rewardId: reward_id });

//     updates.claimedQrMilestones = admin.firestore.FieldValue.arrayUnion(unique_id);
//     updates.rewards = admin.firestore.FieldValue.arrayUnion(reward_id);
//     added = true;

//     updates.completedMilestones = userData.completedMilestones
//       ? admin.firestore.FieldValue.increment(1)
//       : 1;

//     await userRef.update(updates);

//     res.status(200).json({ message: 'QR reward claimed successfully' });
//   } catch (error) {
//     console.error('Error claiming QR reward:', error);
//     res.status(500).json({ error: 'Failed to claim QR reward' });
//   }
// }

export async function scanQRAndClaimReward(req, res) {
  const { uid } = req.params;
  const { unique_id, reward_id } = req.body;

  if (!unique_id || !reward_id) {
    return res.status(400).json({ error: 'Both unique_id and reward_id are required' });
  }

  // unique_id format: "<achievementId>_qr_<something...>"
  const achievementId = String(unique_id).split('_')[0];
  if (!achievementId) {
    return res.status(400).json({ error: 'Invalid unique_id format' });
  }

  try {
    const db = admin.firestore();
    const userRef = db.collection('users').doc(uid);

    // 1) Load user (Firestore) → need pkg_id
    const userDoc = await userRef.get();
    if (!userDoc.exists) {
      return res.status(404).json({ error: 'User not found' });
    }
    const userData = userDoc.data() || {};
    const userPkgId = userData.pkg_id || userData.pkgId || userData.packageId; // try common keys
    if (!userPkgId) {
      return res.status(400).json({ error: 'User package id (pkg_id) is missing' });
    }

    // 2) Validate reward exists (Mongo)
    const rewardExists = await Reward.exists({ id: reward_id });
    if (!rewardExists) {
      return res.status(400).json({ error: 'Invalid reward ID' });
    }

    // 3) Validate achievement and package match (Mongo)
    //    Adjust field names if your Achievement schema differs
    const achievement = await Achievement.findById(achievementId).select('pkg_id');
    if (!achievement) {
      return res.status(400).json({ error: 'Invalid achievement ID extracted from unique_id' });
    }
    const achievementPkgId = achievement.pkg_id

    if (!achievementPkgId) {
      return res.status(400).json({ error: 'Achievement is missing pkg_id' });
    }

    if (String(achievementPkgId) !== String(userPkgId)) {
      return res.status(403).json({
        error: 'Package mismatch: this QR belongs to a different package than the user',
      });
    }

    // 4) Do everything atomically in a Firestore transaction
    let newCurrentCompletedQrMilestones = null;

    const didUpdate = await db.runTransaction(async (t) => {
      const snap = await t.get(userRef);
      if (!snap.exists) throw new Error('USER_NOT_FOUND');

      const data = snap.data() || {};
      const claimedQrMilestones = data.claimedQrMilestones || [];
      const rewards = data.rewards || [];

      // Duplicate checks (prevent double-claim/race conditions)
      if (claimedQrMilestones.includes(unique_id)) {
        throw new Error('QR_ALREADY_CLAIMED');
      }
      // if (rewards.includes(reward_id)) {
      //   throw new Error('REWARD_ALREADY_ADDED');
      // }

      // Apply atomic updates
      t.update(userRef, {
        claimedQrMilestones: admin.firestore.FieldValue.arrayUnion(unique_id),
        rewards: admin.firestore.FieldValue.arrayUnion(reward_id),
        completedMilestones: admin.firestore.FieldValue.increment(1),
        currentCompletedQrMilestones: admin.firestore.FieldValue.increment(1),
      });

      // Compute the new value to return
      const current = Number(data.currentCompletedQrMilestones || 0);
      newCurrentCompletedQrMilestones = current + 1;

      return true;
    });

    // 5) Only allocate tokens after a successful transaction
    if (didUpdate) {
      await allocateTokensToUser(uid, 'rewards', 'QR reward earned', {
        rewardId: reward_id,
        achievementId,
      });
    }

    return res.status(200).json({
      message: 'QR reward claimed successfully',
      currentCompletedQrMilestones: newCurrentCompletedQrMilestones,
    });
  } catch (error) {
    console.error('Error claiming QR reward:', error);

    if (error.message === 'QR_ALREADY_CLAIMED') {
      return res.status(400).json({ error: 'QR code already claimed by the user' });
    }
    if (error.message === 'REWARD_ALREADY_ADDED') {
      return res.status(400).json({ error: 'Reward already added to the user' });
    }
    if (error.message === 'USER_NOT_FOUND') {
      return res.status(404).json({ error: 'User not found' });
    }

    return res.status(500).json({ error: 'Failed to claim QR reward' });
  }
}

// export async function getAchievements(req, res) {
//   const db = admin.firestore();
//   const { uid } = req.params;

//   try {
//     // Fetch user data from Firestore
//     const userDoc = await db.collection('users').doc(uid).get();

//     if (!userDoc.exists) {
//       return res.status(404).json({ error: 'User not found' });
//     }

//     const userData = userDoc.data();

//     // Fetch badges information
//     const badges = [];
//     if (userData.badges && userData.badges.length > 0) {
//       for (let badgeId of userData.badges) {
//         const badgeDoc = await db.collection('badges').doc(badgeId).get();
//         if (badgeDoc.exists) {
//           badges.push({ id: badgeDoc.id, ...badgeDoc.data() }); // Add id here
//         }
//       }
//     }

//     // Fetch rewards information
//     const rewards = [];
//     if (userData.rewards && userData.rewards.length > 0) {
//       for (let rewardId of userData.rewards) {
//         const rewardDoc = await db.collection('rewards').doc(rewardId).get();
//         if (rewardDoc.exists) {
//           rewards.push({ id: rewardDoc.id, ...rewardDoc.data() }); // Add id here
//         }
//       }
//     }

//     // Fetch spinners information
//     const spinners = [];
//     if (userData.spinners && userData.spinners.length > 0) {
//       for (let spinnerId of userData.spinners) {
//         const spinnerDoc = await db.collection('spinners').doc(spinnerId).get();
//         if (spinnerDoc.exists) {
//           spinners.push({ id: spinnerDoc.id, ...spinnerDoc.data() }); // Add id here
//         }
//       }
//     }

//     return res.status(200).json({
//       badges,
//       rewards,
//       spinners,
//     });
//   } catch (error) {
//     console.error('Error fetching user badges, rewards, and spinners:', error);
//     return res.status(500).json({ error: 'Failed to fetch user badges, rewards, and spinners' });
//   }
// }

// DISABLE (SOFT DELETE) USER PROFILE

export async function getAchievements(req, res) {
  const db = admin.firestore();
  const { uid } = req.params;

  try {
    // Fetch user data from Firestore
    const userDoc = await db.collection('users').doc(uid).get();
    if (!userDoc.exists) {
      return res.status(404).json({ error: 'User not found' });
    }

    const userData = userDoc.data();

    // Fetch badges from MongoDB
    const badges = [];
    if (Array.isArray(userData.badges) && userData.badges.length > 0) {
      const badgeDocs = await Badge.find({ id: { $in: userData.badges } });
      for (const doc of badgeDocs) {
        badges.push({ id: doc.id, ...doc.toObject() });
      }
    }

    // Fetch rewards from MongoDB
    const rewards = [];
    if (Array.isArray(userData.rewards) && userData.rewards.length > 0) {
      const rewardDocs = await Reward.find({ id: { $in: userData.rewards } });
      for (const doc of rewardDocs) {
        rewards.push({ id: doc.id, ...doc.toObject() });
      }
    }

    // Fetch spinners from MongoDB
    const spinners = [];
    if (Array.isArray(userData.spinners) && userData.spinners.length > 0) {
      const spinnerDocs = await Spinner.find({ id: { $in: userData.spinners } });
      for (const doc of spinnerDocs) {
        spinners.push({ id: doc.id, ...doc.toObject() });
      }
    }

    return res.status(200).json({ badges, rewards, spinners });
  } catch (error) {
    console.error('Error fetching user achievements:', error);
    return res.status(500).json({ error: 'Failed to fetch user achievements' });
  }
}

export async function disableUserProfile(req, res) {
  const db = admin.firestore();
  const { uid } = req.params;

  if (!uid) {
    return res.status(400).json({ error: 'UID is required.' });
  }

  try {
    // 1. Disable user in Firebase Auth
    await admin.auth().updateUser(uid, { disabled: true });
    console.log(`User ${uid} disabled in Firebase Auth.`);

    // 2. Update user's status in Firestore
    await db.collection('users').doc(uid).update({ status: 'disabled' });
    console.log(`User ${uid} marked disabled in Firestore.`);

    // Send response immediately (no waiting for email)
    res.status(200).json({ message: 'User disabled successfully.' });

    // 3. Asynchronous email sending
    (async () => {
      try {
        const userRecord = await admin.auth().getUser(uid);
        if (userRecord.email) {
          const mailOptions = {
            from: process.env.EMAIL_USER,
            to: userRecord.email,
            subject: 'Your Runverse Account Has Been Disabled',
            html: `
              <div style="font-family: Arial, sans-serif; color: #333;">
                <h2>Account Disabled</h2>
                <p>Dear User,</p>
                <p>
                  This is to confirm that your Runverse account has been disabled as per your request.
                </p>
                <p>
                  Your data is preserved, but you will not be able to log in. If you wish to reactivate your account, please contact support.
                </p>
                <p>
                  If you have any questions or believe this was a mistake, please contact our support team.
                </p>
                <br>
                <p>Best regards,<br><strong>The Runverse Team</strong></p>
              </div>
            `,
          };
          await transporter.sendMail(mailOptions);
          console.log(`Confirmation email sent to ${userRecord.email}`);
        }
      } catch (emailError) {
        console.warn(`Email sending error for user ${uid}:`, emailError);
      }
    })();

  } catch (error) {
    console.error(`Error disabling user ${uid}:`, error);

    if (error.code === 'auth/user-not-found') {
      return res.status(404).json({ error: 'User not found', details: error.message });
    }

    return res.status(500).json({ error: 'Failed to disable user', details: error.message });
  }
}

// SEND TEST PUSH NOTIFICATION TO USER BY UID
// export async function sendTestNotification(req, res) {
//   const { uid, message, link } = req.body;

//   if (!uid) {
//     return res.status(400).json({ error: 'User ID (uid) is required' });
//   }

//   if (!message) {
//     return res.status(400).json({ error: 'Message is required' });
//   }

//   try {
//     const db = admin.firestore();
//     const userDoc = await db.collection('users').doc(uid).get();

//     if (!userDoc.exists) {
//       return res.status(404).json({ error: 'User not found' });
//     }

//     const userData = userDoc.data();
//     const fcmToken = userData.fcmToken;

//     if (!fcmToken) {
//       return res.status(400).json({ error: 'FCM token not found for user' });
//     }

//     await sendPushNotification(
//       fcmToken,
//       'Runverse Test Notification 🚀',
//       message,
//       link
//     );

//     return res.status(200).json({ message: 'Test notification sent successfully' });
//   } catch (error) {
//     console.error('Error sending test notification:', error);
//     return res.status(500).json({ error: 'Failed to send test notification' });
//   }
// }

export async function sendTestNotification(req, res) {
  const { fcmToken, message, link } = req.body;

  if (!fcmToken) {
    return res.status(400).json({ error: 'FCM token is required' });
  }

  if (!message) {
    return res.status(400).json({ error: 'Message is required' });
  }

  try {
    await sendPushNotification(
      fcmToken,
      'Runverse Test Notification 🚀',
      message,
      link
    );

    return res
      .status(200)
      .json({ message: 'Test notification sent successfully' });
  } catch (error) {
    console.error('Error sending test notification:', error);
    return res.status(500).json({ error: 'Failed to send test notification' });
  }
}

// export async function sendTestNotificationToAll(req, res) {
//   const { message } = req.body;

//   if (!message) {
//     return res.status(400).json({ error: 'Message is required' });
//   }

//   try {
//     const db = admin.firestore();
//     const usersSnapshot = await db.collection('users').get();

//     if (usersSnapshot.empty) {
//       return res.status(404).json({ error: 'No users found' });
//     }

//     // const promises = [];

//     // usersSnapshot.forEach(doc => {
//     //   const user = doc.data();
//     //   const fcmToken = user.fcmToken;

//     //   if (fcmToken) {
//     //     const promise = sendPushNotification(
//     //       fcmToken,
//     //       'Runverse Broadcast 🚀',
//     //       message
//     //     ).catch(err => {
//     //       console.error(`❌ Failed for UID: ${doc.id}`, err.message);
//     //     });

//     //     promises.push(promise);
//     //   }
//     // });

//     // const usersSnapshot = await db.collection('users').get();  // Fetch all users from Firestore
//         const userTokens = usersSnapshot.docs.map(doc => doc.data().fcmToken).filter(token => token); // Get all valid FCM tokens
    
//         if (userTokens.length > 0) {
//           const message = {
//             notification: {
//               title: `New Event: `,
//               body: 'Join the event to get new and exciting prizes!',
//             },
//             tokens: userTokens, // Send notification to all users
//           };
    
//           // Send push notification to all users
//           try {
//             await admin.messaging().sendMulticast(message);
//             console.log('Notification sent successfully');
//           } catch (error) {
//             console.error('Failed to send notifications:', error);
//           }
//         }

//     // await Promise.all(promises);

//     return res.status(200).json({ message: 'Notifications sent to all users with FCM tokens' });
//   } catch (error) {
//     console.error('Error sending notifications to all users:', error);
//     return res.status(500).json({ error: 'Failed to send notifications to all users' });
//   }
// }

// import admin from 'firebase-admin';import { sendPushNotification } from '../utils/notifications.js'; // You can also use this helper function

export async function sendTestNotificationToAll(req, res) {
  const { message } = req.body;

  if (!message) {
    return res.status(400).json({ error: 'Message is required' });
  }

  try {
    const db = admin.firestore();
    const usersSnapshot = await db.collection('users').get();

    if (usersSnapshot.empty) {
      return res.status(404).json({ error: 'No users found' });
    }

    // Get all valid FCM tokens
    const userTokens = usersSnapshot.docs
      .map(doc => doc.data().fcmToken)
      .filter(token => token); // Filter out invalid tokens

    if (userTokens.length > 0) {
      const notificationMessage = {
        notification: {
          title: 'Runverse Broadcast 🚀', // You can add the dynamic title here
          body: message, // Use the message from the request body
        },
        tokens: userTokens, // Send notification to all users
      };

      sendPushNotificationToMultipleDevices(userTokens, 'New Update!', 'Check out the latest features in our app!');

      // Send push notification to all users
      // try {
      //   await admin.messaging().sendMulticast(notificationMessage);
      //   console.log('Notification sent successfully to all users');
      // } catch (error) {
      //   console.error('Failed to send notifications:', error);
      //   return res.status(500).json({ error: 'Failed to send notifications' });
      // }
    } else {
      return res.status(404).json({ error: 'No valid FCM tokens found' });
    }

    return res.status(200).json({ message: 'Notifications sent to all users with valid FCM tokens' });
  } catch (error) {
    console.error('Error sending notifications to all users:', error);
    return res.status(500).json({ error: 'Failed to send notifications to all users' });
  }
}
