import { Op, WhereOptions } from "sequelize";
import { Application } from "../models/v1/application.model";
import { Credentials } from "../models/v1/credentials.model";
import { getServiceLogger } from "../utils/createLogger";
import ErrorHandler from "../utils/errorHandler";

const logger = getServiceLogger("application-service");

export interface ApplicationFilters {
  status?: string;
  category?: string;
  aggregator?: string;
}

export interface GetMyApplicationsResult {
  applications: Application[];
  totalCount: number;
  page: number;
  limit: number;
  totalPages: number;
}

/**
 * Fetch all applications for the authenticated user with pagination and optional filters.
 * column that should how [Location, id, Requestor client_name, date-created, internal, external, all words, category, job title, status, application mode, jobid, job type date advertised]
 */
export const handleGetMyApplications = async (
  userId: string,
  filters: ApplicationFilters = {},
): Promise<GetMyApplicationsResult> => {
  if (!userId) {
    throw new ErrorHandler("Invalid user ID", 400);
  }

  // Applications are linked to a user's credential(s) via Application.client_id, which
  // holds a Credentials.id (not the User id). So first resolve the user's credential
  // id(s) from the credentials table, then query applications by those id(s).
  const credentials = await Credentials.findAll({
    where: { clientId: userId, isDeleted: false },
    attributes: ["id"],
  });

  const credentialIds = credentials.map((c) => c.id);

  if (credentialIds.length === 0) {
    logger.info(`No credentials found for user: ${userId}`);
    return { applications: [], totalCount: 0, page: 1, limit: 0, totalPages: 1 };
  }

  const where: WhereOptions = {
    client_id: { [Op.in]: credentialIds },
    isDeleted: false,
  };

  if (filters.status) {
    (where as any).Status = filters.status;
  }

  if (filters.category && filters.category !== "All") {
    (where as any).Category = filters.category;
  }

  if (filters.aggregator) {
    (where as any).Internal_Jobsite = { [Op.iLike]: filters.aggregator };
  }

  // Pagination removed: fetch all of the user's applications in a single query.
  // Using findAll (instead of findAndCountAll) also drops the separate COUNT query.
  const applications = await Application.findAll({
    where,
    attributes: [
      "id",
      "Location",
      "Requestor",
      "Client",
      "Timestamp",
      "Internal_Jobsite",
      "External_Jobsite",
      "All_Words",
      "Category",
      "Job_Title",
      "Status",
      "Application_Mode",
      "JobId",
      "Job_Type",
      "Date_Advertised",
    ],
    order: [["Timestamp", "DESC"]],
  });

  const totalCount = applications.length;

  logger.info(
    `Retrieved all ${totalCount} applications for user: ${userId} across ${credentialIds.length} credential(s)`,
  );

  return { applications, totalCount, page: 1, limit: totalCount, totalPages: 1 };
};
