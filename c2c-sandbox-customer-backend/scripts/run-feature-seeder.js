// Simple seeder script that uses raw SQL (bypasses sequelize-typescript decorator issues)
const { Client } = require('pg');
const path = require('path');

// Load .env
try {
  const envPath = path.join(__dirname, '..', '.env');
  const envLocalPath = path.join(__dirname, '..', '.env.local');
  const fs = require('fs');
  if (fs.existsSync(envLocalPath)) {
    const envContent = fs.readFileSync(envLocalPath, 'utf-8');
    envContent.split('\n').forEach(line => {
      const trimmed = line.trim();
      if (trimmed && !trimmed.startsWith('#')) {
        const eqIdx = trimmed.indexOf('=');
        if (eqIdx > 0) {
          const key = trimmed.slice(0, eqIdx).trim();
          const val = trimmed.slice(eqIdx + 1).trim();
          if (!process.env[key]) process.env[key] = val;
        }
      }
    });
  }
  if (fs.existsSync(envPath)) {
    const envContent = fs.readFileSync(envPath, 'utf-8');
    envContent.split('\n').forEach(line => {
      const trimmed = line.trim();
      if (trimmed && !trimmed.startsWith('#')) {
        const eqIdx = trimmed.indexOf('=');
        if (eqIdx > 0) {
          const key = trimmed.slice(0, eqIdx).trim();
          const val = trimmed.slice(eqIdx + 1).trim();
          if (!process.env[key]) process.env[key] = val;
        }
      }
    });
  }
} catch (e) {
  console.warn('Could not load .env file:', e.message);
}

const {
  DB_NAME,
  DB_USER,
  DB_PASSWORD,
  DB_HOST,
  DB_PORT,
  DATABASE_URL,
  NODE_ENV,
} = process.env;

const isLocal = NODE_ENV === 'local';

const subscriptionPlans = [
  {
    title: "Free", tier: "Free", price: 0.0,
    jobApplications: 1, cvResumeRequests: 0, screeningPrep: 0, interviewPrep: 0, resumeDevelopment: 0,
    validityPeriod: "1 month", pauseOptionMonths: 0,
    subscriptionBreak: "1 month Subscription With 0 months Pause Option",
    profileLimit: 1, isTopUp: false,
    description: "Free tier with limited features for trial users", isActive: true,
  },
  {
    title: "Copper", tier: "Copper", price: 500.0,
    jobApplications: 1, cvResumeRequests: 0, screeningPrep: 0, interviewPrep: 0, resumeDevelopment: 0,
    validityPeriod: "12 months", pauseOptionMonths: 6,
    subscriptionBreak: "Subscription Top-up Upgrade (Additional Profile Bolt-On that inherits predecessor privileges)",
    profileLimit: 1, isTopUp: true,
    description: "Subscription Top-up Upgrade - Additional Profile Bolt-On that inherits predecessor privileges", isActive: true,
  },
  {
    title: "Bronze", tier: "Bronze", price: 700.0,
    jobApplications: 1, cvResumeRequests: 1, screeningPrep: 0, interviewPrep: 0, resumeDevelopment: 1,
    validityPeriod: "6 months", pauseOptionMonths: 0,
    subscriptionBreak: "6 months Subscription With 0 months Pause Option Before Duration Hard End Date",
    profileLimit: 1, isTopUp: false,
    description: "Bronze Plan - 6 months subscription with 1 CV/Resume Uplift/Re-development Request and 1 Client Profile Application", isActive: true,
  },
  {
    title: "Coral", tier: "Coral", price: 850.0,
    jobApplications: 1, cvResumeRequests: 1, screeningPrep: 1, interviewPrep: 1, resumeDevelopment: 1,
    validityPeriod: "6 months", pauseOptionMonths: 0,
    subscriptionBreak: "6 months Subscription With 0 months Pause Option Before Duration Hard End Date",
    profileLimit: 1, isTopUp: false,
    description: "Coral Plan - 6 months subscription with screening prep, interview prep, and resume development", isActive: true,
  },
  {
    title: "Silver", tier: "Silver", price: 1000.0,
    jobApplications: 1, cvResumeRequests: 1, screeningPrep: 0, interviewPrep: 0, resumeDevelopment: 1,
    validityPeriod: "12 months", pauseOptionMonths: 6,
    subscriptionBreak: "12 Months Subscription With 6 months Pause Option Before Duration Hard End Date",
    profileLimit: 1, isTopUp: false,
    description: "Silver Plan - 12 months subscription with 6 months pause option, 1 CV/Resume Uplift/Re-development Request and 1 Client Profile Application", isActive: true,
  },
  {
    title: "Gold", tier: "Gold", price: 1200.0,
    jobApplications: 2, cvResumeRequests: 1, screeningPrep: 0, interviewPrep: 0, resumeDevelopment: 1,
    validityPeriod: "12 months", pauseOptionMonths: 0,
    subscriptionBreak: "12 months Subscription With 0 months Pause Option Before Duration Hard End Date",
    profileLimit: 2, isTopUp: false,
    description: "Gold Plan - 12 months subscription with 1 CV/Resume Uplift/Re-development Request and 2 Client Profile Applications", isActive: true,
  },
  {
    title: "Emerald", tier: "Emerald", price: 1500.0,
    jobApplications: 2, cvResumeRequests: 2, screeningPrep: 1, interviewPrep: 1, resumeDevelopment: 2,
    validityPeriod: "12 months", pauseOptionMonths: 6,
    subscriptionBreak: "12 months Subscription With 6 months Pause Option Before Duration Hard End Date",
    profileLimit: 2, isTopUp: false,
    description: "Emerald Plan - 12 months subscription with 2 CV/Resume Uplift/Re-development Requests, 2 Client Profile Applications, screening and interview prep", isActive: true,
  },
  {
    title: "Platinum", tier: "Platinum", price: 1500.0,
    jobApplications: 2, cvResumeRequests: 1, screeningPrep: 0, interviewPrep: 0, resumeDevelopment: 1,
    validityPeriod: "12 months", pauseOptionMonths: 6,
    subscriptionBreak: "12 months Subscription With 6 months Pause Option Before Duration Hard End Date",
    profileLimit: 2, isTopUp: false,
    description: "Platinum Plan - 12 months subscription with 6 months pause option, 1 CV/Resume Uplift/Re-development Request and 2 Client Profile Applications", isActive: true,
  },
];

