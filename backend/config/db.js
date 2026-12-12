import mongoose from "mongoose";

const connectDB = async (uri = process.env.MONGO_URI) => {
 if (!uri) throw new Error("MONGO_URI is not set");
 const conn = await mongoose.connect(uri);
 console.log(`MongoDB Connected: ${conn.connection.host}`);
 return conn;
};

export default connectDB;
