import { model, Schema, type InferSchemaType } from "mongoose";

const bannerImageSchema = new Schema(
  {
    url: { type: String, required: true, trim: true, maxlength: 2000 },
    publicId: { type: String, required: true, trim: true, maxlength: 200 },
    alt: { type: String, trim: true, maxlength: 200, default: "" },
  },
  { _id: false },
);

const bannerSchema = new Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 120 },
    eyebrow: { type: String, trim: true, maxlength: 100, default: "" },
    description: { type: String, trim: true, maxlength: 500, default: "" },
    image: { type: bannerImageSchema, required: true },
    mobileImage: { type: bannerImageSchema, default: undefined },
    href: { type: String, trim: true, maxlength: 500, default: "/collections" },
    ctaLabel: { type: String, trim: true, maxlength: 80, default: "Shop now" },
    isActive: { type: Boolean, default: true, index: true },
    sortOrder: { type: Number, min: 0, max: 10000, default: 0 },
    startsAt: { type: Date, default: undefined },
    endsAt: { type: Date, default: undefined },
  },
  { timestamps: true, versionKey: false },
);

bannerSchema.index({ isActive: 1, sortOrder: 1, createdAt: -1 });

export type BannerData = InferSchemaType<typeof bannerSchema>;
export const Banner = model("Banner", bannerSchema);
