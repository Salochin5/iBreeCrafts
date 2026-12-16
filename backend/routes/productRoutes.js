import express from "express";
const router = express.Router();
import {
 getProducts,
 getProductById,
 deleteProduct,
 createProduct,
 updateProduct,
 createProductReview,
 getTopProducts,
 getBrands,
 getCategories,
 getSimilarProducts,
 suggestProducts,
} from "../controllers/productController.js";
import { protect, optionalAuth, admin } from "../middleware/authMiddleware.js";

router.route("/").get(optionalAuth, getProducts).post(protect, admin, createProduct);
router.route("/:id/reviews").post(protect, createProductReview);
router.get("/top", getTopProducts);
router.get("/categories", getCategories);
router.get("/brands", getBrands);
router.get("/suggest", suggestProducts);
router.get("/:id/similar", optionalAuth, getSimilarProducts);
router
 .route("/:id")
 .get(optionalAuth, getProductById)
 .delete(protect, admin, deleteProduct)
 .put(protect, admin, updateProduct);

export default router;
