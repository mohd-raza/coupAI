import os
import time
from openai import OpenAI

def load_env(env_path=".env"):
    """Loads environment variables from a local .env file if it exists."""
    if os.path.exists(env_path):
        try:
            with open(env_path, "r", encoding="utf-8") as f:
                for line in f:
                    line = line.strip()
                    if not line or line.startswith("#"):
                        continue
                    if "=" in line:
                        key_val = line.split("=", 1)
                        k = key_val[0].strip()
                        v = key_val[1].strip()
                        if (v.startswith('"') and v.endswith('"')) or (v.startswith("'") and v.endswith("'")):
                            v = v[1:-1]
                        os.environ[k] = v
            print("[Test] Loaded environment configuration from .env")
        except Exception as e:
            print(f"[Test] Failed to parse .env file: {e}")

# Load environment configuration
load_env()

# Configuration
key = os.environ.get("AZURE_OPENAI_KEY", "")
endpoint = os.environ.get("AZURE_OPENAI_ENDPOINT", "")
DEPLOYMENT = os.environ.get("AZURE_OPENAI_DEPLOYMENT", "gpt-5.2")
REASONING_EFFORT = "medium"
TEST_PROMPT = "Explain in one paragraph why dynamic programming is more efficient than naive recursion for the Fibonacci sequence."

if not key or not endpoint:
    print("================================================================")
    print("❌ ERROR: Azure OpenAI Key or Endpoint is not configured.")
    print("================================================================")
    print("Please copy .env.example to .env and fill in your credentials:")
    print("  AZURE_OPENAI_ENDPOINT=https://your-resource.cognitiveservices.azure.com/")
    print("  AZURE_OPENAI_KEY=your-api-key")
    print("================================================================")
    exit(1)

endpoint = endpoint.rstrip("/") + "/"
base_url = f"{endpoint}openai/v1"

print(f"Endpoint : {endpoint}")
print(f"Base URL : {base_url}")
print(f"Deployment: {DEPLOYMENT}")
print(f"reasoning_effort: {REASONING_EFFORT}")
print("-" * 60)

client = OpenAI(api_key=key, base_url=base_url, timeout=180.0)

print(f"Sending request to {DEPLOYMENT}...")
t0 = time.time()

try:
    resp = client.chat.completions.create(
        model=DEPLOYMENT,
        messages=[{"role": "user", "content": TEST_PROMPT}],
        reasoning_effort=REASONING_EFFORT,
    )
    elapsed = time.time() - t0

    content = resp.choices[0].message.content or ""
    print(f"\nResponse ({elapsed:.1f}s):")
    print("-" * 60)
    print(content)
    print("-" * 60)

    usage = resp.usage
    if usage:
        print(f"\nToken usage:")
        print(f"  Prompt tokens    : {usage.prompt_tokens}")
        print(f"  Completion tokens: {usage.completion_tokens}")
        print(f"  Total tokens     : {usage.total_tokens}")
    print("\nTest passed!")
except Exception as e:
    print(f"Error during API call: {e}")
