/**
 * COUP Game Engine (Asynchronous State Machine)
 * Implements the core rules of Coup, managing the game state,
 * cards, deck, turns, action declarations, challenges, and blocks.
 * Upgraded to run asynchronously to support live API requests.
 */

const ROLES = {
  DUKE: 'Duke',
  ASSASSIN: 'Assassin',
  CAPTAIN: 'Captain',
  AMBASSADOR: 'Ambassador',
  CONTESSA: 'Contessa'
};

const DECK_CARDS = [
  ROLES.DUKE, ROLES.DUKE, ROLES.DUKE,
  ROLES.ASSASSIN, ROLES.ASSASSIN, ROLES.ASSASSIN,
  ROLES.CAPTAIN, ROLES.CAPTAIN, ROLES.CAPTAIN,
  ROLES.AMBASSADOR, ROLES.AMBASSADOR, ROLES.AMBASSADOR,
  ROLES.CONTESSA, ROLES.CONTESSA, ROLES.CONTESSA
];

class CoupGame {
  constructor() {
    this.deck = [];
    this.players = [];
    this.turnIndex = 0;
    this.logs = [];
    this.phase = 'SETUP'; // SETUP, ACTION_DECISION, CHALLENGE_WINDOW, BLOCK_WINDOW, REVEAL_WINDOW, GAME_OVER
    
    // Details of the current active action
    this.currentAction = null; 
    
    // Queue of sub-steps or events to handle sequentially
    this.eventQueue = [];
    
    // Current AI thinking info to be displayed in UI
    this.activeThinking = {
      playerId: null,
      phase: null,
      hand: [],
      threats: '',
      options: [],
      decision: '',
      modelName: '',
      isLoading: false // Loading state for active API fetch
    };
  }

  async initGame(playerConfigs) {
    this.deck = [...DECK_CARDS];
    this.shuffle(this.deck);

    this.players = playerConfigs.map((config, index) => ({
      id: index + 1,
      name: config.name,
      model: config.model,
      coins: 2,
      cards: [
        { role: this.deck.pop(), revealed: false },
        { role: this.deck.pop(), revealed: false }
      ],
      active: true,
      personality: config.personality,
      color: config.color
    }));

    this.turnIndex = 0;
    this.logs = [];
    this.phase = 'ACTION_DECISION';
    this.currentAction = null;
    this.eventQueue = [];
    this.log(`Game started! 4 AI agents seated. Deal: 2 cards and 2 coins each.`);
    
    await this.prepareActionPhase();
  }

  shuffle(array) {
    for (let i = array.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [array[i], array[j]] = [array[j], array[i]];
    }
  }

  log(message, type = 'system') {
    const timestamp = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    this.logs.push({ text: message, type, time: timestamp });
  }

  getActivePlayers() {
    return this.players.filter(p => p.active);
  }

  getCurrentPlayer() {
    return this.players[this.turnIndex];
  }

  async nextTurn() {
    if (this.checkWinner()) return;

    do {
      this.turnIndex = (this.turnIndex + 1) % this.players.length;
    } while (!this.players[this.turnIndex].active);

    this.phase = 'ACTION_DECISION';
    this.currentAction = null;
    await this.prepareActionPhase();
  }

  checkWinner() {
    const active = this.getActivePlayers();
    if (active.length === 1) {
      this.phase = 'GAME_OVER';
      this.log(`🏆 GAME OVER! ${active[0].name} (${active[0].model}) wins the game!`, 'victory');
      return true;
    }
    return false;
  }

