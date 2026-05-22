/**
 * COUP UI Controller — Fully Synchronous
 *
 * Every game.step() immediately renders to the DOM so the spectator
 * sees each action, challenge, block, and reveal in real-time order.
 * Intermediate micro-steps auto-resolve with visual delays.
 */

// ── Procedural Audio ─────────────────────────────────────────────────────
const Synth = {
  ctx: null,
  init() {
    if (this.ctx) return;
    try {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    } catch (e) { console.warn("Web Audio unavailable", e); }
  },
  _tone(type, freqStart, freqEnd, dur, vol = 0.04) {
    if (!this.ctx) return;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freqStart, this.ctx.currentTime);
    o.frequency.exponentialRampToValueAtTime(freqEnd, this.ctx.currentTime + dur);
    g.gain.setValueAtTime(vol, this.ctx.currentTime);
    g.gain.linearRampToValueAtTime(0.0001, this.ctx.currentTime + dur);
    o.connect(g); g.connect(this.ctx.destination);
    o.start(); o.stop(this.ctx.currentTime + dur);
  },
  playTick()       { this.init(); this._tone('sine', 800, 1200, 0.05, 0.02); },
  playCoin()       { this.init(); this._tone('sine', 988, 1568, 0.25, 0.04); },
  playCoup()       { this.init(); this._tone('sawtooth', 90, 45, 0.6, 0.10); },
  playChallenge()  { this.init(); this._tone('triangle', 220, 150, 0.4, 0.08); },
  playEliminated() { this.init(); this._tone('sawtooth', 100, 30, 0.8, 0.10); }
};

// ── UI Manager ───────────────────────────────────────────────────────────
class CoupUIManager {
  constructor() {
    this.game = null;
    this.autoplayTimeout = null;
    this.isAutoplay = false;
    this.currentSpeed = 2000;
    this.isStepping = false;
    this.lastRenderedLogCount = 0;
    this.typingTimeoutId = null;
  }

  async init(game) {
    this.game = game;
    window.coupUIInstance = this;
    this.bindEvents();
    await this.resetSimulation();

    // Auto-start after a brief delay
    setTimeout(() => {
      Synth.init();
      this.toggleAutoplay();
    }, 600);
  }

  // ── Event Bindings ───────────────────────────────────────────────────
  bindEvents() {
    const $ = id => document.getElementById(id);

    $('btn-play-pause').addEventListener('click', () => { Synth.init(); this.toggleAutoplay(); });
    $('btn-step').addEventListener('click', async () => { Synth.init(); await this.stepSimulation(); });
    $('btn-reset').addEventListener('click', async () => { Synth.init(); await this.resetSimulation(); });
    $('btn-clear-log').addEventListener('click', () => { $('game-event-log').innerHTML = ''; this.lastRenderedLogCount = 0; });

    $('speed-slider').addEventListener('input', e => {
      this.currentSpeed = parseInt(e.target.value);
      $('speed-val').textContent = `${(this.currentSpeed / 1000).toFixed(1)}s`;
      if (this.isAutoplay) { this.stopAutoplay(); this.startAutoplay(); }
    });

    // Settings drawer
    $('btn-settings').addEventListener('click', () => { this.loadSettings(); $('settings-drawer').classList.add('open'); $('settings-status').textContent = ''; });
    $('btn-close-settings').addEventListener('click', () => { $('settings-drawer').classList.remove('open'); });
    $('btn-save-settings').addEventListener('click', () => {
      window.CoupAIEngine.saveConfig({
        endpoint:   $('cfg-endpoint').value.trim(),
        apiKey:     $('cfg-key').value.trim(),
        deployment: $('cfg-deployment').value.trim(),
        apiVersion: $('cfg-version').value.trim()
      });
      $('settings-status').textContent = 'Saved!';
      $('settings-status').style.color = '#10b981';
      setTimeout(() => $('settings-drawer').classList.remove('open'), 600);
    });
    $('btn-reset-settings').addEventListener('click', () => {
      const d = {
        endpoint: '',
        apiKey: '',
        deployment: 'gpt-5.2',
        apiVersion: '2024-02-15-preview'
      };
      $('cfg-endpoint').value = d.endpoint;
      $('cfg-key').value = d.apiKey;
      $('cfg-deployment').value = d.deployment;
      $('cfg-version').value = d.apiVersion;
      window.CoupAIEngine.saveConfig(d);
      $('settings-status').textContent = 'Local overrides cleared!';
      $('settings-status').style.color = '#3b82f6';
    });
  }

