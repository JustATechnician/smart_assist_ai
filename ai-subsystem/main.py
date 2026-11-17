"""First milestone: a small HTTP service for the SmartAssist AI subsystem.

This is a deterministic FAQ prototype, not an ONNX model or generative AI.
The endpoint contract is PROPOSED and needs agreement with the gateway team.
"""

from fastapi import FastAPI
from pydantic import BaseModel, Field, field_validator

app = FastAPI(title="SmartAssist AI Subsystem", version="0.1.0")


class InferRequest(BaseModel):
    question: str = Field(min_length=1, description="Customer's question")

    @field_validator("question")
    @classmethod
    def reject_blank_question(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Question must not be blank")
        return value


class InferResponse(BaseModel):
    answer: str | None
    confidence: float
    needs_human: bool
    source: str | None


@app.get("/health")
def health_check() -> dict[str, str]:
    """Simple check that the Python web service is running."""
    return {"status": "ok"}


@app.post("/infer", response_model=InferResponse)
def infer(request: InferRequest) -> InferResponse:
    """Respond to one example FAQ; escalate anything else.

    The demo confidence is a *fixed match indicator*, not model confidence.
    Do not use it as a real-world threshold for AI reliability.
    """
    question = request.question.casefold()

    if "password" in question and ("reset" in question or "forgot" in question):
        return InferResponse(
            answer=(
                "Demo answer: Use the password-reset option on the sign-in page. "
                "Check your organization's official support instructions."
            ),
            confidence=1.0,
            needs_human=False,
            source="demo_faq",
        )

    return InferResponse(
        answer=None,
        confidence=0.0,
        needs_human=True,
        source=None,
    )
