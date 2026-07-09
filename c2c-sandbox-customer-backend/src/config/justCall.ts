import axios, { AxiosInstance } from "axios";
import { getServiceLogger } from "../utils/createLogger";
import { JUSTCALL_API_KEY, JUSTCALL_API_SECRET } from "./env";

const logger = getServiceLogger("justcall");

const JUSTCALL_BASE_URL = "https://api.justcall.io/v2.1";
const JUSTCALL_V1_URL = "https://api.justcall.io/v1";

let justCallClient: AxiosInstance | null = null;
let justCallClientV1: AxiosInstance | null = null;

export const getJustCallClient = (): AxiosInstance => {
  if (justCallClient) return justCallClient;

  if (!JUSTCALL_API_KEY || !JUSTCALL_API_SECRET) {
    throw new Error(
      "JustCall API credentials are missing from environment variables",
    );
  }

  const authToken = Buffer.from(
    `${JUSTCALL_API_KEY}:${JUSTCALL_API_SECRET}`,
  ).toString("base64");

  justCallClient = axios.create({
    baseURL: JUSTCALL_BASE_URL,
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      Authorization: `Basic ${authToken}`,
    },
  });

  // Log every request
  justCallClient.interceptors.request.use((config) => {
    logger.info(`JustCall → ${config.method?.toUpperCase()} ${config.url}`);
    return config;
  });

  // Log every response / error
  justCallClient.interceptors.response.use(
    (response) => {
      logger.info(`JustCall ← ${response.status} ${response.config.url}`);
      return response;
    },
    (error) => {
      logger.error(
        `JustCall error on ${error.config?.url}: ${error.response?.data?.message || error.message}`,
      );
      return Promise.reject(error);
    },
  );

  logger.info("✅ JustCall client initialized");
  return justCallClient;
};

export const getJustCallClientV1 = (): AxiosInstance => {
  if (justCallClientV1) return justCallClientV1;

  if (!JUSTCALL_API_KEY || !JUSTCALL_API_SECRET) {
    throw new Error(
      "JustCall API credentials are missing from environment variables",
    );
  }

  const authToken = Buffer.from(
    `${JUSTCALL_API_KEY}:${JUSTCALL_API_SECRET}`,
  ).toString("base64");

  justCallClientV1 = axios.create({
    baseURL: JUSTCALL_V1_URL,
    headers: {
      Authorization: `${JUSTCALL_API_KEY}:${JUSTCALL_API_SECRET}`, // ← not Bearer
      Accept: "application/json",
    },
  });

  // Log every request
  justCallClientV1.interceptors.request.use((config) => {
    logger.info(`JustCall → ${config.method?.toUpperCase()} ${config.url}`);
    return config;
  });

  // Log every response / error
  justCallClientV1.interceptors.response.use(
    (response) => {
      logger.info(`JustCall ← ${response.status} ${response.config.url}`);
      return response;
    },
    (error) => {
      logger.error(
        `JustCall error on ${error.config?.url}: ${error.response?.data?.message || error.message}`,
      );
      return Promise.reject(error);
    },
  );

  logger.info("✅ JustCall client initialized");
  return justCallClientV1;
};
