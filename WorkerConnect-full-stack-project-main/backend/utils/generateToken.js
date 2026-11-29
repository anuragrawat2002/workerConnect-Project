import jwt from "jsonwebtoken";

// type is "worker", "customer" or "admin" - lets the auth middleware know which
// collection to look the account up in. Admin tokens use a shorter default lifetime.
export const generateToken = (id, type) => {
  const expiresIn =
    type === "admin"
      ? process.env.ADMIN_JWT_EXPIRES_IN || "8h"
      : process.env.JWT_EXPIRES_IN || "7d";
  return jwt.sign({ id, type }, process.env.JWT_SECRET, { expiresIn });
};