  // Prepares the state for the active player's main action decision
  async prepareActionPhase() {
    const player = this.getCurrentPlayer();
    
    // Check if player has 10 or more coins - must COUP!
    const forceCoup = player.coins >= 10;
    
    // Set UI loading status
    this.activeThinking = {
      playerId: player.id,
      phase: 'ACTION',
      hand: player.cards.map(c => ({ role: c.role, revealed: c.revealed })),
      threats: 'Connecting to server...',
      options: ['Evaluating state space...'],
      decision: `Awaiting strategy decision from Azure OpenAI deployment...`,
      modelName: player.model,
      isLoading: true // Activates loader spinner in UI
    };

    // Trigger state draw to show loader immediately
    if (window.coupUIInstance) {
      try {
        window.coupUIInstance.drawBoard();
        window.coupUIInstance.updateThinkingConsole();
      } catch (e) {
        console.warn('[GameEngine] UI render during prepareAction failed:', e);
      }
    }

    // Get thoughts from AI (Live fetch await!)
    const stateForAI = this.getSerializableState();
    const logCallback = this.log.bind(this);
    const aiDecision = await AI_ENGINE.selectAction(player, stateForAI, forceCoup, logCallback);
    
    this.activeThinking = {
      playerId: player.id,
      phase: 'ACTION',
      hand: player.cards.map(c => ({ role: c.role, revealed: c.revealed })),
      threats: aiDecision.thoughts.threats,
      options: aiDecision.thoughts.options,
      decision: aiDecision.thoughts.decision,
      modelName: player.model,
      isLoading: false
    };

    // Queue up the execution of the action
    this.eventQueue = [{
      type: 'EXECUTE_ACTION_DECLARATION',
      playerId: player.id,
      action: aiDecision.action,
      targetId: aiDecision.targetId,
      claimedRole: aiDecision.claimedRole
    }];
  }

  // Execute one atomic step of the game state machine (Async!)
  async step() {
    if (this.phase === 'GAME_OVER') return false;
    if (this.eventQueue.length === 0) {
      await this.nextTurn();
      return true;
    }

    const event = this.eventQueue.shift();
    await this.executeEvent(event);
    return true;
  }

  async executeEvent(event) {
    switch (event.type) {
      case 'EXECUTE_ACTION_DECLARATION':
        this.handleActionDeclaration(event);
        break;
      case 'PROCESS_CHALLENGES':
        this.processChallengeWindow(event);
        break;
      case 'PROCESS_BLOCKS':
        this.processBlockWindow(event);
        break;
      case 'RESOLVE_ACTION':
        this.resolveAction(event);
        break;
      case 'REVEAL_INFLUENCE':
        this.executeInfluenceLoss(event.playerId, event.reason);
        break;
      case 'EXCHANGE_CARDS':
        this.executeExchange(event.playerId);
        break;
    }
  }

  handleActionDeclaration(event) {
    const player = this.players.find(p => p.id === event.playerId);
    const target = event.targetId ? this.players.find(p => p.id === event.targetId) : null;
    
    this.currentAction = {
      actorId: player.id,
      action: event.action,
      targetId: event.targetId,
      claimedRole: event.claimedRole,
      challenged: false,
      blocked: false,
      blockerId: null,
      blockedClaimedRole: null
    };

    let logMsg = `**${player.name}** declares **${event.action}**`;
    if (target) logMsg += ` on **${target.name}**`;
    if (event.claimedRole) logMsg += ` (claiming to be **${event.claimedRole}**)`;
    
    this.log(logMsg, 'action');

    // Deduct coins for assassination or coup immediately
    if (event.action === 'Assassinate') {
      player.coins -= 3;
    } else if (event.action === 'Coup') {
      player.coins -= 7;
    }

    // Direct actions that can be challenged (Tax, Exchange, Steal, Assassinate)
    const challengeable = ['Tax', 'Exchange', 'Steal', 'Assassinate'].includes(event.action);
    // Actions that can be blocked (Foreign Aid, Steal, Assassinate)
    const blockable = ['Foreign Aid', 'Steal', 'Assassinate'].includes(event.action);

    if (challengeable) {
      this.phase = 'CHALLENGE_WINDOW';
      this.eventQueue.unshift({
        type: 'PROCESS_CHALLENGES',
        actionEvent: event
      });
    } else if (blockable) {
      this.phase = 'BLOCK_WINDOW';
      this.eventQueue.unshift({
        type: 'PROCESS_BLOCKS',
        actionEvent: event
      });
    } else {
      // Income, Coup are immediate and resolve directly
      this.eventQueue.unshift({
        type: 'RESOLVE_ACTION'
      });
    }
  }