  loadSettings() {
    const c = window.CoupAIEngine.getConfig();
    document.getElementById('cfg-endpoint').value   = c.endpoint   || '';
    document.getElementById('cfg-key').value         = c.apiKey     || '';
    document.getElementById('cfg-deployment').value  = c.deployment || '';
    document.getElementById('cfg-version').value     = c.apiVersion || '';
  }

  // ── Autoplay Toggle ──────────────────────────────────────────────────
  toggleAutoplay() {
    this.isAutoplay = !this.isAutoplay;
    const btn  = document.getElementById('btn-play-pause');
    const txt  = document.getElementById('play-pause-text');
    const path = document.getElementById('play-pause-path');

    if (this.isAutoplay) {
      btn.classList.replace('btn-primary', 'btn-secondary');
      txt.textContent = 'Pause';
      path.setAttribute('d', 'M6 19h4V5H6v14zm8-14v14h4V5h-4z');
      this.stepSimulation(); // Immediate first step
      this.startAutoplay();
    } else {
      btn.classList.replace('btn-secondary', 'btn-primary');
      txt.textContent = 'Autoplay';
      path.setAttribute('d', 'M8 5v14l11-7z');
      this.stopAutoplay();
    }
  }

  startAutoplay() {
    this.autoplayTimeout = setTimeout(async () => {
      if (this.isAutoplay) {
        await this.stepSimulation();
        this.startAutoplay();
      }
    }, this.currentSpeed);
  }

  stopAutoplay() {
    if (this.autoplayTimeout) { clearTimeout(this.autoplayTimeout); this.autoplayTimeout = null; }
  }

  // ── CORE: Fully Synchronous Step ─────────────────────────────────────
  // Each call to game.step() is IMMEDIATELY followed by a full DOM render.
  // Intermediate micro-phases (challenges, blocks, reveals) auto-resolve
  // with visible delays so the spectator sees each event unfold in order.
  async stepSimulation() {
    if (this.isStepping) return;
    this.isStepping = true;

    try {
      if (this.game.phase === 'GAME_OVER') {
        if (this.isAutoplay) this.toggleAutoplay();
        return;
      }

      // Step 1: Execute the current atomic step
      let active = await this.game.step();

      // IMMEDIATELY render what just happened
      this.renderAll();

      // Step 2: Auto-resolve intermediate phases with visual pauses
      while (active && this.game.phase !== 'ACTION_DECISION' && this.game.phase !== 'GAME_OVER') {
        // Visible delay so user can read each event before the next one
        await this._delay(Math.max(500, this.currentSpeed * 0.4));

        active = await this.game.step();

        // IMMEDIATELY render after each micro-step
        this.renderAll();
      }

      // Step 3: Check if game ended
      if (!active || this.game.phase === 'GAME_OVER') {
        if (this.isAutoplay) this.toggleAutoplay();
      }
    } catch (e) {
      console.error("Step error:", e);
    } finally {
      this.isStepping = false;
    }
  }

  // Unified render call — everything updates synchronously in one shot
  renderAll() {
    this.drawBoard();
    this.updateThinkingConsole();
    this.renderNewLogs();
    this.playSoundForNewLogs();
  }

  _delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  // ── Reset ────────────────────────────────────────────────────────────
  async resetSimulation() {
    this.stopAutoplay();
    this.isAutoplay = false;
    this.isStepping = false;

    const btn  = document.getElementById('btn-play-pause');
    const txt  = document.getElementById('play-pause-text');
    const path = document.getElementById('play-pause-path');
    btn.classList.remove('btn-secondary'); btn.classList.add('btn-primary');
    txt.textContent = 'Autoplay';
    path.setAttribute('d', 'M8 5v14l11-7z');

    const configs = [
      { name: 'Player 1', model: 'GPT-4o (Analytical)',    color: '#00ff87' },
      { name: 'Player 2', model: 'Claude 3.5 (Tactical)',  color: '#d946ef' },
      { name: 'Player 3', model: 'Gemini 1.5 (Chaotic)',   color: '#3b82f6' },
      { name: 'Player 4', model: 'Llama 3 (Conservative)', color: '#f97316' }
    ];

    await this.game.initGame(configs);
    this.lastRenderedLogCount = 0;

    document.getElementById('game-event-log').innerHTML = '';
    this.renderAll();
    Synth.playTick();
  }

