import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { AppError } from "../../common/AppError.js";
import { env } from "../../config/env.js";
import { z } from "zod";
import { AdminSettingsRecord } from "./adminSettings.model.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const settingsKey = "storefront";
const legacySettingsPaths = [
  path.resolve(__dirname, "../../data/settings.json"),
  path.resolve(__dirname, "../../../src/data/settings.json"),
];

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

const paymentPatchSchema = z.strictObject({
  razorpay: z.strictObject({ enabled: z.boolean().optional(), keyId: z.string().optional(), keySecret: z.string().optional() }).optional(),
  cod: z.strictObject({ enabled: z.boolean().optional() }).optional(),
  stripe: z.strictObject({ enabled: z.boolean().optional(), publishableKey: z.string().optional(), secretKey: z.string().optional() }).optional(),
});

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

async function readLegacySettings(): Promise<unknown> {
  for (const file of new Set(legacySettingsPaths)) {
    let raw: string;
    try {
      raw = await fs.readFile(file, "utf8");
    } catch (error) {
      if (typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT") continue;
      throw new AppError(500, "Could not read legacy admin settings", "SETTINGS_READ_FAILED");
    }
    try {
      return JSON.parse(raw);
    } catch {
      throw new AppError(500, "Legacy admin settings contain invalid JSON", "SETTINGS_FILE_INVALID");
    }
  }
  return {};
}

async function readSettingsSnapshot() {
  const record = await AdminSettingsRecord.findById(settingsKey).lean().exec();
  const result = storedSettingsSchema.safeParse(record ? record.value : await readLegacySettings());
  if (!result.success) throw new AppError(500, "Stored admin settings are invalid", "SETTINGS_FILE_INVALID");
  return { revision: record?.revision, settings: normalizeSettings(result.data) };
}

function normalizeSettings(parsed: z.infer<typeof storedSettingsSchema>): AdminSettings {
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

async function writeSettings(settings: AdminSettings, revision: number | undefined) {
  const value = {
    general: settings.general,
    shipping: settings.shipping,
    taxes: settings.taxes,
    payments: {
      razorpay: { enabled: settings.payments.razorpay.enabled },
      cod: { enabled: settings.payments.cod.enabled },
    },
    notifications: settings.notifications,
  };
  if (revision === undefined) {
    try {
      await AdminSettingsRecord.create({ _id: settingsKey, value, revision: 1 });
      return;
    } catch (error) {
      if (typeof error !== "object" || !error || !("code" in error) || error.code !== 11000) throw error;
    }
  } else {
    const result = await AdminSettingsRecord.updateOne(
      { _id: settingsKey, revision },
      { $set: { value }, $inc: { revision: 1 } },
    ).exec();
    if (result.modifiedCount === 1) return;
  }
  throw AppError.conflict("Settings changed while you were editing. Reload and try again.", "SETTINGS_CONFLICT");
}

export async function getAdminSettings(tab?: string) {
  const settings = maskSettings((await readSettingsSnapshot()).settings);
  if (!tab) return settings;
  if (!Object.hasOwn(settings, tab)) throw AppError.notFound(`Settings tab '${tab}' not found`);
  return settings[tab as keyof AdminSettings];
}

export async function getCheckoutPolicy() {
  const { settings } = await readSettingsSnapshot();
  return {
    zones: settings.shipping.zones,
    paymentMethods: { razorpay: settings.payments.razorpay.enabled, cod: settings.payments.cod.enabled },
  };
}

export async function updateAdminSettings(tabName: string, payload: unknown) {
  const { settings: currentSettings, revision } = await readSettingsSnapshot();
  if (!Object.hasOwn(currentSettings, tabName)) {
    throw AppError.badRequest(`Invalid settings tab: '${tabName}'`);
  }

  const tab = tabName as keyof AdminSettings;
  const patch = z.record(z.string(), z.unknown()).parse(payload);
  const validated = storedSettingsSchema.parse({ [tab]: patch });

  if (tab === "payments") {
    const prevPayments = currentSettings.payments;
    const incomingPayments = paymentPatchSchema.parse(patch);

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
    Object.assign(currentSettings[tab], validated[tab]);
  }

  storedSettingsSchema.parse(currentSettings);
  await writeSettings(currentSettings, revision);
  return maskSettings(currentSettings)[tab];
}