  processChallengeWindow(event) {
    const actEvent = event.actionEvent;
    const actor = this.players.find(p => p.id === actEvent.playerId);
    
    const otherPlayers = this.getActivePlayers().filter(p => p.id !== actor.id);
    const stateForAI = this.getSerializableState();

    for (const challenger of otherPlayers) {
      const decision = AI_ENGINE.decideChallenge(
        challenger,
        actor,
        actEvent.action,
        actEvent.claimedRole,
        stateForAI
      );

      if (decision.challenge) {
        this.activeThinking = {
          playerId: challenger.id,
          phase: 'CHALLENGE',
          hand: challenger.cards.map(c => ({ role: c.role, revealed: c.revealed })),
          threats: decision.thoughts.threats,
          options: decision.thoughts.options,
          decision: decision.thoughts.decision,
          modelName: challenger.model,
          isLoading: false
        };

        this.log(`⚠️ **${challenger.name}** challenges **${actor.name}**'s claim of **${actEvent.claimedRole}**!`, 'challenge');
        this.currentAction.challenged = true;
        
        const hasCard = actor.cards.some(c => !c.revealed && c.role === actEvent.claimedRole);
        
        if (hasCard) {
          this.log(`✅ **${actor.name}** successfully shows the **${actEvent.claimedRole}**!`, 'success');
          
          const cardIndex = actor.cards.findIndex(c => !c.revealed && c.role === actEvent.claimedRole);
          const oldCard = actor.cards[cardIndex].role;
          this.deck.push(oldCard);
          this.shuffle(this.deck);
          actor.cards[cardIndex] = { role: this.deck.pop(), revealed: false };
          
          this.log(`🔄 **${actor.name}** shuffles the **${oldCard}** back into the deck and draws a new card.`, 'system');

          this.eventQueue.unshift({
            type: 'RESOLVE_ACTION'
          });
          this.eventQueue.unshift({
            type: 'REVEAL_INFLUENCE',
            playerId: challenger.id,
            reason: `losing the challenge against **${actor.name}**`
          });
        } else {
          this.log(`❌ **${actor.name}** was bluffing! They do not have the **${actEvent.claimedRole}**!`, 'fail');
          
          this.eventQueue.unshift({
            type: 'REVEAL_INFLUENCE',
            playerId: actor.id,
            reason: `bluffing about being the **${actEvent.claimedRole}**`
          });
        }
        return;
      }
    }

    const blockable = ['Foreign Aid', 'Steal', 'Assassinate'].includes(actEvent.action);
    if (blockable) {
      this.phase = 'BLOCK_WINDOW';
      this.eventQueue.unshift({
        type: 'PROCESS_BLOCKS',
        actionEvent: actEvent
      });
    } else {
      this.eventQueue.unshift({
        type: 'RESOLVE_ACTION'
      });
    }
  }

