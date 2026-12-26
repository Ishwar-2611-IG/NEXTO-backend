import mongoose from "mongoose";
import { Order } from "../orders/order.model.js";
import { User } from "../users/user.model.js";
import { Product } from "../products/product.model.js";

const startOfToday = () => {
  const date = new Date();
  date.setHours(0, 0, 0, 0);
  return date;
};

export async function getAdminDashboard() {
  const today = startOfToday();
  const sevenDaysAgo = new Date(today.getTime() - 6 * 24 * 60 * 60 * 1000);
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
    activeCustomers,
    paidOrderCount,
    topProducts,
    recentOrders,
    lowStock,
    salesSeries,
  ] = await Promise.all([
    Order.aggregate([{ $match: { ...paidFilter, createdAt: { $gte: today } } }, { $group: { _id: null, total: { $sum: "$total" } } }]),
    Order.aggregate([{ $match: { ...paidFilter, createdAt: { $gte: sevenDaysAgo } } }, { $group: { _id: null, total: { $sum: "$total" } } }]),
    Order.aggregate([{ $match: { ...paidFilter, createdAt: { $gte: thirtyDaysAgo } } }, { $group: { _id: null, total: { $sum: "$total" } } }]),
    Order.countDocuments({ createdAt: { $gte: today } }),
    Order.countDocuments({ createdAt: { $gte: sevenDaysAgo } }),
    Order.countDocuments({ createdAt: { $gte: thirtyDaysAgo } }),
    User.countDocuments({ role: "customer", createdAt: { $gte: thirtyDaysAgo } }),
    User.countDocuments({ role: "customer", isActive: true }),
    Order.countDocuments({ ...paidFilter, createdAt: { $gte: thirtyDaysAgo } }),
    Order.aggregate([
      { $match: { ...paidFilter, createdAt: { $gte: thirtyDaysAgo } } },
      { $unwind: "$items" },
      { $group: { _id: "$items.productId", name: { $first: "$items.productName" }, quantity: { $sum: "$items.quantity" }, revenue: { $sum: "$items.lineTotal" } } },
      { $sort: { quantity: -1 } },
      { $limit: 5 },
    ]),
    Order.find().sort({ createdAt: -1 }).limit(8).select("userId total paymentStatus orderStatus createdAt").populate("userId", "name email").lean().exec(),
    Product.aggregate([
      { $match: { isActive: true } },
      { $unwind: "$variants" },
      { $project: {
        _id: 0, productId: { $toString: "$_id" }, productName: "$name", slug: 1,
        sku: "$variants.sku", size: "$variants.size", color: "$variants.color",
        stock: { $ifNull: ["$variants.stock", 0] },
        lowStockThreshold: { $ifNull: ["$variants.lowStockThreshold", 5] },
      } },
      { $match: { $expr: { $lte: ["$stock", "$lowStockThreshold"] } } },
      { $sort: { stock: 1, productId: 1, sku: 1 } },
      { $limit: 20 },
    ]).exec(),
    Order.aggregate([
      { $match: { ...paidFilter, createdAt: { $gte: thirtyDaysAgo } } },
      { $group: { _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt" } }, revenue: { $sum: "$total" }, orders: { $sum: 1 } } },
      { $sort: { _id: 1 } },
    ]),
  ]);

  const amount = (result: Array<{ total?: number }>) => Number(result[0]?.total ?? 0);
  const sales = Number(amount(thirtyDayRevenue));
  const averageOrderValue = paidOrderCount ? Math.round(sales / paidOrderCount) : 0;

  return {
    revenuePaise: { today: amount(todayRevenue), last7Days: amount(sevenDayRevenue), last30Days: sales },
    orders: { today: todayOrders, last7Days: sevenDayOrders, last30Days: thirtyDayOrders },
    newCustomersLast30Days: newCustomers,
    activeCustomers,
    averageOrderValuePaise: averageOrderValue,
    topProducts: topProducts.map((item: { _id: mongoose.Types.ObjectId; name: string; quantity: number; revenue: number }) => ({
      productId: String(item._id), name: item.name, quantity: item.quantity, revenuePaise: item.revenue,
    })),
    lowStock,
    recentOrders,
    salesSeries: salesSeries.map((item: { _id: string; revenue: number; orders: number }) => ({
      date: item._id, revenuePaise: item.revenue, orders: item.orders,
    })),
  };
}
