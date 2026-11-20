
import { Router } from "express";

import userRoutes from "../modules/users/user.routes.js";
import productRoutes from "../modules/products/product.routes.js";
import categoryRoutes from "../modules/categories/category.routes.js";
import cartRoutes from "../modules/cart/cart.routes.js";
import orderRoutes from "../modules/orders/order.routes.js";
import paymentRoutes from "../modules/payments/payment.routes.js";
import chatRoutes from "../modules/chat/chat.routes.js";

import wishlistRoutes from "../modules/wishlist/wishlist.routes.js";
import auditLogRoutes from "../modules/audit/auditLog.routes.js";
import refundRoutes from "../modules/refunds/refund.routes.js";
import reviewRoutes from "../modules/reviews/review.routes.js";
import addressRoutes from "../modules/addresses/address.routes.js";
import couponRoutes from "../modules/coupons/coupon.routes.js";
import healthRoutes from "../modules/health/health.routes.js";
import paymentIssueRoutes from "../modules/paymentIssues/paymentIssue.routes.js";
import inventoryRoutes from "../modules/inventory/inventory.routes.js";
import supportRoutes from "../modules/support/support.routes.js";
import adminRoutes from "../modules/admin/admin.routes.js";
import storeContentRoutes from "../modules/admin/storeContent.routes.js";
import uploadRoutes from "../modules/uploads/upload.routes.js";
import adminUploadRoutes from "../modules/uploads/adminUpload.routes.js";
import adminBannerRoutes, { publicBannerRoutes } from "../modules/banners/banner.routes.js";
import adminProductRoutes from "../modules/products/product.admin.routes.js";


const router = Router();

router.use("/auth", userRoutes);
router.use("/products", productRoutes);
router.use("/categories", categoryRoutes);
router.use("/cart", cartRoutes);
router.use("/orders", orderRoutes);
router.use("/payments", paymentRoutes);
router.use("/chat", chatRoutes);

router.use("/wishlist", wishlistRoutes);
router.use("/admin/audit-logs", auditLogRoutes);
router.use("/admin/refunds", refundRoutes);
router.use("/admin/payment-issues", paymentIssueRoutes);
router.use("/admin/inventory", inventoryRoutes);
router.use("/content", storeContentRoutes);
router.use("/reviews", reviewRoutes);
router.use("/addresses", addressRoutes);
router.use("/coupons", couponRoutes);
router.use("/health", healthRoutes);
router.use("/support", supportRoutes);
router.use("/admin/upload", adminUploadRoutes);
router.use("/admin/banners", adminBannerRoutes);
router.use("/admin/products", adminProductRoutes);
router.use("/banners", publicBannerRoutes);
router.use("/admin", adminRoutes);
router.use("/uploads", uploadRoutes);




export default router;
