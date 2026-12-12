CREATE TABLE "api_rate_limits" (
	"key" text PRIMARY KEY NOT NULL,
	"hit_count" integer NOT NULL,
	"window_started" timestamp with time zone NOT NULL
);
