import { config } from "dotenv";
import { defineConfig } from "drizzle-kit";

// Credentials come from the environment only — never hardcode them here.
// `.env.local` wins over `.env`, matching Next.js precedence.
config({ path: ".env.local" });
config({ path: ".env" });

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schema.ts",
  out: "./drizzle", // versioned SQL migrations, committed to git
  dbCredentials: {
    // Not needed for `generate`; required for `migrate`. drizzle-kit reports a
    // clear error if it is missing when a command needs it.
    url: process.env.DATABASE_URL ?? "",
  },
  strict: true,
  verbose: true,
});