  // ── Draw Board (Player Columns) ──────────────────────────────────────
  drawBoard() {
    document.getElementById('deck-size').textContent = this.game.deck.length;

    const currentPlayer = this.game.getCurrentPlayer();
    const modelLabels = { 1: 'GPT-4o', 2: 'Claude 3.5', 3: 'Gemini 1.5', 4: 'Llama 3' };

    this.game.players.forEach(p => {
      const col = document.getElementById(`player-seat-${p.id}`);

      // Active turn glow
      if (currentPlayer.id === p.id && this.game.phase !== 'GAME_OVER') {
        col.classList.add('active-turn');
      } else {
        col.classList.remove('active-turn');
      }

      // Eliminated state
      if (!p.active) {
        col.classList.add('eliminated');
        col.querySelector('.status-text').textContent = 'ELIMINATED';
      } else {
        col.classList.remove('eliminated');
        col.querySelector('.status-text').textContent = 'ACTIVE';
      }

      // Model badge — show deployment if live
      const badge = col.querySelector('.model-badge');
      const cfg = window.CoupAIEngine.getConfig();
      const sCfg = window.CoupAIEngine.getServerConfig ? window.CoupAIEngine.getServerConfig() : null;
      const isLive = (cfg.apiKey && cfg.endpoint && cfg.deployment) || (sCfg && sCfg.serverConfigured);
      const activeDeployment = (cfg.apiKey && cfg.deployment) ? cfg.deployment : (sCfg ? sCfg.deployment : 'gpt-5.2');
      badge.textContent = isLive
        ? `${modelLabels[p.id]} (${activeDeployment})`
        : `${modelLabels[p.id]} (Local)`;

      // Coins
      col.querySelector('.coin-count').textContent = p.coins;

      // Cards — vibrant playing cards
      const cardBox = col.querySelector('.player-cards');
      cardBox.innerHTML = '';

      p.cards.forEach(card => {
        const isDead = card.revealed;
        const el = document.createElement('div');
        const roleLower = card.role.toLowerCase();
        el.className = `game-card role-${roleLower} ${isDead ? 'dead-card' : 'active-card'}`;

        const icons = { Duke: '👑', Assassin: '🗡️', Captain: '⚓', Ambassador: '🔄', Contessa: '🛡️' };

        el.innerHTML = `
          <div class="card-info">
            <span class="card-icon">${icons[card.role] || '🃏'}</span>
            <span class="card-name">${card.role}</span>
          </div>
          <span class="card-tag">${isDead ? 'DEAD' : 'LIVE'}</span>
        `;
        cardBox.appendChild(el);
      });
    });
  }

  // ── Thinking Console ─────────────────────────────────────────────────
  updateThinkingConsole() {
    const tag     = document.getElementById('active-model-tag');
    const chips   = document.getElementById('thinking-cards');
    const terminal = document.getElementById('thinking-text');
    const panel   = document.getElementById('strategy-console');
    const loader  = document.getElementById('thinking-loading');

    // Loading spinner
    if (loader) {
      loader.style.display = (this.game.activeThinking && this.game.activeThinking.isLoading) ? 'flex' : 'none';
    }

    const activeId = this.game.activeThinking.playerId;
    const player = activeId ? this.game.players.find(p => p.id === activeId) : null;

    // Clear border classes
    panel.classList.remove('gpt-border', 'claude-border', 'gemini-border', 'llama-border');

    if (!player) {
      tag.textContent = 'WAITING';
      tag.className = 'active-tag';
      chips.innerHTML = '';
      terminal.innerHTML = 'Click <strong>Autoplay</strong> or <strong>Step</strong> to begin.';
      return;
    }

    // Determine model class
    let borderCls = '', tagCls = '', labelPrefix = '';
    if (player.model.includes('Analytical'))    { borderCls = 'gpt-border';    tagCls = 'tag-gpt';    labelPrefix = 'GPT-4o'; }
    else if (player.model.includes('Tactical')) { borderCls = 'claude-border'; tagCls = 'tag-claude'; labelPrefix = 'Claude 3.5'; }
    else if (player.model.includes('Chaotic'))  { borderCls = 'gemini-border'; tagCls = 'tag-gemini'; labelPrefix = 'Gemini 1.5'; }
    else                                        { borderCls = 'llama-border';  tagCls = 'tag-llama';  labelPrefix = 'Llama 3'; }

    const cfg = window.CoupAIEngine.getConfig();
    const isLive = cfg.apiKey && cfg.endpoint && cfg.deployment;
    const suffix = isLive ? ` [LIVE: ${cfg.deployment.toUpperCase()}]` : ' [LOCAL]';

    panel.classList.add(borderCls);
    tag.textContent = labelPrefix.toUpperCase() + suffix;
    tag.className = `active-tag ${tagCls}`;

    // Render secret card mini-chips
    chips.innerHTML = '';
    const handCards = this.game.activeThinking.hand || [];
    handCards.forEach(c => {
      const chip = document.createElement('span');
      const dead = c.revealed;
      chip.className = `think-card-chip chip-${c.role.toLowerCase()} ${dead ? 'chip-dead' : ''}`;
      chip.textContent = c.role;
      chips.appendChild(chip);
    });

    // Build rich thinking text
    const t = this.game.activeThinking;
    let text = '';
    if (t.threats) text += t.threats + '\n\n';
    if (t.options && t.options.length > 0) {
      text += 'Options:\n';
      t.options.forEach(o => text += `  → ${o}\n`);
      text += '\n';
    }
    if (t.decision) text += t.decision;

    // Typewriter effect
    if (this.typingTimeoutId) clearTimeout(this.typingTimeoutId);
    this._typewrite(terminal, text.trim());
  }

