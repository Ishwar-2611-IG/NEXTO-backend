
import { Types, type ClientSession } from "mongoose";
import { AppError } from "../../common/AppError.js";
import { Coupon } from "./coupon.model.js";
import type {
  CreateCouponInput,
  UpdateCouponInput,
} from "./coupon.validation.js";

/**
 * Validate a coupon without consuming its usage limit.
 * All monetary values are stored in paise.
 */
export async function validateCoupon(
  userId: string,
  code: string,
  subtotal: number,
) {
  if (!Types.ObjectId.isValid(userId)) {
    throw AppError.badRequest("Invalid user ID");
  }

  if (!Number.isSafeInteger(subtotal) || subtotal < 0) {
    throw AppError.badRequest(
      "Invalid subtotal; expected paise",
    );
  }

  const now = new Date();

  const coupon = await Coupon.findOne({
    code: code.trim().toUpperCase(),
    isActive: true,
  }).exec();

  if (!coupon) {
    throw AppError.notFound("Coupon not found or inactive");
  }

  if (now < coupon.startsAt || now > coupon.expiresAt) {
    throw AppError.conflict("Coupon is not currently valid");
  }

  if (subtotal < coupon.minSubtotal) {
    throw AppError.badRequest(
      "Order subtotal does not meet this coupon's minimum",
    );
  }

  // Mongoose fields can be null as well as undefined.
  if (
    coupon.usageLimit != null &&
    coupon.usageCount >= coupon.usageLimit
  ) {
    throw AppError.conflict(
      "Coupon usage limit has been reached",
    );
  }

  const userUsage =
    coupon.usedBy.find(
      (entry) => String(entry.userId) === userId,
    )?.count ?? 0;

  if (userUsage >= coupon.perUserLimit) {
    throw AppError.conflict(
      "You have reached this coupon's usage limit",
    );
  }

  let discount =
    coupon.discountType === "percentage"
      ? Math.floor(
          (subtotal * coupon.discountValue) / 100,
        )
      : coupon.discountValue;

  if (coupon.maxDiscount != null) {
    discount = Math.min(discount, coupon.maxDiscount);
  }

  // A discount must never exceed the order subtotal.
  discount = Math.min(discount, subtotal);

  return {
    couponId: String(coupon._id),
    code: coupon.code,
    discountType: coupon.discountType,
    discountValue: coupon.discountValue,
    subtotal,
    discount,
    totalAfterDiscount: subtotal - discount,
    currency: "INR",
  };
}

export async function reserveCouponRedemption(
  userId: string,
  code: string,
  subtotal: number,
  session: ClientSession,
) {
  if (!Types.ObjectId.isValid(userId)) {
    throw AppError.badRequest("Invalid user ID");
  }

  const userObjectId = new Types.ObjectId(userId);
  const now = new Date();
  const coupon = await Coupon.findOne({
    code: code.trim().toUpperCase(),
    isActive: true,
  })
    .session(session)
    .exec();

  if (!coupon) {
    throw AppError.notFound("Coupon not found or inactive");
  }

  if (
    now < coupon.startsAt ||
    now > coupon.expiresAt ||
    subtotal < coupon.minSubtotal
  ) {
    throw AppError.conflict("Coupon is not valid for this order");
  }

  const existingUsage = coupon.usedBy.find(
    (entry) => String(entry.userId) === userId,
  );

  if (existingUsage && existingUsage.count >= coupon.perUserLimit) {
    throw AppError.conflict("You have reached this coupon's usage limit");
  }

  const eligibilityFilter = {
    _id: coupon._id,
    isActive: true,
    startsAt: { $lte: now },
    expiresAt: { $gte: now },
    minSubtotal: { $lte: subtotal },
    ...(coupon.usageLimit != null
      ? { usageCount: { $lt: coupon.usageLimit } }
      : {}),
  };

  const reservation = existingUsage
    ? await Coupon.updateOne(
        {
          ...eligibilityFilter,
          usedBy: {
            $elemMatch: {
              userId: userObjectId,
              count: { $lt: coupon.perUserLimit },
            },
          },
        },
        {
          $inc: {
            usageCount: 1,
            "usedBy.$[usage].count": 1,
          },
        },
        {
          arrayFilters: [{ "usage.userId": userObjectId }],
          session,
        },
      ).exec()
    : await Coupon.updateOne(
        {
          ...eligibilityFilter,
          usedBy: { $not: { $elemMatch: { userId: userObjectId } } },
        },
        {
          $inc: { usageCount: 1 },
          $push: { usedBy: { userId: userObjectId, count: 1 } },
        },
        { session },
      ).exec();

  if (reservation.modifiedCount !== 1) {
    throw AppError.conflict(
      "Coupon usage limit has been reached or the coupon is no longer valid",
    );
  }

  let discount =
    coupon.discountType === "percentage"
      ? Math.floor((subtotal * coupon.discountValue) / 100)
      : coupon.discountValue;

  if (coupon.maxDiscount != null) {
    discount = Math.min(discount, coupon.maxDiscount);
  }

  return {
    couponId: coupon._id,
    code: coupon.code,
    discount: Math.min(discount, subtotal),
  };
}

