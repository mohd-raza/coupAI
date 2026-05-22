#!/usr/bin/env python3
"""
Zero-dependency Development Server & CORS Proxy for COUP AI Arena Spectator.
Serves static files in the current directory and acts as a stateless local
proxy for the Azure OpenAI Service API.
"""

import http.server
import socketserver
import urllib.request
import urllib.error
import sys
import os
import json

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
                        key, val = line.split("=", 1)
                        key = key.strip()
                        val = val.strip()
                        if (val.startswith('"') and val.endswith('"')) or (val.startswith("'") and val.endswith("'")):
                            val = val[1:-1]
                        os.environ[key] = val
            print("[Server] Loaded environment configuration from .env")
        except Exception as e:
            print(f"[Server] Failed to parse .env file: {e}")


PORT = 8000

class ProxyHTTPRequestHandler(http.server.SimpleHTTPRequestHandler):
    def do_OPTIONS(self):
        # Allow CORS preflight requests
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, api-key, Authorization, x-endpoint, x-api-key")
        self.end_headers()

    def do_GET(self):
        if self.path == '/api/config':
            endpoint = os.environ.get("AZURE_OPENAI_ENDPOINT", "")
            key = os.environ.get("AZURE_OPENAI_KEY", "")
            deployment = os.environ.get("AZURE_OPENAI_DEPLOYMENT", "")
            api_version = os.environ.get("AZURE_OPENAI_API_VERSION", "")
            
            has_credentials = bool(endpoint and key)
            
            response_data = {
                "serverConfigured": has_credentials,
                "endpoint": endpoint,
                "deployment": deployment,
                "apiVersion": api_version
            }
            
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Access-Control-Allow-Origin", "*")
            self.end_headers()
            self.wfile.write(json.dumps(response_data).encode('utf-8'))
        else:
            super().do_GET()

    def end_headers(self):
        # Inject CORS headers for all standard static resource requests
        self.send_header("Access-Control-Allow-Origin", "*")
        super().end_headers()

    def do_POST(self):
        if self.path == '/api/openai/v1/chat/completions':
            # 1. Read custom headers from client or fall back to server environment variables
            target_endpoint = self.headers.get('x-endpoint') or os.environ.get('AZURE_OPENAI_ENDPOINT', '')
            api_key = self.headers.get('x-api-key') or os.environ.get('AZURE_OPENAI_KEY', '')

            if not target_endpoint or not api_key:
                self.send_response(400)
                self.send_header("Content-Type", "application/json")
                self.end_headers()
                self.wfile.write(b'{"error": "Missing required proxy configuration: x-endpoint and x-api-key headers are missing, and no server-side environment variables are set."}')
                return

            # Clean the endpoint and build the Azure REST completions URL
            target_endpoint = target_endpoint.strip().rstrip('/')
            url = f"{target_endpoint}/openai/v1/chat/completions"

            # 2. Retrieve request body
            content_length = int(self.headers.get('Content-Length', 0))
            post_data = self.rfile.read(content_length)

            print(f"\n[Proxy] Intercepted completions request.")
            print(f"[Proxy] Forwarding to: {url}")

            # 3. Formulate the outbound request to Azure
            req = urllib.request.Request(
                url,
                data=post_data,
                headers={
                    'Content-Type': 'application/json',
                    'api-key': api_key,
                    'Authorization': f'Bearer {api_key}'
                },
                method='POST'
            )

            # 4. Execute outbound fetch and proxy response back
            try:
                with urllib.request.urlopen(req, timeout=120) as response:
                    response_data = response.read()
                    
                    self.send_response(response.status)
                    # Forward key response headers
                    for key, val in response.headers.items():
                        if key.lower() not in ['content-length', 'transfer-encoding', 'connection', 'content-encoding']:
                            self.send_header(key, val)
                    self.end_headers()
                    self.wfile.write(response_data)
                    print(f"[Proxy] Successful response: HTTP {response.status}")
            except urllib.error.HTTPError as e:
                error_data = e.read()
                print(f"[Proxy] Target API returned error: HTTP {e.code}")
                try:
                    print(f"[Proxy] Error details: {error_data.decode('utf-8')}")
                except Exception:
                    pass
                
                self.send_response(e.code)
                for key, val in e.headers.items():
                    if key.lower() not in ['content-length', 'transfer-encoding', 'connection', 'content-encoding']:
                        self.send_header(key, val)
                self.end_headers()
                self.wfile.write(error_data)
            except Exception as e:
                print(f"[Proxy] Connection error: {e}")
                self.send_response(500)
                self.send_header("Content-Type", "application/json")
                self.end_headers()
                self.wfile.write(f'{{"error": "Proxy connection failed: {str(e)}"}}'.encode('utf-8'))
        else:
            # Fall back to standard static serving behavior
            super().do_POST()

def main():
    # Make sure we run in the workspace directory (where index.html is located)
    # The server starts and serves files from the current working directory of Python.
    load_env()
    
    # Respect PORT environment variable, default is 8000
    port = int(os.environ.get("PORT", PORT))
    
    handler = ProxyHTTPRequestHandler
    
    # Configure socket to allow quick port re-use on restart
    socketserver.TCPServer.allow_reuse_address = True
    
    try:
        with socketserver.TCPServer(("", port), handler) as httpd:
            print(f"==================================================")
            print(f"  COUP AI Spectator Development Server Active")
            print(f"  Local Address: http://localhost:{port}")
            print(f"==================================================")
            print(f"Serving static files and API CORS proxy...")
            
            # Print configuration info safely
            endpoint = os.environ.get("AZURE_OPENAI_ENDPOINT", "")
            key = os.environ.get("AZURE_OPENAI_KEY", "")
            if endpoint and key:
                print(f"[Config] Live Azure OpenAI proxy configured.")
                print(f"[Config] Endpoint: {endpoint}")
                print(f"[Config] Deployment: {os.environ.get('AZURE_OPENAI_DEPLOYMENT', 'gpt-5.2')}")
            else:
                print(f"[Config] Offline Mode. API keys missing. Fallback engine active.")
                print(f"[Config] To enable live models, copy .env.example to .env and configure.")
            print(f"==================================================")
            
            httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nStopping COUP AI Spectator Development Server.")
        sys.exit(0)
    except Exception as e:
        print(f"Failed to start server: {e}")
        sys.exit(1)

if __name__ == "__main__":
    main()
