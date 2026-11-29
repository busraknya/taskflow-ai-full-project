"""Test settings: the service refuses to start without a service token."""
import os

TEST_SERVICE_TOKEN = "test-service-token-0123456789abcdef0123456789"
os.environ.setdefault("ML_SERVICE_TOKEN", TEST_SERVICE_TOKEN)
AUTH_HEADERS = {"Authorization": f"Bearer {os.environ['ML_SERVICE_TOKEN']}"}
