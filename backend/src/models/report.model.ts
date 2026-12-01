import mongoose, { Schema } from 'mongoose';

export type ReportType = 'monthly' | 'expenses' | 'compliance';

export interface IReport extends mongoose.Document {
  companyId: string;
  type: ReportType;
  month: string | null;
  generatedBy: string;
  content: Record<string, unknown>;
  agentExecutionId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const reportSchema = new Schema<IReport>(
  {
    companyId: { type: String, required: true, index: true },
    type: { type: String, enum: ['monthly', 'expenses', 'compliance'], required: true, index: true },
    month: { type: String, default: null },
    generatedBy: { type: String, required: true },
    content: { type: Schema.Types.Mixed, required: true },
    agentExecutionId: { type: String, default: null },
  },
  { timestamps: true, versionKey: false },
);

export const ReportModel =
  (mongoose.models.Report as mongoose.Model<IReport>) || mongoose.model<IReport>('Report', reportSchema);
