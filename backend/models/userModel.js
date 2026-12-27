import crypto from "node:crypto";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";

const userSchema = new mongoose.Schema(
 {
  name: {
   type: String,
   required: true,
   trim: true,
  },
  email: {
   type: String,
   required: true,
   unique: true,
   lowercase: true,
   trim: true,
  },
  password: {
   type: String,
   required: true,
   // Never loaded unless a query asks for it with .select("+password").
   select: false,
  },
  isAdmin: {
   type: Boolean,
   required: true,
   default: false,
  },
  // Set once the buyer types the code we emailed them.
  emailVerified: {
   type: Boolean,
   default: false,
  },
  // Replaced at every password change: logins made before it stop working.
  // Unset until the first change.
  sessionStamp: String,
  // The latest emailed code, hashed. Never sent to the browser.
  emailCode: {
   type: {
    hash: String,
    expiresAt: Date,
    sentAt: Date,
    tries: { type: Number, default: 0 },
   },
   default: undefined,
   select: false,
  },
 },
 {
  timestamps: true,
  toJSON: {
   transform(doc, ret) {
    delete ret.password;
    delete ret.emailCode;
    delete ret.sessionStamp;
    return ret;
   },
  },
 }
);

userSchema.methods.matchPassword = async function (enteredPassword) {
 if (typeof enteredPassword !== "string" || !this.password) return false;
 return bcrypt.compare(enteredPassword, this.password);
};

// Mongoose 9 pre hooks take no next(): return early so an unchanged
// (already hashed) password is never hashed a second time.
userSchema.pre("save", async function () {
 if (!this.isModified("password")) {
  return;
 }
 if (!this.isNew) this.sessionStamp = crypto.randomUUID();

 const salt = await bcrypt.genSalt(10);
 this.password = await bcrypt.hash(this.password, salt);
});

const User = mongoose.model("User", userSchema);

export default User;
