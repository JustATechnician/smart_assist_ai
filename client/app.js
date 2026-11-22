export const DEFAULT_API_BASE_URL = "http://localhost:3000/api/v1";

export async function sendInquiry(customerId, message, baseUrl = DEFAULT_API_BASE_URL, fetchFn = fetch) {
  const res = await fetchFn(`${baseUrl}/inquiries`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ customerId, message }),
  });

  if (!res.ok) {
    throw new Error(`Inquiry error (${res.status})`);
  }
  return res.json();
}

export async function requestAiResponse(inquiryId, prompt, baseUrl = DEFAULT_API_BASE_URL, fetchFn = fetch) {
  const res = await fetchFn(`${baseUrl}/ai/response`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ inquiryId, prompt }),
  });

  if (!res.ok) {
    throw new Error(`AI generation error (${res.status})`);
  }
  return res.json();
}

export async function sendFeedback(responseId, rating, baseUrl = DEFAULT_API_BASE_URL, fetchFn = fetch) {
  const res = await fetchFn(`${baseUrl}/ai/feedback`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ responseId, rating }),
  });

  if (!res.ok) {
    throw new Error(`Feedback error (${res.status})`);
  }
  return res.json();
}

export function initClientUI(doc = globalThis.document, fetchFn = globalThis.fetch) {
  if (!doc) return;

  const form = doc.getElementById("inquiry-form");
  const chatWindow = doc.getElementById("chat-window");
  const customerIdInput = doc.getElementById("customer-id");
  const inquiryInput = doc.getElementById("inquiry-input");
  const sendBtn = doc.getElementById("send-btn");
  const statusBadge = doc.getElementById("status-badge");

  if (!form || !chatWindow || !customerIdInput || !inquiryInput || !sendBtn || !statusBadge) {
    return;
  }

  function appendMessage(text, sender, responseId = null) {
    const bubble = doc.createElement("div");
    bubble.className = `message ${sender === "user" ? "user-message" : "ai-message"}`;
    bubble.textContent = text;

    if (sender === "ai" && responseId) {
      const feedbackBar = doc.createElement("div");
      feedbackBar.className = "feedback-bar";

      ["helpful", "not_helpful"].forEach((rating) => {
        const btn = doc.createElement("button");
        btn.type = "button";
        btn.className = "feedback-btn";
        btn.textContent = rating === "helpful" ? "Helpful" : "Needs Work";
        btn.onclick = async () => {
          try {
            await sendFeedback(responseId, rating, DEFAULT_API_BASE_URL, fetchFn);
            feedbackBar.innerHTML = `<small>Feedback recorded (${rating})</small>`;
          } catch {
            feedbackBar.innerHTML = `<small>Failed to send feedback</small>`;
          }
        };
        feedbackBar.appendChild(btn);
      });

      bubble.appendChild(feedbackBar);
    }

    chatWindow.appendChild(bubble);
    chatWindow.scrollTop = chatWindow.scrollHeight;
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const customerId = customerIdInput.value.trim();
    const message = inquiryInput.value.trim();
    if (!message) return;

    appendMessage(message, "user");
    inquiryInput.value = "";
    sendBtn.disabled = true;

    try {
      const inquiryData = await sendInquiry(customerId, message, DEFAULT_API_BASE_URL, fetchFn);
      const aiData = await requestAiResponse(
        inquiryData.inquiryId || "temp-id",
        message,
        DEFAULT_API_BASE_URL,
        fetchFn
      );

      statusBadge.textContent = "Gateway Ready";
      statusBadge.className = "status online";
      appendMessage(
        aiData.reply || aiData.response || "No response payload returned.",
        "ai",
        aiData.responseId || inquiryData.inquiryId
      );
    } catch (err) {
      statusBadge.textContent = "Gateway Unreachable";
      statusBadge.className = "status error";
      appendMessage(`Error: ${err.message}. Ensure the gateway is running on port 3000.`, "ai");
    } finally {
      sendBtn.disabled = false;
      inquiryInput.focus();
    }
  });
}

if (typeof document !== "undefined") {
  initClientUI(document, fetch);
}
