import type { Request, Response } from "express";
import mongoose from "mongoose";
import { asyncHandler } from "../../common/asyncHandler.js";
import { Order } from "../orders/order.model.js";
import { User } from "../users/user.model.js";
import { Product } from "../products/product.model.js";

const startOfToday = () => {
  const date = new Date();
  date.setHours(0, 0, 0, 0);
  return date;
};

export const adminDashboardController = asyncHandler(async (_req: Request, res: Response): Promise<void> => {
  const today = startOfToday();
  const sevenDaysAgo = new Date(today.getTime() - 7 * 24 * 60 * 60 * 1000);
  const thirtyDaysAgo = new Date(today.getTime() - 29 * 24 * 60 * 60 * 1000);
  const paidFilter = { paymentStatus: "paid" as const };

  const [
    todayRevenue,
    sevenDayRevenue,
    thirtyDayRevenue,
    todayOrders,
    sevenDayOrders,
    thirtyDayOrders,
    newCustomers,
    paidOrderCount,
    topProducts,
    recentOrders,
    products,
    salesSeries,
  ] = await Promise.all([
    Order.aggregate([{ $match: { ...paidFilter, createdAt: { $gte: today } } }, { $group: { _id: null, total: { $sum: "$total" } } }]),
    Order.aggregate([{ $match: { ...paidFilter, createdAt: { $gte: sevenDaysAgo } } }, { $group: { _id: null, total: { $sum: "$total" } } }]),
    Order.aggregate([{ $match: { ...paidFilter, createdAt: { $gte: thirtyDaysAgo } } }, { $group: { _id: null, total: { $sum: "$total" } } }]),
    Order.countDocuments({ createdAt: { $gte: today } }),
    Order.countDocuments({ createdAt: { $gte: sevenDaysAgo } }),
    Order.countDocuments({ createdAt: { $gte: thirtyDaysAgo } }),
    User.countDocuments({ role: "customer", createdAt: { $gte: thirtyDaysAgo } }),
    Order.countDocuments({ ...paidFilter, createdAt: { $gte: thirtyDaysAgo } }),
    Order.aggregate([
      { $match: { ...paidFilter, createdAt: { $gte: thirtyDaysAgo } } },
      { $unwind: "$items" },
      { $group: { _id: "$items.productId", name: { $first: "$items.productName" }, quantity: { $sum: "$items.quantity" }, revenue: { $sum: "$items.lineTotal" } } },
      { $sort: { quantity: -1 } },
      { $limit: 5 },
    ]),
    Order.find().sort({ createdAt: -1 }).limit(8).select("userId total paymentStatus orderStatus createdAt").populate("userId", "name email").lean().exec(),
    Product.find({ isActive: true }).select("name slug variants").lean().exec(),
    Order.aggregate([
      { $match: { ...paidFilter, createdAt: { $gte: thirtyDaysAgo } } },
      { $group: { _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt" } }, revenue: { $sum: "$total" }, orders: { $sum: 1 } } },
      { $sort: { _id: 1 } },
    ]),
  ]);

  const lowStock = products.flatMap((product) => product.variants
    .filter((variant: { stock?: number; lowStockThreshold?: number }) =>
      Number(variant.stock ?? 0) <= Number(variant.lowStockThreshold ?? 5))
    .map((variant: { sku?: string; size?: string; color?: string; stock?: number; lowStockThreshold?: number }) => ({
      productId: String(product._id),
      productName: product.name,
      slug: product.slug,
      sku: variant.sku ?? "",
      size: variant.size ?? "",
      color: variant.color ?? "",
      stock: variant.stock ?? 0,
      lowStockThreshold: variant.lowStockThreshold ?? 5,
    }))).slice(0, 20);

  const amount = (result: Array<{ total?: number }>) => Number(result[0]?.total ?? 0);
  const sales = Number(amount(thirtyDayRevenue));
  const averageOrderValue = paidOrderCount ? Math.round(sales / paidOrderCount) : 0;

  res.status(200).json({
    success: true,
    data: {
      revenuePaise: { today: amount(todayRevenue), last7Days: amount(sevenDayRevenue), last30Days: sales },
      orders: { today: todayOrders, last7Days: sevenDayOrders, last30Days: thirtyDayOrders },
      newCustomersLast30Days: newCustomers,
      averageOrderValuePaise: averageOrderValue,
      topProducts: topProducts.map((item: { _id: mongoose.Types.ObjectId; name: string; quantity: number; revenue: number }) => ({
        productId: String(item._id), name: item.name, quantity: item.quantity, revenuePaise: item.revenue,
      })),
      lowStock,
      recentOrders,
      salesSeries: salesSeries.map((item: { _id: string; revenue: number; orders: number }) => ({
        date: item._id, revenuePaise: item.revenue, orders: item.orders,
      })),
    },
  });
});
