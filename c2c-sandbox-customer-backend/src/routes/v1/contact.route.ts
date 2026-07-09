import { Router } from "express";
import { isUserAuthenticated } from "../../middlewares/auth";
import {
  createContact,
  getContacts,
  getContactStats,
} from "../../controllers/v1/contact.controller";
import { checkBlacklistedTokens } from "../../middlewares/checkBlacklistedToken";

const contactRouterV1 = Router();

contactRouterV1.post("/create", createContact); // public

// AUTH MIDDLEWARE
contactRouterV1.use(checkBlacklistedTokens, isUserAuthenticated);

contactRouterV1.get("/list", getContacts); // admin only
contactRouterV1.get("/stats", getContactStats); // admin only

export default contactRouterV1;
