import { Router } from "express";
import { isUserAuthenticated } from "../../middlewares/auth";
import { checkBlacklistedTokens } from "../../middlewares/checkBlacklistedToken";
import {
  createClientAvailability,
  getClientAvailabilityById,
  getMyAvailabilities,
  updateClientAvailability,
  deleteClientAvailability,
  getAllClientAvailabilities,
  getClientAvailabilitiesByClientId,
} from "../../controllers/v1/client-availability.controller";

const clientAvailabilityRouterV1 = Router();

// AUTH MIDDLEWARE - All routes below require authentication
clientAvailabilityRouterV1.use(checkBlacklistedTokens, isUserAuthenticated);


clientAvailabilityRouterV1.post("/", createClientAvailability);


clientAvailabilityRouterV1.get("/my-availabilities", getMyAvailabilities);


clientAvailabilityRouterV1.get("/all", getAllClientAvailabilities);


clientAvailabilityRouterV1.get("/client/:clientId", getClientAvailabilitiesByClientId);


clientAvailabilityRouterV1.get("/:availabilityId", getClientAvailabilityById);


clientAvailabilityRouterV1.patch("/:availabilityId", updateClientAvailability);


clientAvailabilityRouterV1.delete("/:availabilityId", deleteClientAvailability);

export default clientAvailabilityRouterV1;