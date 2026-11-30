import mongoose, { Schema } from 'mongoose';

export interface IFinanceRecord extends mongoose.Document {
  firmId: string;
  clientCompanyId: string;
  recordType: 'STATEMENT' | 'RECONCILIATION' | 'EXPENSE' | 'TRANSACTION';
  title: string;
  accountHead: string;
  debitPaise: number;
  creditPaise: number;
  status: 'PENDING' | 'RECONCILED' | 'VERIFIED' | 'FLAGGED';
  referenceId: string | null;
  verifiedBy: string | null;
  metadata: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
}

const financeRecordSchema = new Schema<IFinanceRecord>(
  {
    firmId: { type: String, required: true, index: true },
    clientCompanyId: { type: String, required: true, index: true },
    recordType: {
      type: String,
      enum: ['STATEMENT', 'RECONCILIATION', 'EXPENSE', 'TRANSACTION'],
      default: 'TRANSACTION',
    },
    title: { type: String, required: true, trim: true },
    accountHead: { type: String, default: 'General Operating Ledger' },
    debitPaise: { type: Number, default: 0, min: 0 },
    creditPaise: { type: Number, default: 0, min: 0 },
    status: {
      type: String,
      enum: ['PENDING', 'RECONCILED', 'VERIFIED', 'FLAGGED'],
      default: 'PENDING',
    },
    referenceId: { type: String, default: null },
    verifiedBy: { type: String, default: null },
    metadata: { type: Schema.Types.Mixed, default: {} },
  },
  { timestamps: true, versionKey: false },
);

export const FinanceRecordModel =
  (mongoose.models.FinanceRecord as mongoose.Model<IFinanceRecord>) ||
  mongoose.model<IFinanceRecord>('FinanceRecord', financeRecordSchema);