  processBlockWindow(event) {
    const actEvent = event.actionEvent;
    const actor = this.players.find(p => p.id === actEvent.playerId);
    
    let potentialBlockers = [];
    if (actEvent.action === 'Foreign Aid') {
      potentialBlockers = this.getActivePlayers().filter(p => p.id !== actor.id);
    } else {
      const target = this.players.find(p => p.id === actEvent.targetId);
      if (target && target.active) {
        potentialBlockers = [target];
      }
    }

    const stateForAI = this.getSerializableState();

    for (const blocker of potentialBlockers) {
      const decision = AI_ENGINE.decideBlock(blocker, actor, actEvent.action, stateForAI);
      
      if (decision.block) {
        this.activeThinking = {
          playerId: blocker.id,
          phase: 'BLOCK',
          hand: blocker.cards.map(c => ({ role: c.role, revealed: c.revealed })),
          threats: decision.thoughts.threats,
          options: decision.thoughts.options,
          decision: decision.thoughts.decision,
          modelName: blocker.model,
          isLoading: false
        };

        this.log(`🛡️ **${blocker.name}** blocks **${actor.name}**'s **${actEvent.action}** claiming **${decision.claimedRole}**!`, 'block');
        
        this.currentAction.blocked = true;
        this.currentAction.blockerId = blocker.id;
        this.currentAction.blockedClaimedRole = decision.claimedRole;

        const challengerDecision = AI_ENGINE.decideBlockChallenge(
          actor, 
          blocker, 
          actEvent.action, 
          decision.claimedRole, 
          stateForAI
        );

        if (challengerDecision.challenge) {
          this.activeThinking = {
            playerId: actor.id,
            phase: 'CHALLENGE',
            hand: actor.cards.map(c => ({ role: c.role, revealed: c.revealed })),
            threats: challengerDecision.thoughts.threats,
            options: challengerDecision.thoughts.options,
            decision: challengerDecision.thoughts.decision,
            modelName: actor.model,
            isLoading: false
          };

          this.log(`⚠️ **${actor.name}** challenges **${blocker.name}**'s block claim of **${decision.claimedRole}**!`, 'challenge');
          
          const hasCard = blocker.cards.some(c => !c.revealed && c.role === decision.claimedRole);
          
          if (hasCard) {
            this.log(`✅ **${blocker.name}** successfully shows the **${decision.claimedRole}**!`, 'success');
            
            const cardIndex = blocker.cards.findIndex(c => !c.revealed && c.role === decision.claimedRole);
            const oldCard = blocker.cards[cardIndex].role;
            this.deck.push(oldCard);
            this.shuffle(this.deck);
            blocker.cards[cardIndex] = { role: this.deck.pop(), revealed: false };
            
            this.log(`🔄 **${blocker.name}** shuffles the **${oldCard}** back into the deck and draws a new card.`, 'system');

            this.eventQueue.unshift({
              type: 'REVEAL_INFLUENCE',
              playerId: actor.id,
              reason: `losing the challenge against **${blocker.name}**'s block`
            });
          } else {
            this.log(`❌ **${blocker.name}** was bluffing! They do not have the **${decision.claimedRole}**!`, 'fail');
            
            this.eventQueue.unshift({
              type: 'RESOLVE_ACTION'
            });
            this.eventQueue.unshift({
              type: 'REVEAL_INFLUENCE',
              playerId: blocker.id,
              reason: `bluffing about having **${decision.claimedRole}** to block`
            });
          }
        } else {
          this.log(`⏸️ **${actor.name}** accepts the block. The **${actEvent.action}** is countered.`, 'system');
        }
        return;
      }
    }

    this.eventQueue.unshift({
      type: 'RESOLVE_ACTION'
    });
  }

  resolveAction() {
    const act = this.currentAction;
    if (!act || act.blocked) return;

    const actor = this.players.find(p => p.id === act.actorId);
    const target = act.targetId ? this.players.find(p => p.id === act.targetId) : null;

    this.log(`⚡ **${actor.name}**'s **${act.action}** resolves.`, 'success');

    switch (act.action) {
      case 'Income':
        actor.coins += 1;
        this.log(`💰 **${actor.name}** gains **1 coin** (Total: ${actor.coins} coins).`, 'income');
        break;
      case 'Foreign Aid':
        actor.coins += 2;
        this.log(`💰 **${actor.name}** gains **2 coins** (Total: ${actor.coins} coins).`, 'income');
        break;
      case 'Tax':
        actor.coins += 3;
        this.log(`💰 **${actor.name}** gains **3 coins** from taxes (Total: ${actor.coins} coins).`, 'income');
        break;
      case 'Coup':
        if (target && target.active) {
          this.log(`💥 **${actor.name}** launches a Coup against **${target.name}**!`, 'coup');
          this.eventQueue.unshift({
            type: 'REVEAL_INFLUENCE',
            playerId: target.id,
            reason: `being Couped by **${actor.name}**`
          });
        }
        break;
      case 'Steal':
        if (target && target.active) {
          const stolen = Math.min(2, target.coins);
          target.coins -= stolen;
          actor.coins += stolen;
          this.log(`💸 **${actor.name}** steals **${stolen} coins** from **${target.name}** (Actor: ${actor.coins}, Target: ${target.coins}).`, 'steal');
        }
        break;
      case 'Assassinate':
        if (target && target.active) {
          this.log(`🗡️ **${actor.name}** assassinates **${target.name}**!`, 'assassinate');
          this.eventQueue.unshift({
            type: 'REVEAL_INFLUENCE',
            playerId: target.id,
            reason: `being assassinated by **${actor.name}**`
          });
        }
        break;
      case 'Exchange':
        this.eventQueue.unshift({
          type: 'EXCHANGE_CARDS',
          playerId: actor.id
        });
        break;
    }
  }

