import { describe, expect, it } from "vitest";
import { getResponseErrorMessage, mapHttpErrorMessage } from "./http-error";
import { isActive, isBottomNavItemActive, moreNav, primaryNav } from "./navigation";

describe("http-error helpers", () => {
  it("maps 401, 429, 503, and 5xx responses into calm user-facing messages", () => {
    expect(mapHttpErrorMessage(401, "Fallback")).toContain("session ended");
    expect(mapHttpErrorMessage(429, "Fallback")).toContain("pause a moment");
    expect(mapHttpErrorMessage(503, "Fallback", "internal-db-host")).toBe("This service is temporarily paused right now. Please try again shortly.");
    expect(mapHttpErrorMessage(500, "Fallback", "Internal stack trace")).toContain("Something went wrong on our side");
    expect(mapHttpErrorMessage(400, "Fallback", "Please pick a valid option.")).toBe("Please pick a valid option.");
    expect(mapHttpErrorMessage(400, "Fallback")).toBe("Fallback");
  });

  it("extracts error or message fields cleanly from API responses", () => {
    expect(getResponseErrorMessage({ status: 403 }, { message: "Signups disabled" }, "Fallback")).toBe(
      "Signups disabled",
    );
    expect(getResponseErrorMessage({ status: 422 }, { error: "Handle taken" }, "Fallback")).toBe("Handle taken");
    expect(getResponseErrorMessage({ status: 404 }, undefined, "Not found")).toBe("Not found");
  });
});

describe("mobile bottom navigation active-state matching", () => {
  it("keeps More active on secondary routes without altering desktop sidebar active rules", () => {
    expect(isBottomNavItemActive("/mood", moreNav)).toBe(true);
    expect(isBottomNavItemActive("/support-circles/abc", moreNav)).toBe(true);
    expect(isBottomNavItemActive("/play", moreNav)).toBe(true);
    expect(isBottomNavItemActive("/challenges", moreNav)).toBe(true);
    expect(isBottomNavItemActive("/support/urgent", moreNav)).toBe(true);
    expect(isBottomNavItemActive("/moderation", moreNav)).toBe(true);
    expect(isBottomNavItemActive("/home", moreNav)).toBe(false);
    expect(isBottomNavItemActive("/journal", primaryNav[3])).toBe(true);

    // Desktop sidebar More item should remain strictly matched to /more
    expect(isActive("/mood", moreNav)).toBe(false);
    expect(isActive("/more", moreNav)).toBe(true);
  });
});
