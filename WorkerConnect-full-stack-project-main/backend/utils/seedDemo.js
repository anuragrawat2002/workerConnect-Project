// OPTIONAL demo data so the admin dashboard has something to show during development.
//   npm run seed:demo            -> adds demo customers, workers, bookings, reviews, reports and logs
//   npm run seed:demo -- --reset -> removes everything this script created
// Demo accounts all use an @demo.workerconnect.local email and the password Demo@1234.
// Never run this against a production database.
import dotenv from "dotenv";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import { connectDB } from "../config/db.js";
import User from "../models/User.js";
import Worker from "../models/Worker.js";
import Category from "../models/Category.js";
import Booking from "../models/Booking.js";
import Review from "../models/Review.js";
import Report from "../models/Report.js";
import ActivityLog from "../models/ActivityLog.js";
import { recalculateWorkerRating } from "../controllers/reviewController.js";

dotenv.config();

const DEMO_DOMAIN = "@demo.workerconnect.local";
const DAY = 86400000;

let seed = 42;
const rand = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
const pick = (arr) => arr[Math.floor(rand() * arr.length)];
const int = (min, max) => min + Math.floor(rand() * (max - min + 1));
const daysAgo = (d) => new Date(Date.now() - d * DAY - int(0, 86000) * 1000);

const FIRST = ["Aarav", "Vivaan", "Aditya", "Rohan", "Karan", "Amit", "Suresh", "Ramesh", "Mohit", "Deepak", "Priya", "Anita", "Sunita", "Kavita", "Neha", "Pooja", "Ravi", "Manoj", "Sanjay", "Vikas"];
const LAST = ["Sharma", "Verma", "Singh", "Yadav", "Gupta", "Chauhan", "Rawat", "Mishra", "Tiwari", "Pandey"];
const name = () => `${pick(FIRST)} ${pick(LAST)}`;

const CATEGORIES = ["Painter", "Rajmistri", "Electrician", "Plumber", "Mechanic", "Carpenter", "Welder", "Tile Worker", "POP Worker", "Labour", "AC Technician", "Cleaning Worker", "Gardener", "House Maid", "Driver"];
const CATEGORY_WEIGHTS = [2, 1, 5, 5, 3, 3, 1, 2, 1, 2, 4, 3, 1, 3, 2]; // electricians/plumbers/AC are "popular"
const weighted = () => {
  const total = CATEGORY_WEIGHTS.reduce((a, b) => a + b, 0);
  let r = rand() * total;
  for (let i = 0; i < CATEGORIES.length; i++) { r -= CATEGORY_WEIGHTS[i]; if (r <= 0) return CATEGORIES[i]; }
  return CATEGORIES[0];
};

const reset = async () => {
  const users = await User.find({ email: new RegExp(`${DEMO_DOMAIN}$`) }).select("_id");
  const workers = await Worker.find({ email: new RegExp(`${DEMO_DOMAIN}$`) }).select("_id");
  const uIds = users.map((u) => u._id), wIds = workers.map((w) => w._id);
  const bookings = await Booking.deleteMany({ $or: [{ customer: { $in: uIds } }, { worker: { $in: wIds } }] });
  await Review.deleteMany({ $or: [{ customer: { $in: uIds } }, { worker: { $in: wIds } }] });
  await Report.deleteMany({ $or: [{ reporter: { $in: [...uIds, ...wIds] } }, { target: { $in: [...uIds, ...wIds] } }] });
  await ActivityLog.deleteMany({ $or: [{ actor: { $in: [...uIds, ...wIds] } }, { "meta.demo": true }] });
  await User.deleteMany({ _id: { $in: uIds } });
  await Worker.deleteMany({ _id: { $in: wIds } });
  console.log(`Removed ${uIds.length} demo customers, ${wIds.length} demo workers, ${bookings.deletedCount} bookings.`);
};

