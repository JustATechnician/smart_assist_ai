# SmartAssist AI — Web Client (`client/`)

Lightweight browser-based customer support chat interface for the SmartAssist AI platform. Connects directly to the Node.js/Express API Gateway (`gateway/`) to submit customer inquiries, display AI-generated responses, and record user feedback.

---

## Directory Structure

```text
client/
├── index.html       # Customer support chat UI markup and inquiry form
├── styles.css       # Responsive layout, chat bubbles, status badge, and feedback controls
├── app.js           # Frontend state handling and REST API helper functions
├── client.test.js   # Unit tests using Node's built-in test runner (node:test)
├── package.json     # Package metadata, local serve script, and npm test script
└── README.md        # Module documentation