async function main() {
  const args = process.argv.slice(2);
  const shouldReseed = args.includes('--reseed') || args.includes('-r');

  const client = new Client(
    DATABASE_URL
      ? { connectionString: DATABASE_URL, ssl: isLocal ? false : { rejectUnauthorized: false } }
      : {
          host: DB_HOST || 'localhost',
          port: parseInt(DB_PORT || '5432'),
          database: DB_NAME || 'c2c',
          user: DB_USER || 'postgres',
          password: DB_PASSWORD || '',
          ssl: isLocal ? false : { rejectUnauthorized: false },
        }
  );

  try {
    console.log('Connecting to database...');
    await client.connect();
    console.log('Database connected');

    if (shouldReseed) {
      console.log('Deleting all existing features...');
      await client.query('DELETE FROM features');
      console.log('Existing features deleted');
    } else {
      // Check if features already exist
      const { rows } = await client.query('SELECT COUNT(*) as count FROM features');
      const count = parseInt(rows[0].count);
      if (count > 0) {
        console.log(`Features already seeded (${count} records found). Skipping seed.`);
        console.log('Use --reseed (or -r) to delete and re-seed.');
        return;
      }
    }

    // Insert each plan
    const insertSQL = `
      INSERT INTO features (
        id, title, tier, price, "jobApplications", "cvResumeRequests",
        "screeningPrep", "interviewPrep", "resumeDevelopment",
        "validityPeriod", "pauseOptionMonths", "subscriptionBreak",
        "profileLimit", "isTopUp", description, "isActive", "locationIds",
        "createdAt", "updatedAt"
      ) VALUES (
        gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7, $8,
        $9, $10, $11, $12, $13, $14, $15, ARRAY[]::uuid[],
        NOW(), NOW()
      )
    `;

    for (const plan of subscriptionPlans) {
      await client.query(insertSQL, [
        plan.title, plan.tier, plan.price,
        plan.jobApplications, plan.cvResumeRequests,
        plan.screeningPrep, plan.interviewPrep, plan.resumeDevelopment,
        plan.validityPeriod, plan.pauseOptionMonths, plan.subscriptionBreak,
        plan.profileLimit, plan.isTopUp, plan.description, plan.isActive,
      ]);
      console.log(`  Created plan: ${plan.title} - $${plan.price} AUD (${plan.validityPeriod})`);
    }

    console.log(`Successfully seeded ${subscriptionPlans.length} subscription plans`);
    console.log('Done!');
  } catch (err) {
    console.error('Seeder failed:', err.message);
    if (err.message.includes('relation "features" does not exist')) {
      console.error('\nThe "features" table does not exist. Please run the server first to sync the database schema.');
    }
    process.exit(1);
  } finally {
    await client.end();
  }
}

main();
// </write_to_file>
// <task_progress>
// - [x] Read the seeder file to understand its purpose
// - [x] Check package.json for available scripts and dependencies
// - [x] Check database config to understand how to bootstrap the seeder
// - [x] Look at server.ts entry point for initialization patterns
// - [x] Check Sequelize setup to understand model registration
// - [x] Create the seeder runner script (TypeScript with sequelize-typescript had decorator issues)
// - [x] Switch to plain JavaScript runner using pg driver directly
// - [ ] Execute the seeder
// </task_progress>
// </execute_button>