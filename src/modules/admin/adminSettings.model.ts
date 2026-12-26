import { model, Schema } from "mongoose";

const adminSettingsSchema = new Schema({
  _id: { type: String, required: true },
  value: { type: Schema.Types.Mixed, required: true },
  revision: { type: Number, required: true },
}, { versionKey: false, timestamps: true });

export const AdminSettingsRecord = model("AdminSettings", adminSettingsSchema);
