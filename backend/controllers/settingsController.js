import asyncHandler from "express-async-handler";
import {
 getStoreSettings,
 saveStoreSettings,
 publicStoreSettings,
 adminStoreSettings,
} from "../services/storeSettings.js";
import { requestOrigin } from "../middleware/originCheck.js";

// @desc Store settings any visitor needs (name, logo, colours, currencies...)
// @route GET /api/settings
// @access Public
export const getPublicSettings = asyncHandler(async (req, res) => {
 res.json(publicStoreSettings(await getStoreSettings()));
});

// @desc All store settings
// @route GET /api/settings/admin
// @access Private/Admin
export const getAdminSettings = asyncHandler(async (req, res) => {
 res.json(adminStoreSettings(await getStoreSettings()));
});

// @desc Change store settings. Fields left out keep their current value.
// @route PUT /api/settings/admin
// @access Private/Admin
export const updateSettings = asyncHandler(async (req, res) => {
 const body = req.body ?? {};
 // Never let an admin save a list that would refuse their own next request.
 if (Array.isArray(body.allowedOrigins)) {
  const own = requestOrigin(req);
  const listed = body.allowedOrigins.map((o) => {
   try {
    return new URL(String(o).trim()).origin;
   } catch {
    return o;
   }
  });
  if (!own || !listed.includes(own)) {
   res.status(400);
   throw new Error(
    `Allowed origins must include the site you are using (${own ?? "unknown"}), or you would lock yourself out`
   );
  }
 }
 res.json(adminStoreSettings(await saveStoreSettings(body, req.user._id)));
});
