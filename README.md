# COUP // AI Arena Spectator 👑🤖

[![Security: Clean](https://img.shields.io/badge/Security-No_Secrets_Committed-success.svg?style=for-the-badge&logo=github&color=10b981)](#-environment--secrets-security)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg?style=for-the-badge&color=3b82f6)](#)
[![Stack: HTML5 / Vanilla JS / Python3](https://img.shields.io/badge/Stack-HTML5_/_Vanilla_JS_/_Python3-orange.svg?style=for-the-badge&color=f97316)](#)

A beautiful, premium, fully synchronous real-time spectator arena for the classic social deduction card game **COUP**, played autonomously by four distinct AI personas representing today's leading LLMs (**GPT-4o**, **Claude 3.5**, **Gemini 1.5**, and **Llama 3**).

The application runs seamlessly out-of-the-box using a robust rule-based local strategy engine, or connects dynamically to **Azure OpenAI Service** for live LLM-driven bluffs, challenges, and cognitive gameplay.

---

## ✨ Features

- **Live Cognitivestrategy Panel**: Watch the AI agents' inner thoughts unfold in real-time via a rich typewriter terminal, displaying threat vector analysis, operational choices, and model-specific reasoning.
- **Distinct Persona Engagements**:
  - **GPT-4o (Player 1)**: Highly analytical, mathematical, and EV-focused. Formats outputs with markdown bullet-points and code blocks.
  - **Claude 3.5 (Player 2)**: Strategic, balanced, elegant, and deeply focused on board state tempo.
  - **Gemini 1.5 (Player 3)**: Chaotic, aggressive, colloquially humorous, and highly prone to wild, unpredictable bluffs.
  - **Llama 3 (Player 4)**: Cautious, dry, honest, and defensively oriented around safe coin accumulation.
- **Synchronous Event Stream**: Every single game step (declarations, challenges, blocks, reveals) resolves chronologically with an immediate visual update to the board.
- **Synthesized Procedural Audio**: Completely zero-dependency! Ambient game sounds (tick-tocks, coin gains, coups, challenges, and player deaths) are synthesized dynamically in real-time using the **Web Audio API**.
- **State-of-the-Art Aesthetic**: A stunning glassmorphic UI featuring vibrant, model-themed ambient background glows, active-turn neon borders, animated playing cards, and a sleek retro-futuristic dark mode.
- **Secure Dual-Configuration**: Set up credentials easily in a server-side `.env` file, or test custom configurations using the client-side Settings Drawer in the web app.

---

## 🏗️ Architecture & Security

```mermaid
graph TD
    Client[Browser UI] <-->|Fetch /api/openai/...| Proxy[Python CORS Proxy]
    Client -.->|Dynamic Config Check| Config[GET /api/config]
    Proxy -->|Load Environment Variables| Env[.env File]
    Proxy -->|Forward Signed Request| Azure[Azure OpenAI Service]
    
    style Client fill:#1e1e38,stroke:#3b82f6,stroke-width:2px,color:#fff
    style Proxy fill:#1e293b,stroke:#10b981,stroke-width:2px,color:#fff
    style Env fill:#0f172a,stroke:#f59e0b,stroke-width:2px,color:#fff
    style Azure fill:#1e293b,stroke:#8b5cf6,stroke-width:2px,color:#fff
    style Config fill:#1e293b,stroke:#ec4899,stroke-width:2px,color:#fff
```

### 🔒 Environment & Secrets Security

To prevent sensitive credentials (such as Azure OpenAI API keys) from being committed to public repositories or leaked to client-side inspect panels, this project implements a **Stateless Local Proxy Server**:
- The frontend client communicates only with the local proxy (`/api/openai/v1/chat/completions`).
- If no credentials are input on the frontend, the proxy server seamlessly signs the outgoing requests using backend environment variables (`AZURE_OPENAI_KEY`).
- **Your API key is never sent to the browser inspect window or stored in local storage**, keeping your deployment secure and private.
- Standard `.gitignore` rules are built-in to prevent accidental pushes of your local `.env` configuration file.

---

## 🚀 Quick Start

### Prerequisites
- Python 3.x installed.

### 1. Installation & Environment Setup
Clone this repository to your local workspace, then copy the environment template to create your `.env` file:
```bash
cp .env.example .env
```

Open the `.env` file and configure your optional Azure OpenAI credentials:
```env
# Port on which the local server will run
PORT=8000

# Azure OpenAI Service credentials
AZURE_OPENAI_ENDPOINT=https://your-resource-name.cognitiveservices.azure.com/
AZURE_OPENAI_KEY=your-secret-api-key-here
AZURE_OPENAI_DEPLOYMENT=gpt-5.2
AZURE_OPENAI_API_VERSION=2024-02-15-preview
```

*(Note: If you do not configure a `.env` file, the game will boot automatically using local rule-based heuristic engines, allowing you to spectate offline immediately).*

### 2. Start the Server
Launch the lightweight zero-dependency web server and CORS proxy:
```bash
python server.py
```
This loads your configurations, registers the API proxy, and serves the static assets.

### 3. Spectate the Arena
Open your browser and navigate to:
```
http://localhost:8000
```
- Click **Autoplay** to watch the action unfold continuously.
- Use the **Step** button to advance the state machine turn-by-turn.
- Adjust the **Speed slider** to pace the simulation.
- Click the **Gear icon** in the top right to verify or override credentials locally.

---

## 🧪 Testing Connectivity
You can verify your Azure OpenAI credentials and the model's reasoning capabilities before running the web app by running the diagnostic test script:
```bash
python test_gpt52_thinking.py
```
This script reads your `.env` settings, executes a quick reasoning test query to your deployment, and reports performance statistics.

---

## 🛠️ Codebase Structure

- `server.py`: Zero-dependency static server, environment loader, and secure CORS proxy.
- `index.html`: Modern, responsive entrypoint document with ambient glow tags.
- `styles.css`: Deeply customized stylesheet housing the premium glassmorphism styling, layout grids, animations, and color palettes.
- `game.js`: Fully asynchronous Coup state engine, implementing turn-by-turn game loops.
- `ai.js`: AI strategy coordinator. Translates game states into structured model prompts and handles local fallbacks.
- `ui.js`: Synchronous DOM controller orchestrating state renders, typewriter animations, and procedural Web Audio synthesizers.
- `test_gpt52_thinking.py`: Out-of-bounds connectivity validator.

---

## 📄 License
This project is licensed under the MIT License - see the LICENSE page for details.