export async function releaseCouponRedemption(
  couponId: string,
  userId: string,
  session: ClientSession,
): Promise<void> {
  if (!Types.ObjectId.isValid(couponId) || !Types.ObjectId.isValid(userId)) {
    return;
  }

  const coupon = await Coupon.findById(couponId)
    .select("usedBy")
    .session(session)
    .lean()
    .exec();
  if (!coupon) return;

  const usage = coupon.usedBy.find((entry) => String(entry.userId) === userId);
  if (!usage) return;

  if (usage.count <= 1) {
    await Coupon.updateOne(
      { _id: couponId },
      {
        $inc: { usageCount: -1 },
        $pull: { usedBy: { userId: new Types.ObjectId(userId) } },
      },
      { session },
    ).exec();
  } else {
    await Coupon.updateOne(
      { _id: couponId, "usedBy.userId": new Types.ObjectId(userId) },
      {
        $inc: { usageCount: -1, "usedBy.$.count": -1 },
      },
      { session },
    ).exec();
  }
}

/**
 * Create a coupon.
 * Optional fields are omitted when undefined to satisfy
 * exactOptionalPropertyTypes and Mongoose's nullable types.
 */
export async function createCoupon(
  input: CreateCouponInput,
) {
  const { maxDiscount, usageLimit, ...requiredFields } = input;

  const couponData = {
    ...requiredFields,
    ...(maxDiscount !== undefined ? { maxDiscount } : {}),
    ...(usageLimit !== undefined ? { usageLimit } : {}),
  };

  try {
    return await Coupon.create(couponData);
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      (error as { code?: unknown }).code === 11000
    ) {
      throw AppError.conflict(
        "Coupon code already exists",
        "COUPON_CODE_EXISTS",
      );
    }

    throw error;
  }
}

/**
 * Return coupons with pagination.
 */
export async function listCoupons(
  page = 1,
  limit = 20,
) {
  const safePage = Math.max(1, Math.floor(page));
  const safeLimit = Math.min(
    100,
    Math.max(1, Math.floor(limit)),
  );

  const [coupons, total] = await Promise.all([
    Coupon.find()
      .sort({ createdAt: -1 })
      .skip((safePage - 1) * safeLimit)
      .limit(safeLimit)
      .lean()
      .exec(),

    Coupon.countDocuments().exec(),
  ]);

  return {
    coupons,
    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      pages: Math.ceil(total / safeLimit),
    },
  };
}

/**
 * Update an existing coupon.
 */
export async function updateCoupon(
  couponId: string,
  input: UpdateCouponInput,
) {
  if (!Types.ObjectId.isValid(couponId)) {
    throw AppError.badRequest("Invalid coupon ID");
  }

  const coupon = await Coupon.findById(couponId).exec();

  if (!coupon) {
    throw AppError.notFound("Coupon not found");
  }

  // Validate cross-field rules against the resulting document, not only the
  // fields present in a partial PATCH request.
  const nextDiscountType = input.discountType ?? coupon.discountType;
  const nextDiscountValue = input.discountValue ?? coupon.discountValue;
  if (nextDiscountType === "percentage" && nextDiscountValue > 100) {
    throw AppError.badRequest("Percentage discount cannot exceed 100");
  }

  const nextStartsAt = input.startsAt ?? coupon.startsAt;
  const nextExpiresAt = input.expiresAt ?? coupon.expiresAt;
  if (nextExpiresAt <= nextStartsAt) {
    throw AppError.badRequest("expiresAt must be after startsAt");
  }

  coupon.set(input);
  await coupon.save();
  return coupon;
}

/**
 * Delete an existing coupon.
 */
export async function deleteCoupon(couponId: string) {
  if (!Types.ObjectId.isValid(couponId)) {
    throw AppError.badRequest("Invalid coupon ID");
  }

  const coupon = await Coupon.findByIdAndDelete(
    couponId,
  ).exec();

  if (!coupon) {
    throw AppError.notFound("Coupon not found");
  }
}

/**
 * Record a coupon redemption after the order/payment succeeds.
 *
 * Important:
 * For strict usage limits under concurrent checkouts, use an
 * atomic reservation or conditional update tied to the order ID.
 * This function alone does not guarantee concurrency safety.
 */
export async function recordCouponRedemption(
  couponId: string,
  userId: string,
) {
  if (
    !Types.ObjectId.isValid(couponId) ||
    !Types.ObjectId.isValid(userId)
  ) {
    throw AppError.badRequest(
      "Invalid coupon or user ID",
    );
  }

  const coupon = await Coupon.findById(couponId).exec();

  if (!coupon) {
    throw AppError.notFound("Coupon not found");
  }

  const existing = coupon.usedBy.find(
    (entry) => String(entry.userId) === userId,
  );

  if (existing) {
    existing.count += 1;
  } else {
    coupon.usedBy.push({
      userId: new Types.ObjectId(userId),
      count: 1,
    });
  }

  coupon.usageCount += 1;

  await coupon.save();
}
