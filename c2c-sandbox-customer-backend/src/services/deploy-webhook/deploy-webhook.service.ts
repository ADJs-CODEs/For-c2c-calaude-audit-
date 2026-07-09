import crypto from "crypto";
import { spawn } from "child_process";
// import path from "path"; // No longer needed
// import fs from "fs";     // No longer needed
import { getServiceLogger } from "../../utils/createLogger";
import { GITHUB_SECRET } from "../../config/env";

// 1. IMPORT THE CONFIG DIRECTLY
import { reposConfig } from "../../config/repos";

const logger = getServiceLogger("deploy-webhook-service");

export const verifyGithubSignature = (
  rawBody: string,
  signature: string,
): boolean => {
  const hmac = crypto.createHmac("sha256", GITHUB_SECRET);
  const digest = Buffer.from(
    "sha256=" + hmac.update(rawBody).digest("hex"),
    "utf8",
  );
  const checksum = Buffer.from(signature, "utf8");
  return (
    checksum.length === digest.length &&
    crypto.timingSafeEqual(digest, checksum)
  );
};

export const triggerDeployment = (initiative: string, branch: string): void => {
  const repoConfig = reposConfig[initiative as keyof typeof reposConfig];

  if (!repoConfig || !repoConfig[branch as keyof typeof repoConfig]) {
    throw new Error(
      `Automation not configured for ${initiative} on branch ${branch}`,
    );
  }

  const port = repoConfig[branch as keyof typeof repoConfig];
  const isBackend = initiative.includes("backend");
  const scriptPath = isBackend
    ? "/opt/webhook/deploy-backend.sh"
    : "/opt/webhook/deploy-frontend.sh";

  const child = spawn(scriptPath, [initiative, branch, port], {
    detached: true,
    stdio: "ignore", // ← don't pipe stdio, fully independent
  });

  child.unref(); // ✅ parent doesn't wait for child
  logger.info(`🚀 Deployment triggered (detached): ${initiative} ${branch}`);
};
