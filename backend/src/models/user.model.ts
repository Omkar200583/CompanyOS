import mongoose, { Schema } from 'mongoose';

export type UserRole =
  | 'admin'
  | 'manager'
  | 'accountant'
  | 'viewer'
  | 'CLIENT_ADMIN'
  | 'CLIENT_USER'
  | 'EXPERT_REVIEWER'
  | 'VENDOR';

export interface IUser extends mongoose.Document {
  name: string;
  email: string;
  passwordHash: string;
  role: UserRole;
  companyId: string | null;
  firmId: string | null;
  vendorId: string | null;
  isActive: boolean;
  /** Set to 'PENDING' by POST /auth/request-access; cleared when a firm admin activates the account. */
  accessStatus?: 'PENDING' | 'REJECTED' | null;
  /** Recorded when an administrator rejects the access request. */
  accessRejectionReason?: string | null;
  lastLoginAt: Date | null;
  /** Whether the account proved ownership of its email address (verification link). */
  emailVerified: boolean;
  /** SHA-256 of the one-time verification token (raw token only ever emailed). */
  emailVerificationTokenHash: string | null;
  emailVerificationExpiresAt: Date | null;
  /** Rate-limit guard for resend-verification emails. */
  emailVerificationLastSentAt: Date | null;
  /** SHA-256 of the one-time invitation token (admin-invited users set their password here). */
  invitationTokenHash: string | null;
  invitationExpiresAt: Date | null;
  invitationInvitedBy: string | null;
  invitationAcceptedAt: Date | null;
  /** SHA-256 of the one-time reset token (the raw token is only ever emailed). */
  passwordResetTokenHash: string | null;
  passwordResetExpiresAt: Date | null;
  /** Tokens issued before this moment are rejected (sessions end on password change). */
  passwordChangedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const userSchema = new Schema<IUser>(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true, index: true },
    passwordHash: { type: String, required: true },
    role: {
      type: String,
      enum: ['admin', 'manager', 'accountant', 'viewer', 'CLIENT_ADMIN', 'CLIENT_USER', 'EXPERT_REVIEWER', 'VENDOR'],
      default: 'viewer',
    },
    companyId: { type: String, default: null, index: true },
    firmId: { type: String, default: null, index: true },
    vendorId: { type: String, default: null, index: true },
    isActive: { type: Boolean, default: true },
    accessStatus: { type: String, enum: ['PENDING', 'REJECTED', null], default: null, index: true },
    accessRejectionReason: { type: String, default: null },
    lastLoginAt: { type: Date, default: null },
    emailVerified: { type: Boolean, default: false, index: true },
    emailVerificationTokenHash: { type: String, default: null, index: true },
    emailVerificationExpiresAt: { type: Date, default: null },
    emailVerificationLastSentAt: { type: Date, default: null },
    invitationTokenHash: { type: String, default: null, index: true },
    invitationExpiresAt: { type: Date, default: null },
    invitationInvitedBy: { type: String, default: null },
    invitationAcceptedAt: { type: Date, default: null },
    passwordResetTokenHash: { type: String, default: null, index: true },
    passwordResetExpiresAt: { type: Date, default: null },
    passwordChangedAt: { type: Date, default: null },
  },
  { timestamps: true, versionKey: false },
);

export const UserModel =
  (mongoose.models.User as mongoose.Model<IUser>) || mongoose.model<IUser>('User', userSchema);
