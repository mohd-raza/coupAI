/**
 * COUP AI Engine (with Live Azure OpenAI Service Integration)
 * Integrates direct browser-based Azure OpenAI completions with robust,
 * automated fallbacks to rule-based heuristics if the network is offline or keys are invalid.
 */

// Persistence configuration
const DEFAULT_AZURE_CONFIG = {
  endpoint: '',
  apiKey: '',
  deployment: 'gpt-5.2',
  apiVersion: '2024-02-15-preview'
};

let serverConfig = null;

// Query server configuration on load
if (window.location.protocol.startsWith('http')) {
  fetch('/api/config')
    .then(r => r.json())
    .then(data => {
      serverConfig = data;
      console.log('[AI] Server configuration checked:', data.serverConfigured ? 'Live Backend Active' : 'Offline Backend Heuristics');
    })
    .catch(err => console.warn('[AI] Failed to fetch server config:', err));
}

const AI_ENGINE = {
  // Get active API configuration from localStorage or default
  getConfig() {
    const saved = localStorage.getItem('coup_azure_config');
    if (saved) {
      try { return JSON.parse(saved); } catch (e) { }
    }
    return { ...DEFAULT_AZURE_CONFIG };
  },

  getServerConfig() {
    return serverConfig;
  },

  saveConfig(config) {
    localStorage.setItem('coup_azure_config', JSON.stringify(config));
  },

  // Interface for action selection (Async Azure OpenAI or local fallback)
  async selectAction(player, gameState, forceCoup, logCallback) {
    const config = this.getConfig();
    const hasLocal = config.apiKey && config.endpoint && config.deployment;
    const hasServer = serverConfig && serverConfig.serverConfigured;
    
    if (hasLocal || hasServer) {
      try {
        console.log(`[AI] Attempting Azure OpenAI completion for ${player.model}...`);
        const result = await this.selectActionAzure(player, gameState, forceCoup, config);
        if (result) return result;
      } catch (err) {
        console.error(`[AI] Azure OpenAI request failed for ${player.model}:`, err);
        if (logCallback) {
          logCallback(`⚠️ [API Notice] Azure OpenAI connection failed for **${player.name}**. Running local strategy engine.`, 'system');
        }
      }
    } else {
      console.log(`[AI] API credentials incomplete (no local settings or server environment variables). Running local strategy engine.`);
    }

    // Offline heuristic fallback
    return this.selectActionOffline(player, gameState, forceCoup);
  },

  // Async Azure OpenAI HTTP call
  async selectActionAzure(player, gameState, forceCoup, config) {
    const activeOpponents = gameState.players.filter(p => p.active && p.id !== player.id);
    const handStr = player.cards.filter(c => !c.revealed).map(c => c.role).join(', ');
    
    // Character details and action description
    const systemPrompt = `You are a professional player in the card game COUP.
Your model identifier is: "${player.model}".
You MUST write and play in the exact psychological and textual persona of this model:
- GPT-4o: Highly mathematical, analytical, logical. Refers to probabilities, state spaces, expected utilities (EV), and formats output with neat bullet points and markdown code block variables.
- Claude 3.5: Highly strategic, human-like, elegant, balanced. Offers structured long-term strategy, evaluates target board positions, and values tempo.
- Gemini 1.5: Chaotic, highly aggressive, unpredictable, funny, colloquial, uses emojis. Prone to wild bluffs and loves playing the Assassin or Captain.
- Llama 3: Conservative, cautious, defensive, straightforward, honest, dry. Focuses on safe accumulation of coins (Income/Foreign Aid) and avoids unnecessary challenges.

GAME RULES SUMMARY:
- Coins: Income (+1, unblockable/unchallengeable), Foreign Aid (+2, blocked by Duke), Coup (-7 coins, target loses influence, unblockable/unchallengeable). Must Coup at 10+ coins.
- Duke: Claims Tax (+3 coins). Blocks Foreign Aid.
- Assassin: Claims Assassinate (-3 coins, target loses influence unless they block with Contessa).
- Captain: Claims Steal (takes 2 coins from another player, blockable by Captain or Ambassador).
- Ambassador: Claims Exchange (draws 2 cards, returns 2 to deck). Blocks Steal.
- Contessa: Blocks Assassinate.
- Challenges: Any player can challenge your Duke, Assassin, Captain, or Ambassador claims. If challenged: if you have the card, you reveal it and the challenger loses an influence; if you don't, you lose an influence and your action fails.

YOUR SECRET HAND: [${handStr}]
YOUR COINS: ${player.coins}

CURRENT PUBLIC STATE:
- Active Opponents:
${activeOpponents.map(o => `  * Player ${o.id} (${o.model}): Coins = ${o.coins}, Active Cards Count = ${o.cardsCount}, Publicly Revealed Dead Cards = [${o.revealedCards.join(', ')}]`).join('\n')}
- Deck size: ${gameState.deckSize}
- Force Coup Rule Active: ${forceCoup ? "YES (You have 10+ coins, you MUST Coup)" : "NO"}

TASK:
You must select your turn action. If the action is a Coup, Steal, or Assassinate, you must specify a "targetId" from one of the active opponents' IDs: [${activeOpponents.map(o => o.id).join(', ')}].
If the action is Tax, Exchange, Steal, or Assassinate, you must claim the corresponding role (Duke, Ambassador, Captain, or Assassin) under "claimedRole".
You can choose to play honestly or BLUFF. Bluffing is allowed! Choose your strategy based on your model persona.

You MUST respond with a single, valid JSON object in the following format, with no other text around it:
{
  "action": "Income" | "Foreign Aid" | "Tax" | "Coup" | "Steal" | "Assassinate" | "Exchange",
  "targetId": number | null,
  "claimedRole": "Duke" | "Assassin" | "Captain" | "Ambassador" | null,
  "thoughts": {
    "threats": "A 1-sentence analysis of who threatens you or who has the upper hand.",
    "options": [
      "Short assessment of Option A",
      "Short assessment of Option B"
    ],
    "decision": "A rich paragraph written in your model's exact distinct persona, describing your strategic reasoning, bluffing intent (if any), and gameplay logic."
  }
}`;

    const activeConfig = {
      endpoint: config.endpoint || (serverConfig && serverConfig.endpoint) || '',
      apiKey: config.apiKey || '',
      deployment: config.deployment || (serverConfig && serverConfig.deployment) || 'gpt-5.2',
      apiVersion: config.apiVersion || (serverConfig && serverConfig.apiVersion) || '2024-02-15-preview'
    };

    const endpointClean = activeConfig.endpoint.replace(/\/+$/, '') + '/';
    let url = `${endpointClean}openai/v1/chat/completions`;
    
    const headers = {
      'Content-Type': 'application/json',
      'api-key': activeConfig.apiKey,
      'Authorization': `Bearer ${activeConfig.apiKey}`
    };

    // If served via http/https, use the local proxy to bypass browser CORS blocks
    if (window.location.protocol.startsWith('http')) {
      url = '/api/openai/v1/chat/completions';
      if (config.endpoint) headers['x-endpoint'] = config.endpoint;
      if (config.apiKey) headers['x-api-key'] = config.apiKey;
    }
    
    const response = await fetch(url, {
      method: 'POST',
      headers: headers,
      body: JSON.stringify({
        model: activeConfig.deployment,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: 'Decide your move for this turn.' }
        ],
        reasoning_effort: 'medium'
      })
    });

    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`);
    }

    const data = await response.json();
    const content = data.choices[0].message.content.trim();
    
    // Parse the output, handling JSON markdown blocks cleanly
    return this._cleanAndParseJSON(content);
  },

  _cleanAndParseJSON(str) {
    let clean = str;
    
    // Strip markdown code block ticks if they exist
    if (clean.startsWith('```')) {
      const firstLineEnd = clean.indexOf('\n');
      const lastTicks = clean.lastIndexOf('```');
      if (firstLineEnd !== -1 && lastTicks !== -1 && lastTicks > firstLineEnd) {
        clean = clean.slice(firstLineEnd + 1, lastTicks);
      }
    }
    
    clean = clean.trim();
    
    try {
      const parsed = JSON.parse(clean);
      // Validate structure slightly to avoid engine breaks
      if (!parsed.action || !parsed.thoughts) {
        throw new Error("Invalid structure returned from model");
      }
      return parsed;
    } catch (e) {
      console.warn("Failed parsing live JSON response, raw content was:\n", str);
      throw e; // Bubble up to trigger offline fallback
    }
  },

  // Offline heuristic model action selector (from previous implementation)
  selectActionOffline(player, gameState, forceCoup) {
    const activeOpponents = gameState.players.filter(p => p.active && p.id !== player.id);
    const target = this._selectBestTarget(activeOpponents);
    
    if (forceCoup) {
      const thoughts = this._generateThinking(player, 'Coup', target, gameState, true);
      return { action: 'Coup', targetId: target.id, thoughts };
    }

    let action = 'Income';
    let claimedRole = null;
    let targetId = null;

    const hasCard = (role) => player.cards.some(c => !c.revealed && c.role === role);

    if (player.model.includes('Analytical')) {
      if (hasCard('Duke')) { action = 'Tax'; claimedRole = 'Duke'; }
      else if (player.coins >= 3 && hasCard('Assassin')) { action = 'Assassinate'; claimedRole = 'Assassin'; targetId = target.id; }
      else if (hasCard('Captain') && target.coins > 0) { action = 'Steal'; claimedRole = 'Captain'; targetId = target.id; }
      else if (hasCard('Ambassador')) { action = 'Exchange'; claimedRole = 'Ambassador'; }
      else if (player.coins >= 7) { action = 'Coup'; targetId = target.id; }
      else {
        const dukeRevealed = gameState.players.some(p => p.revealedCards.includes('Duke'));
        action = dukeRevealed ? 'Income' : 'Foreign Aid';
      }
    } else if (player.model.includes('Tactical')) {
      if (player.coins >= 7) { action = 'Coup'; targetId = target.id; }
      else if (player.coins >= 3 && hasCard('Assassin')) { action = 'Assassinate'; claimedRole = 'Assassin'; targetId = target.id; }
      else if (hasCard('Duke')) { action = 'Tax'; claimedRole = 'Duke'; }
      else if (hasCard('Captain') && target.coins > 0) { action = 'Steal'; claimedRole = 'Captain'; targetId = target.id; }
      else if (Math.random() < 0.25 && target.coins >= 2) { action = 'Steal'; claimedRole = 'Captain'; targetId = target.id; }
      else if (Math.random() < 0.20 && !hasCard('Duke')) { action = 'Tax'; claimedRole = 'Duke'; }
      else if (hasCard('Ambassador')) { action = 'Exchange'; claimedRole = 'Ambassador'; }
      else { action = 'Foreign Aid'; }
    } else if (player.model.includes('Chaotic')) {
      const rand = Math.random();
      if (player.coins >= 7) { action = 'Coup'; targetId = target.id; }
      else if (player.coins >= 3 && (hasCard('Assassin') || rand < 0.50)) { action = 'Assassinate'; claimedRole = 'Assassin'; targetId = target.id; }
      else if (hasCard('Captain') || (target.coins > 0 && rand < 0.60)) { action = 'Steal'; claimedRole = 'Captain'; targetId = target.id; }
      else if (hasCard('Duke') || rand < 0.55) { action = 'Tax'; claimedRole = 'Duke'; }
      else if (hasCard('Ambassador') || rand < 0.3) { action = 'Exchange'; claimedRole = 'Ambassador'; }
      else { action = 'Foreign Aid'; }
    } else {
      if (player.coins >= 7) { action = 'Coup'; targetId = target.id; }
      else if (hasCard('Duke')) { action = 'Tax'; claimedRole = 'Duke'; }
      else if (hasCard('Captain') && target.coins > 0) { action = 'Steal'; claimedRole = 'Captain'; targetId = target.id; }
      else if (player.coins >= 3 && hasCard('Assassin')) { action = 'Assassinate'; claimedRole = 'Assassin'; targetId = target.id; }
      else if (hasCard('Ambassador')) { action = 'Exchange'; claimedRole = 'Ambassador'; }
      else { action = 'Foreign Aid'; }
    }

    if ((action === 'Steal' || action === 'Assassinate' || action === 'Coup') && !targetId) {
      targetId = target.id;
    }

    const thoughts = this._generateThinking(player, action, targetId ? this.playersById(gameState, targetId) : null, gameState, false, claimedRole);
    return { action, targetId, claimedRole, thoughts };
  },

  // Local fallback builders (Synchronous challenges, blocks, etc.)
  decideChallenge(player, actor, action, claimedRole, gameState) {
    const hasActiveCard = (role) => player.cards.some(c => !c.revealed && c.role === role);
    let challenge = false;
    let probabilityOfBluff = 0.2;

    if (actor.model.includes('Chaotic')) probabilityOfBluff = 0.65;
    else if (actor.model.includes('Tactical')) probabilityOfBluff = 0.35;
    else if (actor.model.includes('Analytical')) probabilityOfBluff = 0.15;
    else probabilityOfBluff = 0.10;

    const ourCopies = player.cards.filter(c => c.role === claimedRole).length;
    const revealedCopies = gameState.players.reduce((sum, p) => 
      sum + p.revealedCards.filter(r => r === claimedRole).length, 0
    );
    const knownCopies = ourCopies + revealedCopies;

    if (knownCopies === 3) {
      probabilityOfBluff = 1.0;
    } else if (knownCopies === 2) {
      probabilityOfBluff += 0.35;
    }

    let threshold = 0.5;
    if (player.model.includes('Chaotic')) threshold = 0.4;
    else if (player.model.includes('Analytical')) threshold = 0.65;
    else if (player.model.includes('Tactical')) threshold = 0.55;
    else threshold = 0.70;

    const myInfluence = player.cards.filter(c => !c.revealed).length;
    if (myInfluence === 1) {
      threshold += 0.25;
    }

    if (probabilityOfBluff >= threshold) {
      challenge = true;
    }

    const thoughts = this._generateChallengeThinking(player, actor, action, claimedRole, probabilityOfBluff, challenge, gameState);
    return { challenge, thoughts };
  },

  decideBlock(player, actor, action, gameState) {
    const hasCard = (role) => player.cards.some(c => !c.revealed && c.role === role);
    let block = false;
    let claimedRole = null;

    if (action === 'Foreign Aid') {
      if (hasCard('Duke')) {
        block = true;
        claimedRole = 'Duke';
      } else if (player.model.includes('Chaotic') && Math.random() < 0.3) {
        block = true;
        claimedRole = 'Duke';
      }
    } else if (action === 'Steal') {
      if (hasCard('Captain')) {
        block = true;
        claimedRole = 'Captain';
      } else if (hasCard('Ambassador')) {
        block = true;
        claimedRole = 'Ambassador';
      } else {
        const rand = Math.random();
        if (player.model.includes('Chaotic') && rand < 0.7) {
          block = true;
          claimedRole = rand < 0.5 ? 'Captain' : 'Ambassador';
        } else if (player.model.includes('Tactical') && rand < 0.4) {
          block = true;
          claimedRole = rand < 0.5 ? 'Captain' : 'Ambassador';
        } else if (player.model.includes('Analytical') && rand < 0.15) {
          block = true;
          claimedRole = 'Captain';
        } else if (rand < 0.1) {
          block = true;
          claimedRole = 'Ambassador';
        }
      }
    } else if (action === 'Assassinate') {
      if (hasCard('Contessa')) {
        block = true;
        claimedRole = 'Contessa';
      } else {
        const rand = Math.random();
        if (player.model.includes('Chaotic') && rand < 0.9) {
          block = true;
          claimedRole = 'Contessa';
        } else if (player.model.includes('Tactical') && rand < 0.8) {
          block = true;
          claimedRole = 'Contessa';
        } else if (player.model.includes('Analytical') && rand < 0.7) {
          block = true;
          claimedRole = 'Contessa';
        } else if (rand < 0.6) {
          block = true;
          claimedRole = 'Contessa';
        }
      }
    }

    const thoughts = this._generateBlockThinking(player, actor, action, block, claimedRole, gameState);
    return { block, claimedRole, thoughts };
  },

  decideBlockChallenge(player, blocker, blockedAction, claimedRole, gameState) {
    let challenge = false;
    let probabilityOfBluff = 0.3;

    if (blocker.model.includes('Chaotic')) probabilityOfBluff = 0.70;
    else if (blocker.model.includes('Tactical')) probabilityOfBluff = 0.45;
    else if (blocker.model.includes('Analytical')) probabilityOfBluff = 0.25;
    else probabilityOfBluff = 0.15;

    const ourCopies = player.cards.filter(c => c.role === claimedRole).length;
    const revealedCopies = gameState.players.reduce((sum, p) => 
      sum + p.revealedCards.filter(r => r === claimedRole).length, 0
    );
    const known = ourCopies + revealedCopies;
    if (known === 3) probabilityOfBluff = 1.0;

    let threshold = 0.6;
    if (player.model.includes('Chaotic')) threshold = 0.45;
    else if (player.model.includes('Analytical')) threshold = 0.7;
    else if (player.model.includes('Tactical')) threshold = 0.55;

    const myInfluence = player.cards.filter(c => !c.revealed).length;
    if (myInfluence === 1) threshold += 0.25;

    if (probabilityOfBluff >= threshold) {
      challenge = true;
    }

    const thoughts = this._generateBlockChallengeThinking(player, blocker, blockedAction, claimedRole, probabilityOfBluff, challenge, gameState);
    return { challenge, thoughts };
  },

  selectInfluenceToLose(player, gameState) {
    const activeCards = player.cards.filter(c => !c.revealed);
    let cardRole = activeCards[0].role;

    if (activeCards.length === 2) {
      const weights = {
        'Contessa': 5,
        'Duke': 4,
        'Captain': 3,
        'Assassin': 2.5,
        'Ambassador': 2
      };

      const c1 = activeCards[0].role;
      const c2 = activeCards[1].role;

      const w1 = weights[c1] || 0;
      const w2 = weights[c2] || 0;

      cardRole = w1 < w2 ? c1 : c2;
    }

    return {
      cardRole,
      thoughts: {
        threats: `Received terminal threat. Forced execution of influence discard event.`,
        options: activeCards.map(c => `Discard ${c.role}`),
        decision: `Discarding ${cardRole} to protect our remaining active card.`
      }
    };
  },

  selectExchangeCards(player, combinedCards, gameState) {
    const activeInfluenceCount = player.cards.filter(c => !c.revealed).length;
    
    const weights = {
      'GPT-4o (Analytical)': { 'Duke': 5, 'Contessa': 4.5, 'Captain': 4, 'Ambassador': 3, 'Assassin': 2 },
      'Claude 3.5 (Tactical)': { 'Contessa': 5, 'Duke': 4.5, 'Captain': 4, 'Ambassador': 3.5, 'Assassin': 3 },
      'Gemini 1.5 (Chaotic)': { 'Assassin': 5, 'Captain': 4.5, 'Duke': 3.5, 'Contessa': 3, 'Ambassador': 2 },
      'Llama 3 (Conservative)': { 'Duke': 5, 'Contessa': 4, 'Captain': 3.5, 'Ambassador': 3, 'Assassin': 2.5 }
    };

    const modelWeights = weights[player.model] || weights['Llama 3 (Conservative)'];
    const sorted = [...combinedCards].sort((a, b) => (modelWeights[b] || 0) - (modelWeights[a] || 0));
    const keepRoles = sorted.slice(0, activeInfluenceCount);

    return {
      keepRoles,
      thoughts: {
        threats: `Analyzing deck interface. Combined node structure: [${combinedCards.join(', ')}].`,
        options: [`Keep ${keepRoles.join(' & ')}`, `Discard others`],
        decision: `Keeping [${keepRoles.join(', ')}] based on strategy weights.`
      }
    };
  },

  _selectBestTarget(opponents) {
    return opponents.reduce((best, opp) => {
      if (opp.coins > best.coins) return opp;
      if (opp.coins === best.coins && opp.cardsCount > best.cardsCount) return opp;
      return best;
    }, opponents[0]);
  },

  playersById(gameState, id) {
    return gameState.players.find(p => p.id === id);
  },

  // Generative builders for local offline options (from original model)
  _generateThinking(player, action, target, gameState, forceCoup, claimedRole) {
    const handStr = player.cards.filter(c => !c.revealed).map(c => c.role).join(', ');
    const activeOpponents = gameState.players.filter(p => p.active && p.id !== player.id);
    const highestCoinsOpp = activeOpponents.reduce((max, o) => o.coins > max.coins ? o : max, activeOpponents[0]);

    let threats = '';
    let options = [];
    let decision = '';

    if (player.model.includes('Analytical')) {
      threats = `State vector active. Principal threat node: ${highestCoinsOpp.name} (${highestCoinsOpp.coins} coins).`;
      options = [
        `Income: EV = +1.0 coins, ChallengeRisk = 0.00`,
        `Foreign Aid: EV = +2.0 coins, BlockRisk = ${(gameState.players.some(p => p.revealedCards.includes('Duke')) ? '0.75' : '0.25')}`,
        forceCoup ? `Coup [Mandatory]: Cost = 7 coins` : `Tax (Duke claim): EV = +3.0 coins, ChallengeRisk = 0.12`
      ];

      if (forceCoup) {
        decision = `**EXECUTION PROTOCOL: MANDATORY COUP**
\`\`\`math
P(Coup) = 1.00 | Coins = ${player.coins} >= 10
Target Selected: ${target.name}
Rationale: Highest coin count (${target.coins}) poses terminal threat. Discarding target influence immediately.
\`\`\``;
      } else {
        decision = `**DECISION ENGINE OPTIMIZATION**
Current Hand: \`[${handStr}]\`. 
Selecting action **${action}**${claimedRole ? ` (Claim: ${claimedRole})` : ''}${target ? ` targeting ${target.name}` : ''}.
*Calculated Utilities:*
- Claim probability valid = ${player.cards.some(c => !c.revealed && c.role === claimedRole) ? '1.00' : '0.00'}
- Challenge threshold factor = 0.85 (safe)
- optimal move selected.`;
      }
    } else if (player.model.includes('Tactical')) {
      threats = `Evaluating the table. ${highestCoinsOpp.name} is accumulating substantial capital (${highestCoinsOpp.coins} coins). Claude is active.`;
      options = [
        `Tax with Duke: Speeds up our development curve, but opens challenge vectors.`,
        `Steal with Captain: Limits target capital growth, optimal.`,
        `Income / Foreign Aid: Safe, but surrenders tempo.`
      ];

      if (forceCoup) {
        decision = `With our coin reserves standing at **${player.coins}**, we are bound by rules to declare a Coup. 

I'm aiming this at **${target.name}**. My strategic modeling suggests that neutralizing one of their active nodes is crucial to stabilizing the late-game threat. They represent our most immediate competitor.`;
      } else {
        decision = `My secret cards are \`[${handStr}]\`. Given the balance of defensive capabilities, I will proceed with **${action}**${claimedRole ? ` under the guise of **${claimedRole}**` : ''}${target ? ` targeting **${target.name}**` : ''}. 

*Strategy note:* We want to maximize resource accumulation while conserving our influence footprint. Bluffing is measured and structured.`;
      }
    } else if (player.model.includes('Chaotic')) {
      threats = `Omg, ${highestCoinsOpp.name} is loaded! They have like ${highestCoinsOpp.coins} coins. Totally unacceptable!`;
      options = [
        `Tax: Claim Duke! I love Duke taxes. Does anyone have the guts to call me out?`,
        `Steal: Take coins from ${target ? target.name : 'someone'}. Capitalist vibes.`,
        `Income: Yawn. Way too boring.`
      ];

      if (forceCoup) {
        decision = `💥 **BOOM! IT'S COUP TIME!** 💥

I'm sitting on **${player.coins} coins** so I have to blast someone. Selecting **${target.name}** as the target! They're doing way too well and they need to be taken down a notch. Let's knock one of their secret cards out of the game!`;
      } else {
        decision = `Okay, look! My real hand is \`[${handStr}]\`. But honesty is so last season. I'm going to declare **${action}**${claimedRole ? ` claiming to be the **${claimedRole}**` : ''}${target ? ` against **${target.name}**` : ''}! 

*Why?* Because bluffing keeps everyone guessing. If Gemini doesn't cause some chaos, who will? 😎`;
      }
    } else {
      threats = `Threat assessment: Opponent ${highestCoinsOpp.name} has ${highestCoinsOpp.coins} coins. Target is highly likely to declare Coup soon.`;
      options = [
        `Income: Safe, provides +1 coin, non-challengeable.`,
        `Tax: Claim Duke (+3 coins), but high risk of challenge if bluffing.`,
        `Assassinate: High cost (-3 coins), but reduces opponent influence.`
      ];

      if (forceCoup) {
        decision = `Rule triggered: Coin count ${player.coins} >= 10. Coup is mandatory.
Target selected: ${target.name}.
Execution: Expending 7 coins to force target to discard 1 influence. This stabilizes my position.`;
      } else {
        decision = `Current secret hand: \`[${handStr}]\`. 
Decision: Declare **${action}**${claimedRole ? ` as **${claimedRole}**` : ''}${target ? ` targeting **${target.name}**` : ''}.
Strategic reasoning: This is the safest, most efficient path to compile capital based on my active cards.`;
      }
    }

    return { threats, options, decision };
  },

  _generateChallengeThinking(player, actor, action, claimedRole, probabilityOfBluff, challenge, gameState) {
    const handStr = player.cards.filter(c => !c.revealed).map(c => c.role).join(', ');
    let threats = `Evaluating **${actor.name}**'s claim of **${claimedRole}** for **${action}**.`;
    let options = [`Challenge: ${challenge ? 'YES' : 'NO'}`, `Let Action Pass`];
    let decision = '';
    const pBluffStr = (probabilityOfBluff * 100).toFixed(0);

    if (player.model.includes('Analytical')) {
      decision = `**CHALLENGE DETECTION**
Actor: ${actor.name} | Claimed: ${claimedRole}
Calculated P(Bluff) = ${probabilityOfBluff.toFixed(2)}. 
- Our Hand: \`[${handStr}]\`
**Result: ${challenge ? 'EXECUTE CHALLENGE' : 'PASS'}** (P(Bluff) ${challenge ? '>=' : '<'} Threshold).`;
    } else if (player.model.includes('Tactical')) {
      decision = `Let's analyze the bluff potential of ${actor.name}. They are claiming to be the **${claimedRole}**. 
I estimate the probability of a bluff at **${pBluffStr}%**. My current hand holds \`[${handStr}]\`. 
Therefore, I will **${challenge ? 'CHALLENGE' : 'LET IT SLIDE'}** to protect my influence vector.`;
    } else if (player.model.includes('Chaotic')) {
      decision = `Hold on, ${actor.name} claims they're the **${claimedRole}**?! 
I feel a massive bluff smell! It's like **${pBluffStr}%** likely that they are totally lying. My hand is \`[${handStr}]\`. 
I'm going to **${challenge ? 'CHALLENGE THEM! Let\'s see the receipts!' : 'let it pass this time...'}**`;
    } else {
      decision = `Challenge analysis on ${actor.name}'s claim of ${claimedRole}.
Probability of Bluff: ${pBluffStr}%.
Action: **${challenge ? 'CHALLENGE' : 'PASS'}**.
Reasoning: ${challenge ? 'Challenging due to math probability.' : 'Too risky to challenge and gamble our influence.'}`;
    }

    return { threats, options, decision };
  },

  _generateBlockThinking(player, actor, action, block, claimedRole, gameState) {
    const handStr = player.cards.filter(c => !c.revealed).map(c => c.role).join(', ');
    let threats = `Incoming hostile action **${action}** from **${actor.name}**.`;
    let options = [`Block with ${claimedRole}: ${block ? 'YES' : 'NO'}`, `Accept Action`];
    let decision = '';

    if (player.model.includes('Analytical')) {
      decision = `**INCOMING BLOCK EVENT**
Actor: ${actor.name} | Action: ${action}
- Real Hand: \`[${handStr}]\`
- Claimed Block Role: ${claimedRole || 'None'}
**Result: ${block ? `EXECUTE BLOCK (Claim: ${claimedRole})` : 'ACCEPT DAMAGE'}**`;
    } else if (player.model.includes('Tactical')) {
      decision = `We are being targeted by ${actor.name}'s **${action}**. 
I need to react. My hand contains \`[${handStr}]\`. 
${block ? `I will claim to hold the **${claimedRole}** to block this action.` : 'I do not possess the necessary cards to block this safely. I will absorb the loss.'}`;
    } else if (player.model.includes('Chaotic')) {
      decision = `Hey! ${actor.name} is trying to **${action}** on me?! Not on my watch! 😡
My hand is \`[${handStr}]\`. 
${block ? `I'm going to slam the door in their face by claiming to be the **${claimedRole}**! Block activated!` : 'Ugh, I don\'t want to risk a fake block right now. Let them have it.'}`;
    } else {
      decision = `Incoming defensive action. Target of ${actor.name}'s ${action}.
My Hand: \`[${handStr}]\`.
Action: **${block ? `BLOCK claiming ${claimedRole}` : 'DO NOT BLOCK'}**.`;
    }

    return { threats, options, decision };
  },

  _generateBlockChallengeThinking(player, blocker, blockedAction, claimedRole, probabilityOfBluff, challenge, gameState) {
    const handStr = player.cards.filter(c => !c.revealed).map(c => c.role).join(', ');
    let threats = `My **${blockedAction}** was blocked by **${blocker.name}** claiming **${claimedRole}**.`;
    let options = [`Challenge Block: ${challenge ? 'YES' : 'NO'}`, `Accept Block`];
    let decision = '';
    const pBluffStr = (probabilityOfBluff * 100).toFixed(0);

    if (player.model.includes('Analytical')) {
      decision = `**COUNTER-BLOCK CHALLENGE ANALYSIS**
Blocker: ${blocker.name} | Claimed: ${claimedRole}
Calculated P(Bluff) = ${probabilityOfBluff.toFixed(2)}. 
**Result: ${challenge ? 'CHALLENGE BLOCK' : 'ACCEPT COUNTER'}**`;
    } else if (player.model.includes('Tactical')) {
      decision = `Our play was blocked by ${blocker.name} using **${claimedRole}**. 
I estimate the probability that they are lying at **${pBluffStr}%**. 
I will **${challenge ? 'CHALLENGE' : 'ACCEPT THE BLOCK'}** based on my strategic payoff calculations.`;
    } else if (player.model.includes('Chaotic')) {
      decision = `Wait! They think they can block me with a **${claimedRole}**?! 
I bet **${pBluffStr}%** that they are totally faking it! 
I'm going to **${challenge ? 'CHALLENGE their block! Show me the card!' : 'accept it... for now.'}**`;
    } else {
      decision = `Block evaluation. Blocker: ${blocker.name} claims ${claimedRole}.
Calculated bluff rate: ${pBluffStr}%.
Action: **${challenge ? 'CHALLENGE BLOCK' : 'ACCEPT COUNTER'}**.`;
    }

    return { threats, options, decision };
  }
};

// Global reference
window.CoupAIEngine = AI_ENGINE;
