import type { Request, Response } from "express";
import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { asyncHandler } from "../../common/asyncHandler.js";
import { AppError } from "../../common/AppError.js";
import { env } from "../../config/env.js";
import { z } from "zod";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SETTINGS_FILE_PATH = path.resolve(__dirname, "../../data/settings.json");

export interface GeneralSettings {
  storeName: string;
  contactEmail: string;
  supportPhone: string;
  currency: "INR" | "USD" | "EUR" | "GBP" | string;
  timezone: "Asia/Kolkata" | "UTC" | "America-New_York" | "Europe-London" | string;
  storeAddress: string;
}

export interface ShippingZone {
  id: string;
  name: string;
  countries: string;
  flatRate: number;
  freeShippingThreshold: boolean;
  freeShippingAmount: number;
}

export interface ShippingSettings {
  zones: ShippingZone[];
}

export interface TaxRule {
  id: string;
  name: string;
  rate: number;
  region: string;
  inclusive: boolean;
}

export interface TaxSettings {
  taxExempt: boolean;
  rules: TaxRule[];
}

export interface PaymentSettings {
  razorpay: {
    enabled: boolean;
    keyId: string;
    keySecret: string;
  };
  cod: {
    enabled: boolean;
  };
  stripe: {
    enabled: boolean;
    publishableKey: string;
    secretKey: string;
  };
}

export interface NotificationSettings {
  orderConfirmation: boolean;
  shippingUpdate: boolean;
  lowStockAlert: boolean;
}

export interface AdminSettings {
  general: GeneralSettings;
  shipping: ShippingSettings;
  taxes: TaxSettings;
  payments: PaymentSettings;
  notifications: NotificationSettings;
}

const DEFAULT_SETTINGS: AdminSettings = {
  general: {
    storeName: "NEXTO",
    contactEmail: "support@nexto.com",
    supportPhone: "+91 98765 43210",
    currency: "INR",
    timezone: "Asia/Kolkata",
    storeAddress: "123 Fashion Street, Bandra West, Mumbai, MH 400050",
  },
  shipping: {
    zones: [
      {
        id: "zone-1",
        name: "Domestic (Standard)",
        countries: "India",
        flatRate: 9900,
        freeShippingThreshold: true,
        freeShippingAmount: 99900,
      },
      {
        id: "zone-2",
        name: "International",
        countries: "United States, United Kingdom, Canada, Australia",
        flatRate: 250000,
        freeShippingThreshold: false,
        freeShippingAmount: 0,
      },
    ],
  },
  taxes: {
    taxExempt: false,
    rules: [
      {
        id: "rule-1",
        name: "Standard GST",
        rate: 18,
        region: "All India",
        inclusive: true,
      },
      {
        id: "rule-2",
        name: "Reduced Apparel GST",
        rate: 12,
        region: "All India",
        inclusive: true,
      },
    ],
  },
  payments: {
    razorpay: {
      enabled: true,
      keyId: env.RAZORPAY_KEY_ID,
      keySecret: env.RAZORPAY_KEY_SECRET,
    },
    cod: {
      enabled: true,
    },
    stripe: {
      enabled: false,
      publishableKey: "",
      secretKey: "",
    },
  },
  notifications: {
    orderConfirmation: true,
    shippingUpdate: true,
    lowStockAlert: true,
  },
};

const storedSettingsSchema = z.object({
  general: z.object({
    storeName: z.string().optional(),
    contactEmail: z.string().optional(),
    supportPhone: z.string().optional(),
    currency: z.string().optional(),
    timezone: z.string().optional(),
    storeAddress: z.string().optional(),
  }).partial().optional(),
  shipping: z.object({
    zones: z.array(z.object({
      id: z.string(),
      name: z.string(),
      countries: z.string(),
      flatRate: z.number().nonnegative(),
      freeShippingThreshold: z.boolean(),
      freeShippingAmount: z.number().nonnegative(),
    }).strict()),
  }).partial().optional(),
  taxes: z.object({
    taxExempt: z.boolean().optional(),
    rules: z.array(z.object({
      id: z.string(),
      name: z.string(),
      rate: z.number().min(0).max(100),
      region: z.string(),
      inclusive: z.boolean(),
    }).strict()).optional(),
  }).partial().optional(),
  payments: z.object({
    razorpay: z.object({ enabled: z.boolean().optional() }).partial().optional(),
    cod: z.object({ enabled: z.boolean().optional() }).partial().optional(),
  }).partial().optional(),
  notifications: z.object({
    orderConfirmation: z.boolean().optional(),
    shippingUpdate: z.boolean().optional(),
    lowStockAlert: z.boolean().optional(),
  }).partial().optional(),
}).passthrough();

const SECRET_MASK = "••••••••";

function maskPaymentSecrets(payments: PaymentSettings): PaymentSettings {
  return {
    ...payments,
    razorpay: {
      ...payments.razorpay,
      keySecret: payments.razorpay.keySecret ? SECRET_MASK : "",
    },
    stripe: {
      ...payments.stripe,
      secretKey: payments.stripe.secretKey ? SECRET_MASK : "",
    },
  };
}

function maskSettings(settings: AdminSettings): AdminSettings {
  return {
    ...settings,
    payments: maskPaymentSecrets(settings.payments),
  };
}