  _typewrite(container, text) {
    container.innerHTML = '';
    if (!text) return;
    let i = 0;
    const chars = text.split('');
    const self = this;

    function tick() {
      if (i >= chars.length) return;
      const sub = text.slice(0, i + 1);
      container.innerHTML = sub
        .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
        .replace(/`(.*?)`/g, '<code>$1</code>');
      i++;
      let delay = 8;
      const ch = chars[i - 1];
      if (ch === '.' || ch === '!' || ch === '?') delay = 100;
      else if (ch === '\n') delay = 60;
      self.typingTimeoutId = setTimeout(tick, delay);
    }
    tick();
  }

  // ── Synchronous Log Renderer ─────────────────────────────────────────
  // Renders ONLY logs that are new since last render, immediately.
  renderNewLogs() {
    const logBox = document.getElementById('game-event-log');
    const logs = this.game.logs;

    for (let i = this.lastRenderedLogCount; i < logs.length; i++) {
      const log = logs[i];
      const el = document.createElement('div');
      el.className = `log-entry log-${log.type}`;
      el.innerHTML = `
        <span class="log-ts">[${log.time}]</span>
        <span class="log-msg">${this._fmtLog(log.text)}</span>
      `;
      logBox.appendChild(el);
    }

    this.lastRenderedLogCount = logs.length;
    logBox.scrollTop = logBox.scrollHeight;
  }

  _fmtLog(text) {
    return text
      .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
      .replace(/`(.*?)`/g, '<code>$1</code>');
  }

  // ── Sound — scans only NEW logs ──────────────────────────────────────
  playSoundForNewLogs() {
    const logs = this.game.logs;
    // We just rendered up to this.lastRenderedLogCount, so scan the batch
    // that was rendered in this call (from prev count to current count).
    // But since renderNewLogs already advanced the counter, we need to
    // track what we scanned. We'll use a separate sound counter.
    if (!this._lastSoundLogCount) this._lastSoundLogCount = 0;

    let coup = false, elim = false, challenge = false, coin = false;
    for (let i = this._lastSoundLogCount; i < logs.length; i++) {
      const t = logs[i].type;
      if (t === 'victory')                  coup = true;
      else if (t === 'coup' || t === 'assassinate') coup = true;
      else if (t === 'elimination' || t === 'death') elim = true;
      else if (t === 'challenge')           challenge = true;
      else if (t === 'income' || t === 'steal') coin = true;
    }
    this._lastSoundLogCount = logs.length;

    if (elim)          Synth.playEliminated();
    else if (coup)     Synth.playCoup();
    else if (challenge) Synth.playChallenge();
    else if (coin)     Synth.playCoin();
    else if (logs.length > 0) Synth.playTick();
  }
}

// ── Bootstrap ────────────────────────────────────────────────────────────
window.addEventListener('DOMContentLoaded', () => {
  const game = new window.CoupGameEngine();
  const ui = new CoupUIManager();
  ui.init(game);
});
