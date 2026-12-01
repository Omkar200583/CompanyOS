import mongoose, { Schema, Document } from 'mongoose';

export interface IFirmPaymentEvent extends Document {
  firmId: string;
  /** Set when the event is a payout to a specific vendor; vendor routes filter on it. */
  vendorId?: string;
  eventKey: string;
  eventType: string;
  orderId?: string;
  paymentId?: string;
  amountPaise: number;
  status: 'VERIFIED' | 'CAPTURED' | 'FAILED' | 'REFUNDED';
  verifiedByWebhook: boolean;
  /** Provider failure description for FAILED events (webhook payment.failed). */
  failureReason?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const FirmPaymentEventSchema = new Schema<IFirmPaymentEvent>(
  {
    firmId: { type: String, required: true, index: true },
    vendorId: { type: String, index: true },
    eventKey: { type: String, required: true, unique: true, index: true },
    eventType: { type: String, required: true },
    orderId: { type: String, index: true },
    paymentId: { type: String, index: true },
    amountPaise: { type: Number, default: 0, min: 0 },
    status: {
      type: String,
      enum: ['VERIFIED', 'CAPTURED', 'FAILED', 'REFUNDED'],
      default: 'VERIFIED',
    },
    verifiedByWebhook: { type: Boolean, default: false },
    failureReason: { type: String, default: null, maxlength: 1000 },
  },
  { timestamps: true }
);

export const FirmPaymentEventModel =
  (mongoose.models.FirmPaymentEvent as mongoose.Model<IFirmPaymentEvent>) ||
  mongoose.model<IFirmPaymentEvent>('FirmPaymentEvent', FirmPaymentEventSchema);