const run = async () => {
  await connectDB();
  if (process.argv.includes("--reset")) {
    await reset();
    await mongoose.disconnect();
    return process.exit(0);
  }

  for (const c of CATEGORIES) await Category.updateOne({ name: c }, { $setOnInsert: { name: c } }, { upsert: true });
  const hash = await bcrypt.hash("Demo@1234", 10);

  // ---- customers (40) ----
  const customerDocs = Array.from({ length: 40 }, (_, i) => ({
    fullName: name(), mobile: `70000${String(i).padStart(5, "0")}`, email: `customer${i}${DEMO_DOMAIN}`, password: hash,
    role: "customer", createdAt: daysAgo(int(0, 89)), isSuspended: i < 2,
    suspensionReason: i < 2 ? "Repeated fake bookings" : "", lastLoginAt: daysAgo(int(0, 20)),
  }));
  customerDocs.forEach((c) => (c.updatedAt = c.createdAt));
  const customers = await User.insertMany(customerDocs, { timestamps: false });

  // ---- workers (30) ----
  const workerDocs = Array.from({ length: 30 }, (_, i) => {
    const roll = rand();
    const verified = roll < 0.6, rejected = !verified && roll > 0.85;
    const lastActive = i < 4 ? new Date(Date.now() - int(0, 3) * 60000) : daysAgo(int(0, i % 3 === 0 ? 60 : 12));
    const createdAt = daysAgo(int(0, 89));
    return {
      fullName: name(), mobile: `80000${String(i).padStart(5, "0")}`, email: `worker${i}${DEMO_DOMAIN}`, password: hash,
      occupation: i < CATEGORIES.length ? CATEGORIES[i] : weighted(),
      experience: int(1, 20), dailyWage: int(4, 12) * 100, address: `${int(1, 200)} Civil Lines`, district: "Mathura", state: "Uttar Pradesh", pincode: "281001",
      location: { type: "Point", coordinates: [77.6737 + (rand() - 0.5) * 0.2, 27.4924 + (rand() - 0.5) * 0.2] },
      availability: i < 3 ? "Available Now" : pick(["Available Now", "Busy", "Offline"]),
      isVerified: verified, verificationStatus: verified ? "verified" : rejected ? "rejected" : "pending",
      verificationNote: rejected ? "Photo is unclear, please upload a clear face photo." : "", verifiedAt: verified ? createdAt : null,
      isSuspended: i >= 28, suspensionReason: i >= 28 ? "Multiple customer complaints" : "",
      lastActiveAt: lastActive, createdAt, updatedAt: createdAt,
    };
  });
  const workers = await Worker.insertMany(workerDocs, { timestamps: false });

  // ---- bookings (160) ----
  const usable = workers.filter((w) => !w.isSuspended);
  const bookingDocs = Array.from({ length: 160 }, () => {
    const worker = pick(usable), customer = pick(customers);
    const createdAt = daysAgo(int(0, 89));
    const r = rand();
    const status = r < 0.18 ? "pending" : r < 0.3 ? "accepted" : r < 0.78 ? "completed" : "cancelled";
    return {
      customer: customer._id, worker: worker._id, category: worker.occupation,
      description: "Demo booking", address: `${int(1, 99)} Demo Street, Mathura`,
      scheduledDate: new Date(createdAt.getTime() + int(1, 5) * DAY), estimatedAmount: worker.dailyWage, status,
      acceptedAt: ["accepted", "completed"].includes(status) ? new Date(createdAt.getTime() + 3600000) : null,
      completedAt: status === "completed" ? new Date(createdAt.getTime() + 2 * DAY) : null,
      cancelledAt: status === "cancelled" ? new Date(createdAt.getTime() + 7200000) : null,
      cancelledBy: status === "cancelled" ? pick(["customer", "worker"]) : null,
      createdAt, updatedAt: createdAt,
    };
  });
  const bookings = await Booking.insertMany(bookingDocs, { timestamps: false });

  // ---- reviews for ~60% of completed bookings (one per worker/customer pair) ----
  const seen = new Set(), reviewDocs = [];
  for (const b of bookings.filter((x) => x.status === "completed")) {
    const key = `${b.worker}-${b.customer}`;
    if (seen.has(key) || rand() > 0.6) continue;
    seen.add(key);
    reviewDocs.push({
      worker: b.worker, customer: b.customer, rating: pick([3, 4, 4, 5, 5, 5, 2, 1]),
      comment: pick(["Great work, on time.", "Good service.", "Very professional.", "Could be better.", "Not satisfied with the finish.", ""]),
      createdAt: b.completedAt, updatedAt: b.completedAt,
    });
  }
  const reviews = await Review.insertMany(reviewDocs, { timestamps: false });
  for (const wId of new Set(reviews.map((r) => String(r.worker)))) await recalculateWorkerRating(wId);

  // ---- reports / complaints ----
  const flagged = reviews.filter((r) => r.rating <= 2).slice(0, 3);
  for (const r of flagged) await Review.updateOne({ _id: r._id }, { isReported: true, reportReason: "Unfair review" });
  const reportDocs = [
    ...flagged.map((r) => ({ reporter: r.worker, reporterType: "worker", reporterName: "Demo worker", targetType: "review", target: r._id, category: "inappropriate_review", description: "Unfair review", createdAt: daysAgo(int(0, 10)) })),
    ...workers.slice(0, 4).map((w, i) => ({ reporter: customers[i]._id, reporterType: "customer", reporterName: customers[i].fullName, targetType: "worker", target: w._id, category: pick(["fake_profile", "fraud", "poor_service", "abusive_behavior", "payment_issue"]), description: "Demo complaint about this worker.", status: pick(["open", "open", "in_review", "resolved"]), createdAt: daysAgo(int(0, 30)) })),
  ];
  await Report.insertMany(reportDocs, { timestamps: false });

  // ---- activity logs mirroring the data above ----
  const logs = [
    ...customers.map((c) => ({ actor: c._id, actorType: "customer", actorName: c.fullName, action: "auth.register", entityType: "customer", entityId: c._id, message: "New customer registered", createdAt: c.createdAt, meta: { demo: true } })),
    ...workers.map((w) => ({ actor: w._id, actorType: "worker", actorName: w.fullName, action: "auth.register", entityType: "worker", entityId: w._id, message: `New worker registered (${w.occupation})`, createdAt: w.createdAt, meta: { demo: true } })),
    ...bookings.map((b) => ({ actor: b.customer, actorType: "customer", action: "booking.created", entityType: "booking", entityId: b._id, message: `Booked a ${b.category}`, createdAt: b.createdAt, meta: { demo: true } })),
  ];
  await ActivityLog.insertMany(logs, { timestamps: false });

  console.log(`Demo data created: ${customers.length} customers, ${workers.length} workers, ${bookings.length} bookings, ${reviews.length} reviews, ${reportDocs.length} reports.`);
  console.log("Demo login password for all demo accounts: Demo@1234");
  await mongoose.disconnect();
  process.exit(0);
};

run();
