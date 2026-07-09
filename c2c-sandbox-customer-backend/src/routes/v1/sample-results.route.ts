import { Router } from "express";
import { isUserAuthenticated } from "../../middlewares/auth";
import { checkBlacklistedTokens } from "../../middlewares/checkBlacklistedToken";
import { contestSampleResults, acceptSampleResults } from "../../controllers/v1/sample-results.controller";

const sampleResultsRouterV1 = Router();

sampleResultsRouterV1.use(checkBlacklistedTokens, isUserAuthenticated);

sampleResultsRouterV1.post("/contest", contestSampleResults);
sampleResultsRouterV1.patch("/accept", acceptSampleResults);

export default sampleResultsRouterV1;
