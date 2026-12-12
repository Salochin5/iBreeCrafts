import mongoose from "mongoose";
import dotenv from "dotenv";
import users from "./data/users.js";
import products from "./data/products.js";
import User from "./models/userModel.js";
import Product from "./models/productModel.js";
import Order from "./models/orderModel.js";
import connectDB from "./config/db.js";

dotenv.config({ quiet: true });

// The seeder wipes every order, product and user: never in production.
if (process.env.NODE_ENV === "production") {
 console.error("Refusing to run the seeder with NODE_ENV=production.");
 process.exit(1);
}

const importData = async () => {
 await Order.deleteMany();
 await Product.deleteMany();
 await User.deleteMany();

 const createdUsers = await User.insertMany(users);

 const adminUser = createdUsers[0]._id;

 const sampleProducts = products.map((product) => {
  return { ...product, user: adminUser };
 });

 await Product.insertMany(sampleProducts);

 console.log("Data Imported!");
};

const destroyData = async () => {
 await Order.deleteMany();
 await Product.deleteMany();
 await User.deleteMany();

 console.log("Data Destroyed!");
};

try {
 await connectDB();
 if (process.argv[2] === "-d") {
  await destroyData();
 } else {
  await importData();
 }
 await mongoose.disconnect();
 process.exit(0);
} catch (error) {
 console.error(`${error}`);
 process.exit(1);
}
