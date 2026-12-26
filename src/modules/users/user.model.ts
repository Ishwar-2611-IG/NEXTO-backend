import { Schema, Types, model } from "mongoose";

// Single source of truth for roles, reused by authorize.ts and the JWT payload type
export const USER_ROLES = ["customer", "admin", "support", "inventory_manager"] as const;
export type UserRole = (typeof USER_ROLES)[number];

const userSchema = new Schema(
  {
    name: {
      type: String,
      required: [true, "Name is required"],
      trim: true,
      minlength: 2,
      maxlength: 80,
    },

    email: {
      type: String,
      required: [true, "Email is required"],
      lowercase: true,
      trim: true,
      maxlength: 254,
    },

    // Social-only accounts intentionally have no password hash.
    // Password login always performs a dummy bcrypt comparison when absent.
    passwordHash: {
      type: String,
      required: false,
      select: false,
    },

    emailVerified: {
      type: Boolean,
      default: false,
      index: true,
    },

    role: {
      type: String,
      enum: [...USER_ROLES],
      default: "customer",
    },

    isActive: {
      type: Boolean,
      default: true,
    },

    mustChangePassword: {
      type: Boolean,
      default: false,
      index: true,
    },

    // Put this number inside the JWT. Increase it on password change or "log out everywhere"
    // and every older token stops working.
    tokenVersion: {
      type: Number,
      default: 0,
    },

    adminMutationVersion: { type: Number, default: 0, select: false },

    adminNotes: {
      type: [{
        text: { type: String, required: true, trim: true, maxlength: 2000 },
        actorUserId: { type: Schema.Types.ObjectId, ref: "User", required: true },
        createdAt: { type: Date, required: true, default: Date.now },
      }],
      default: [],
    },
  },
  {
    timestamps: true,
    versionKey: false,
    toJSON: {
      // select:false does not protect a freshly created document, so strip secrets here
      transform: (_doc, ret) => {
        const { passwordHash, tokenVersion, adminMutationVersion, adminNotes, ...safe } = ret;
        return safe;
      },
    },
  }
);

// Prevent two accounts from using the same email.
// Note: autoIndex is off in production, so run syncIndexes() once per deploy.
userSchema.index({ email: 1 }, { unique: true });

export interface IUser {
  name: string;
  email: string;
  passwordHash?: string;
  emailVerified: boolean;
  role: UserRole;
  isActive: boolean;
  mustChangePassword: boolean;
  tokenVersion: number;
  adminMutationVersion: number;
  adminNotes: Array<{
    text: string;
    actorUserId: Types.ObjectId;
    createdAt: Date;
  }>;
  createdAt: Date;
  updatedAt: Date;
}

export type UserData = IUser;

export const User = model<IUser>("User", userSchema);