import assert from "node:assert/strict";
import test from "node:test";
import {
  getCommunityReportActions,
  getGlobalCircleReportActions,
  getLocalCircleReportActions,
  isHighImpactCommunityAction,
  isHighImpactGlobalCircleAction,
  isHighImpactLocalCircleAction,
  mapModerationRpcErrorStatus,
  validateCommunityModerationPayload,
  validateGlobalCircleModerationPayload,
  validateLocalCircleModerationPayload,
} from "../src/lib/community/moderation-helpers";

test("community and circle moderation payload pairing rejects mismatched combinations", () => {
  assert.equal(validateCommunityModerationPayload("hide_post", "post").ok, true);
  assert.equal(validateCommunityModerationPayload("hide_post", "comment").ok, false);
  assert.equal(validateCommunityModerationPayload("dismiss_report", "user").ok, false);

  const circleId = "11111111-1111-4111-8111-111111111111";
  const otherId = "22222222-2222-4222-8222-222222222222";
  assert.equal(validateGlobalCircleModerationPayload("archive_circle", "circle", circleId, circleId).ok, true);
  assert.equal(validateGlobalCircleModerationPayload("archive_circle", "circle", otherId, circleId).ok, false);
  assert.equal(validateLocalCircleModerationPayload("escalate_report", "circle_report").ok, true);
  assert.equal(validateLocalCircleModerationPayload("escalate_report", "circle_post").ok, false);
});

test("closed reports omit dismiss/under-review actions across community and circle queues", () => {
  assert.deepEqual(
    getCommunityReportActions({
      targetType: "comment",
      targetStatus: "removed",
      reportStatus: "actioned",
    }),
    [],
  );

  assert.deepEqual(
    getGlobalCircleReportActions({
      targetType: "circle_post",
      reportStatus: "dismissed",
      targetStatus: "approved",
      circleArchived: false,
    }),
    [],
  );

  assert.deepEqual(
    getLocalCircleReportActions({
      targetType: "circle_post",
      reportStatus: "actioned",
      escalatedToGlobal: false,
      targetStatus: "hidden",
    }),
    [{ value: "restore_content", label: "Restore hidden post" }],
  );
});

test("high-impact confirmations and HTTP status mapping handle concurrency and auth failures", () => {
  assert.equal(isHighImpactCommunityAction("remove_content"), true);
  assert.equal(isHighImpactCommunityAction("suspend_account"), true);
  assert.equal(isHighImpactGlobalCircleAction("archive_circle"), true);
  assert.equal(isHighImpactLocalCircleAction("remove_content"), true);

  assert.equal(mapModerationRpcErrorStatus("Report already closed"), 409);
  assert.equal(mapModerationRpcErrorStatus("Forbidden: moderator role required"), 403);
  assert.equal(mapModerationRpcErrorStatus("Circle member not found"), 404);
  assert.equal(mapModerationRpcErrorStatus("hide_post requires target_type post"), 400);
  assert.equal(mapModerationRpcErrorStatus("Database connection dropped"), 500);
});
