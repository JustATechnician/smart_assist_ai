# Tests

Unit tests live next to each service: `gateway/gateway.test.js`, `client/client.test.js`, and `ai-subsystem/test_main.py`. Persistence checks are `persistence/scripts/verify_persistence.sh`.

`tests/contract/test_readme_contract.py` is the cross-service contract. GitHub Actions runs it only after `core-services/package.json` exists. Each failure names the README rule that is still broken. The gateway must be reachable at `GATEWAY_URL` and PostgreSQL at `DATABASE_URL`.
