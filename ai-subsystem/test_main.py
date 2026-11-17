"""Smoke tests for the first FastAPI milestone."""

from fastapi.testclient import TestClient
from main import app

client = TestClient(app)


def test_health_check():
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_known_demo_question():
    response = client.post("/infer", json={"question": "How do I reset my password?"})
    assert response.status_code == 200
    body = response.json()
    assert body["needs_human"] is False
    assert body["source"] == "demo_faq"
    assert "Demo answer" in body["answer"]


def test_unknown_question_escalates():
    response = client.post("/infer", json={"question": "Why was I charged twice?"})
    assert response.status_code == 200
    assert response.json() == {
        "answer": None,
        "confidence": 0.0,
        "needs_human": True,
        "source": None,
    }


def test_blank_question_rejected():
    response = client.post("/infer", json={"question": "   "})
    assert response.status_code == 422


def test_missing_question_rejected():
    response = client.post("/infer", json={})
    assert response.status_code == 422
