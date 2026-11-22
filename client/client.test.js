import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { sendInquiry, requestAiResponse, sendFeedback } from "../app.js";

describe("SmartAssist Client API helpers", () => {
  it("posts inquiry payload to /inquiries", async () => {
    let calledUrl = "";
    let parsedBody = null;

    const mockFetch = async (url, options) => {
      calledUrl = url;
      parsedBody = JSON.parse(options.body);
      return {
        ok: true,
        json: async () => ({ inquiryId: "inq-123" }),
      };
    };

    const result = await sendInquiry("cust-101", "Where is my order?", "http://localhost:3000/api/v1", mockFetch);
    assert.equal(calledUrl, "http://localhost:3000/api/v1/inquiries");
    assert.deepEqual(parsedBody, { customerId: "cust-101", message: "Where is my order?" });
    assert.equal(result.inquiryId, "inq-123");
  });

  it("posts prompt to /ai/response and returns AI reply", async () => {
    const mockFetch = async () => ({
      ok: true,
      json: async () => ({ responseId: "resp-456", reply: "Your order is out for delivery." }),
    });

    const result = await requestAiResponse("inq-123", "Where is my order?", "http://localhost:3000/api/v1", mockFetch);
    assert.equal(result.responseId, "resp-456");
    assert.equal(result.reply, "Your order is out for delivery.");
  });

  it("throws on non-OK status for feedback", async () => {
    const mockFetch = async () => ({
      ok: false,
      status: 400,
    });

    await assert.rejects(
      () => sendFeedback("resp-456", "helpful", "http://localhost:3000/api/v1", mockFetch),
      /Feedback error \(400\)/
    );
  });
});
