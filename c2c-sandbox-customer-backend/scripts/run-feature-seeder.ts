// import dotenv from "dotenv";
// dotenv.config();

import { Sequelize } from "sequelize-typescript";
import {
  DATABASE_HOST,
  DATABASE_NAME,
  DATABASE_PASSWORD,
  DATABASE_USERNAME,
  DATABASE_PORT,
  NODE_ENV,
} from "../src/config/env";
import { Feature } from "../src/models/v1/feature.model";
import { getServiceLogger } from "../src/utils/createLogger";
import { seedFeatures, reseedFeatures } from "../src/seeders/feature.seeder";

const logger = getServiceLogger("run-seeder");

const main = async () => {
  try {
    const args = process.argv.slice(2);
    const shouldReseed = args.includes("--reseed") || args.includes("-r");

    // Create a dedicated Sequelize instance with ONLY the Feature model
    const sequelize =
      NODE_ENV !== "local"
        ? new Sequelize({
            database: DATABASE_NAME,
            username: DATABASE_USERNAME,
            password: DATABASE_PASSWORD,
            host: DATABASE_HOST,
            port: DATABASE_PORT,
            dialect: "postgres",
            logging: false,
            models: [Feature],
            dialectOptions: {
              ssl: {
                require: true,
                rejectUnauthorized: false,
              },
              statement_timeout: 30000,
            },
            pool: {
              max: 5,
              min: 0,
              acquire: 30000,
              idle: 10000,
            },
          })
        : new Sequelize({
            database: DATABASE_NAME,
            username: DATABASE_USERNAME,
            password: DATABASE_PASSWORD,
            host: DATABASE_HOST,
            port: DATABASE_PORT,
            dialect: "postgres",
            logging: false,
            models: [Feature],
            pool: {
              max: 5,
              min: 0,
              acquire: 30000,
              idle: 10000,
            },
          });

    logger.info("Connecting to database...");
    await sequelize.authenticate();
    logger.info("Database connected");

    // Sync the features table
    logger.info("Syncing features table...");
    await sequelize.sync({ alter: false });

    if (shouldReseed) {
      logger.info("Running reseed (delete all + recreate)...");
      await reseedFeatures([]);
    } else {
      logger.info("Running seed (only if empty)...");
      await seedFeatures([]);
    }

    logger.info("Done!");
    await sequelize.close();
    process.exit(0);
  } catch (error: any) {
    logger.error(`Seeder failed: ${error.message}`);
    process.exit(1);
  }
};

main();