  executeInfluenceLoss(playerId, reason) {
    const player = this.players.find(p => p.id === playerId);
    if (!player || !player.active) return;

    const stateForAI = this.getSerializableState();
    const choice = AI_ENGINE.selectInfluenceToLose(player, stateForAI);
    
    const card = player.cards.find(c => !c.revealed && c.role === choice.cardRole);
    if (card) {
      card.revealed = true;
      this.log(`💀 **${player.name}** loses an influence due to ${reason} and reveals **${card.role.toUpperCase()}**!`, 'death');
    }

    const activeCards = player.cards.filter(c => !c.revealed);
    if (activeCards.length === 0) {
      player.active = false;
      this.log(`❌ **${player.name}** is ELIMINATED!`, 'elimination');
    }
    
    this.checkWinner();
  }

  executeExchange(playerId) {
    const player = this.players.find(p => p.id === playerId);
    if (!player || !player.active) return;

    const drawn = [this.deck.pop(), this.deck.pop()];
    const activeCards = player.cards.filter(c => !c.revealed).map(c => c.role);
    const combined = [...activeCards, ...drawn];
    
    this.log(`🔄 **${player.name}** draws 2 cards for Exchange.`, 'system');

    const stateForAI = this.getSerializableState();
    const decision = AI_ENGINE.selectExchangeCards(player, combined, stateForAI);

    this.activeThinking = {
      playerId: player.id,
      phase: 'EXCHANGE',
      hand: player.cards.map(c => ({ role: c.role, revealed: c.revealed })),
      threats: decision.thoughts.threats,
      options: decision.thoughts.options,
      decision: decision.thoughts.decision,
      modelName: player.model,
      isLoading: false
    };

    const keptCards = decision.keepRoles;
    let keptIndex = 0;
    
    player.cards = player.cards.map(c => {
      if (c.revealed) return c;
      const newRole = keptCards[keptIndex++];
      return { role: newRole, revealed: false };
    });

    const returned = [];
    combined.forEach(role => {
      const idx = keptCards.indexOf(role);
      if (idx !== -1) {
        keptCards.splice(idx, 1);
      } else {
        returned.push(role);
      }
    });

    returned.forEach(c => this.deck.push(c));
    this.shuffle(this.deck);
    this.log(`🔄 **${player.name}** has selected their cards and shuffled the rest back.`, 'system');
  }

  getSerializableState() {
    return {
      players: this.players.map(p => ({
        id: p.id,
        name: p.name,
        model: p.model,
        coins: p.coins,
        active: p.active,
        cardsCount: p.cards.filter(c => !c.revealed).length,
        revealedCards: p.cards.filter(c => c.revealed).map(c => c.role)
      })),
      deckSize: this.deck.length,
      turnIndex: this.turnIndex,
      currentAction: this.currentAction ? { ...this.currentAction } : null
    };
  }
}

window.CoupGameEngine = CoupGame;
