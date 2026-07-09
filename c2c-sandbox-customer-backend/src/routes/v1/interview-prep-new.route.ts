import { Router } from "express";
import { 
    createInterviewPrep, 
    getInterviewPrep, 
    updateInterviewPrep,
    deleteInterviewPrep,
    getInterviewPrepCount,
    getAllUsers
  } from "../../controllers/v1/interview-prep-new-fixed.controller";
import { isUserAuthenticated } from "../../middlewares/auth";
import { checkBlacklistedTokens } from "../../middlewares/checkBlacklistedToken";

const routerInterviewPreperationV1 = Router();

routerInterviewPreperationV1.use(checkBlacklistedTokens, isUserAuthenticated);

/**
 * Interview Preparation New Routes
 */
routerInterviewPreperationV1.post("/", createInterviewPrep);
routerInterviewPreperationV1.get("/", getInterviewPrep);
routerInterviewPreperationV1.put("/", updateInterviewPrep);
routerInterviewPreperationV1.delete("/", deleteInterviewPrep);
routerInterviewPreperationV1.get("/count", getInterviewPrepCount);
routerInterviewPreperationV1.get("/users", getAllUsers);

export default routerInterviewPreperationV1;