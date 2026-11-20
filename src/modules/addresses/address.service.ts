import { Types } from "mongoose";
import { AppError } from "../../common/AppError.js";
import { Address } from "./address.model.js";
import type { CreateAddressInput, UpdateAddressInput } from "./address.validation.js";

function assertId(id: string) {
  if (!Types.ObjectId.isValid(id)) throw AppError.badRequest("Invalid address ID");
}
export async function listAddresses(userId: string) {
  return Address.find({ userId: new Types.ObjectId(userId) }).sort({ isDefault: -1, createdAt: -1 }).lean().exec();
}
export async function createAddress(userId: string, input: CreateAddressInput) {
  const session = await Address.startSession();
  let createdAddress: ReturnType<typeof Address.hydrate> | undefined;

  try {
    await session.withTransaction(async () => {
      const existing = await Address.exists({
        userId: new Types.ObjectId(userId),
      }).session(session);
      const isDefault = input.isDefault || !existing;

      if (isDefault) {
        await Address.updateMany(
          { userId: new Types.ObjectId(userId), isDefault: true },
          { $set: { isDefault: false } },
          { session },
        ).exec();
      }

      const [address] = await Address.create(
        [
          {
            ...input,
            userId: new Types.ObjectId(userId),
            isDefault,
          },
        ],
        { session },
      );

      if (!address) throw new Error("Address creation did not return a document");
      createdAddress = address;
    });

    if (!createdAddress) throw new Error("Address creation did not complete");
    return createdAddress;
  } finally {
    await session.endSession();
  }
}
export async function updateAddress(userId: string, addressId: string, input: UpdateAddressInput) {
  assertId(addressId);
  const session = await Address.startSession();
  let updatedAddress: ReturnType<typeof Address.hydrate> | undefined;

  try {
    await session.withTransaction(async () => {
      if (input.isDefault === true) {
        await Address.updateMany(
          {
            userId: new Types.ObjectId(userId),
            isDefault: true,
            _id: { $ne: new Types.ObjectId(addressId) },
          },
          { $set: { isDefault: false } },
          { session },
        ).exec();
      }

      updatedAddress = await Address.findOneAndUpdate(
        {
          _id: new Types.ObjectId(addressId),
          userId: new Types.ObjectId(userId),
        },
        { $set: input },
        { new: true, runValidators: true, session },
      ).exec() ?? undefined;

      if (!updatedAddress) throw AppError.notFound("Address not found");
    });

    if (!updatedAddress) throw AppError.notFound("Address not found");
    return updatedAddress;
  } finally {
    await session.endSession();
  }
}
export async function deleteAddress(userId: string, addressId: string) {
  assertId(addressId);
  const session = await Address.startSession();

  try {
    await session.withTransaction(async () => {
      const address = await Address.findOneAndDelete({
        _id: new Types.ObjectId(addressId),
        userId: new Types.ObjectId(userId),
      })
        .session(session)
        .exec();

      if (!address) throw AppError.notFound("Address not found");

      if (address.isDefault) {
        const replacement = await Address.findOne({
          userId: new Types.ObjectId(userId),
        })
          .sort({ createdAt: -1 })
          .session(session)
          .exec();

        if (replacement) {
          replacement.isDefault = true;
          await replacement.save({ session });
        }
      }
    });
  } finally {
    await session.endSession();
  }
}
export async function setDefaultAddress(userId: string, addressId: string) {
  assertId(addressId);
  const session = await Address.startSession();
  let defaultAddress: ReturnType<typeof Address.hydrate> | undefined;

  try {
    await session.withTransaction(async () => {
      defaultAddress = await Address.findOne({
        _id: new Types.ObjectId(addressId),
        userId: new Types.ObjectId(userId),
      })
        .session(session)
        .exec() ?? undefined;

      if (!defaultAddress) throw AppError.notFound("Address not found");

      await Address.updateMany(
        {
          userId: new Types.ObjectId(userId),
          isDefault: true,
          _id: { $ne: new Types.ObjectId(addressId) },
        },
        { $set: { isDefault: false } },
        { session },
      ).exec();

      defaultAddress.isDefault = true;
      await defaultAddress.save({ session });
    });

    if (!defaultAddress) throw AppError.notFound("Address not found");
    return defaultAddress;
  } finally {
    await session.endSession();
  }
}