async function readSettingsFile(): Promise<AdminSettings> {
  let raw: string;
  try {
    raw = await fs.readFile(SETTINGS_FILE_PATH, "utf-8");
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT") {
      return structuredClone(DEFAULT_SETTINGS);
    }
    throw new AppError(500, "Could not read admin settings", "SETTINGS_READ_FAILED");
  }
  let parsed: z.infer<typeof storedSettingsSchema>;
  try {
    parsed = storedSettingsSchema.parse(JSON.parse(raw));
  } catch {
    throw new AppError(500, "Admin settings are invalid or not valid JSON", "SETTINGS_FILE_INVALID");
  }
  return {
    general: {
      storeName: parsed.general?.storeName ?? DEFAULT_SETTINGS.general.storeName,
      contactEmail: parsed.general?.contactEmail ?? DEFAULT_SETTINGS.general.contactEmail,
      supportPhone: parsed.general?.supportPhone ?? DEFAULT_SETTINGS.general.supportPhone,
      currency: parsed.general?.currency ?? DEFAULT_SETTINGS.general.currency,
      timezone: parsed.general?.timezone ?? DEFAULT_SETTINGS.general.timezone,
      storeAddress: parsed.general?.storeAddress ?? DEFAULT_SETTINGS.general.storeAddress,
    },
    shipping: {
      zones: parsed.shipping?.zones ?? DEFAULT_SETTINGS.shipping.zones,
    },
    taxes: {
      taxExempt: parsed.taxes?.taxExempt ?? DEFAULT_SETTINGS.taxes.taxExempt,
      rules: parsed.taxes?.rules ?? DEFAULT_SETTINGS.taxes.rules,
    },
    payments: {
      razorpay: {
        enabled: parsed.payments?.razorpay?.enabled ?? DEFAULT_SETTINGS.payments.razorpay.enabled,
        keyId: env.RAZORPAY_KEY_ID,
        keySecret: env.RAZORPAY_KEY_SECRET,
      },
      cod: {
        enabled: parsed.payments?.cod?.enabled ?? DEFAULT_SETTINGS.payments.cod.enabled,
      },
      stripe: { ...DEFAULT_SETTINGS.payments.stripe },
    },
    notifications: {
      orderConfirmation: parsed.notifications?.orderConfirmation ?? DEFAULT_SETTINGS.notifications.orderConfirmation,
      shippingUpdate: parsed.notifications?.shippingUpdate ?? DEFAULT_SETTINGS.notifications.shippingUpdate,
      lowStockAlert: parsed.notifications?.lowStockAlert ?? DEFAULT_SETTINGS.notifications.lowStockAlert,
    },
  };
}

async function writeSettingsFile(settings: AdminSettings): Promise<void> {
  await fs.mkdir(path.dirname(SETTINGS_FILE_PATH), { recursive: true });
  const persisted = structuredClone(settings);
  persisted.payments.razorpay.keyId = "";
  persisted.payments.razorpay.keySecret = "";
  persisted.payments.stripe.publishableKey = "";
  persisted.payments.stripe.secretKey = "";
  const temporaryPath = `${SETTINGS_FILE_PATH}.${process.pid}.${randomUUID()}.tmp`;
  await fs.writeFile(temporaryPath, JSON.stringify(persisted, null, 2), "utf-8");
  await fs.rename(temporaryPath, SETTINGS_FILE_PATH);
}

export const getAdminSettingsController = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const tab = req.params.tab as keyof AdminSettings | undefined;
  const settings = await readSettingsFile();
  const masked = maskSettings(settings);

  if (tab) {
    if (!(tab in masked)) {
      throw AppError.notFound(`Settings tab '${tab}' not found`);
    }
    res.status(200).json({
      success: true,
      data: masked[tab],
    });
    return;
  }

  res.status(200).json({
    success: true,
    data: masked,
  });
});

export const updateAdminSettingsController = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const tab = req.params.tab as keyof AdminSettings;
  const currentSettings = await readSettingsFile();

  if (!tab || !(tab in currentSettings)) {
    throw AppError.badRequest(`Invalid settings tab: '${tab}'`);
  }

  const payload = req.body;

  if (tab === "payments") {
    const prevPayments = currentSettings.payments;
    const incomingPayments = (payload || {}) as Partial<PaymentSettings>;

    if (
      (incomingPayments.razorpay?.keyId !== undefined &&
        incomingPayments.razorpay.keyId !== env.RAZORPAY_KEY_ID) ||
      (incomingPayments.razorpay?.keySecret !== undefined &&
        incomingPayments.razorpay.keySecret !== SECRET_MASK &&
        incomingPayments.razorpay.keySecret !== env.RAZORPAY_KEY_SECRET)
    ) {
      throw AppError.badRequest(
        "Razorpay credentials are environment-managed; update RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET on the server",
        "PAYMENT_CREDENTIALS_ENV_MANAGED",
      );
    }
    if (
      incomingPayments.stripe?.enabled ||
      Boolean(incomingPayments.stripe?.publishableKey) ||
      Boolean(
        incomingPayments.stripe?.secretKey &&
        incomingPayments.stripe.secretKey !== SECRET_MASK,
      )
    ) {
      throw AppError.badRequest(
        "Stripe is not configured for this store",
        "STRIPE_NOT_CONFIGURED",
      );
    }

    currentSettings.payments = {
      razorpay: {
        enabled: Boolean(incomingPayments.razorpay?.enabled ?? prevPayments.razorpay.enabled),
        keyId: env.RAZORPAY_KEY_ID,
        keySecret: env.RAZORPAY_KEY_SECRET,
      },
      cod: {
        enabled: Boolean(incomingPayments.cod?.enabled ?? prevPayments.cod.enabled),
      },
      stripe: {
        enabled: false,
        publishableKey: "",
        secretKey: "",
      },
    };
  } else {
    currentSettings[tab] = {
      ...currentSettings[tab],
      ...payload,
    };
  }

  await writeSettingsFile(currentSettings);

  const masked = maskSettings(currentSettings);
  res.status(200).json({
    success: true,
    data: masked[tab],
  });
});
