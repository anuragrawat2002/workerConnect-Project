// Creates (or promotes) an admin account.
//   ADMIN_NAME="Site Admin" ADMIN_MOBILE=9999999999 ADMIN_PASSWORD='a-strong-password' npm run create-admin
// If a user with that mobile already exists it is promoted to admin (and the password is reset when ADMIN_PASSWORD is given).
import dotenv from "dotenv";
import mongoose from "mongoose";
import { connectDB } from "../config/db.js";
import User from "../models/User.js";

dotenv.config();

const { ADMIN_NAME = "Site Admin", ADMIN_MOBILE, ADMIN_PASSWORD, ADMIN_EMAIL } = process.env;

const run = async () => {
  if (!ADMIN_MOBILE) {
    console.error("Set ADMIN_MOBILE (and ADMIN_PASSWORD for a new account).");
    process.exit(1);
  }
  if (ADMIN_PASSWORD && ADMIN_PASSWORD.length < 8) {
    console.error("ADMIN_PASSWORD must be at least 8 characters.");
    process.exit(1);
  }
  await connectDB();

  let user = await User.findOne({ mobile: ADMIN_MOBILE });
  if (user) {
    user.role = "admin";
    if (ADMIN_PASSWORD) user.password = ADMIN_PASSWORD;
    await user.save();
    console.log(`Promoted existing user ${user.mobile} to admin${ADMIN_PASSWORD ? " and reset the password" : ""}.`);
  } else {
    if (!ADMIN_PASSWORD) {
      console.error("ADMIN_PASSWORD is required to create a new admin.");
      process.exit(1);
    }
    user = await User.create({ fullName: ADMIN_NAME, mobile: ADMIN_MOBILE, email: ADMIN_EMAIL, password: ADMIN_PASSWORD, role: "admin" });
    console.log(`Created admin ${user.mobile}.`);
  }
  await mongoose.disconnect();
  process.exit(0);
};

run();
