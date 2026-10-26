import { db, pool } from "../server/db";
import { growthReviewQuery, activationProgressQuery, growthLimitations } from "../server/growthReview";
import { growthOverviewSchema, activationProgressSchema } from "../client/src/lib/growth-progress";
try {
  const result = await db.execute(growthReviewQuery(process.env.FAYAFLEX_OWNER_USER_ID?.trim() || "", new Date()));
  growthOverviewSchema.parse({ ...(result.rows[0].report as object), limitations: growthLimitations });
  const progress = await db.execute(activationProgressQuery("nonexistent-test-user"));
  activationProgressSchema.parse(progress.rows[0]);
  console.log("PASS: read-only development SQL and frontend response contracts");
} finally {
  await pool.end();
}
