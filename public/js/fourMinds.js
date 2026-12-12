/**
 * fourMinds.js — FOUR MINDS Multi-Perspective UI Renderer & State Controller
 */
const FourMinds = (() => {
  const PREFIX = '<!--FOUR_MINDS-->';
  let isModeEnabled = false;

  const MIND_CONFIG = {
    idealist: {
      title: 'Idealist Mind',
      badge: 'Hope · Possibilities',
      cls: 'fm-idealist',
      icon: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/></svg>`,
    },
    shadow: {
      title: 'Shadow Mind',
      badge: 'Ego · Impulses',
      cls: 'fm-shadow',
      icon: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/><path d="M19 3v4"/><path d="M21 5h-4"/></svg>`,
    },
    rational: {
      title: 'Rational Mind',
      badge: 'Facts · Logic',
      cls: 'fm-rational',
      icon: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"/></svg>`,
    },
    intuitive: {
      title: 'Intuitive Mind',
      badge: 'Feelings · Instincts',
      cls: 'fm-intuitive',
      icon: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>`,
    },
  };

  const EXPLICIT_REGEX = /^\/(fourminds|4minds|four-minds)\b|\b(four\s*minds|4\s*minds|all\s*four\s*perspectives|four\s*perspectives|4\s*perspectives|multi[- ]perspective)\b/i;

  function isPayload(text) {
    return typeof text === 'string' && text.startsWith(PREFIX);
  }

  function parsePayload(text) {
    if (!isPayload(text)) return null;
    try {
      return JSON.parse(text.slice(PREFIX.length));
    } catch {
      return null;
    }
  }

  function shouldRunFourMinds(text) {
    if (isModeEnabled) return true;
    return typeof text === 'string' && EXPLICIT_REGEX.test(text.trim());
  }

  function stripCommand(text) {
    return String(text || '').replace(/^\/(fourminds|4minds|four-minds)\s*/i, '').trim() || text;
  }

  function setMode(enabled) {
    isModeEnabled = Boolean(enabled);
    const btn = document.getElementById('fourMindsBtn');
    const input = document.getElementById('messageInput');
    const box = document.querySelector('.input-box');
    if (btn) btn.classList.toggle('active', isModeEnabled);
    if (box) box.classList.toggle('four-minds-active', isModeEnabled);
    if (input) {
      input.placeholder = isModeEnabled
        ? 'Describe a situation for Four Minds...'
        : 'Talk to DUDE about anything...';
    }
  }

  function toggleMode() {
    setMode(!isModeEnabled);
    if (isModeEnabled && window.DotMorph) {
      const btn = document.getElementById('fourMindsBtn');
      if (btn) window.DotMorph.burst(btn, 45);
    }
    const input = document.getElementById('messageInput');
    if (input) input.focus();
  }

  function renderInto(container, payload, opts = {}) {
    if (!container || !payload) return;
    container.innerHTML = '';

    if (payload.status === 'needs_clarification') {
      const box = document.createElement('div');
      box.className = 'fm-clarify-box';
      const questionsHtml = (payload.clarifyingQuestions || [])
        .map((q) => `<li>${UI.escapeHtml(q)}</li>`)
        .join('');
      box.innerHTML = `
        <div class="fm-header-row">
          <span class="fm-pill-badge">FOUR MINDS · MORE CONTEXT NEEDED</span>
        </div>
        <p class="fm-clarify-intro">${UI.escapeHtml(payload.intro || 'Share a few more details so all four perspectives are grounded in your real situation.')}</p>
        <ul class="fm-clarify-list">${questionsHtml}</ul>
      `;
      container.appendChild(box);
      return;
    }

    const wrapper = document.createElement('div');
    wrapper.className = 'fm-wrapper';

    const header = document.createElement('div');
    header.className = 'fm-header';
    header.innerHTML = `
      <div class="fm-header-row">
        <span class="fm-pill-badge">FOUR MINDS ANALYSIS</span>
        <span class="fm-header-hint">Click any mind to expand &amp; explore</span>
      </div>
      ${payload.situationSummary ? `<p class="fm-situation">${UI.escapeHtml(payload.situationSummary)}</p>` : ''}
    `;
    wrapper.appendChild(header);

    const grid = document.createElement('div');
    grid.className = 'fm-cards-grid';

    ['idealist', 'shadow', 'rational', 'intuitive'].forEach((key) => {
      const mind = payload.minds?.[key];
      const cfg = MIND_CONFIG[key];
      if (!mind) return;

      const card = document.createElement('div');
      card.className = `fm-card ${cfg.cls}`;

      card.innerHTML = `
        <button type="button" class="fm-card-trigger" aria-expanded="false">
          <div class="fm-card-icon">${cfg.icon}</div>
          <div class="fm-card-head">
            <div class="fm-card-title-row">
              <strong>${UI.escapeHtml(mind.title || cfg.title)}</strong>
              <span class="fm-card-badge">${UI.escapeHtml(cfg.badge)}</span>
            </div>
            <p class="fm-card-short">${UI.escapeHtml(mind.subtitle || '')}</p>
            <p class="fm-card-summary">${UI.escapeHtml(mind.summary)}</p>
          </div>
          <span class="fm-chevron" aria-hidden="true">▾</span>
        </button>
        <div class="fm-card-body">
          <div class="fm-detail-block">
            <span class="fm-detail-label">Detailed Analysis</span>
            <p>${UI.escapeHtml(mind.analysis)}</p>
          </div>
          <div class="fm-pros-cons">
            <div class="fm-detail-block fm-benefit">
              <span class="fm-detail-label">Benefits</span>
              <p>${UI.escapeHtml(mind.benefits)}</p>
            </div>
            <div class="fm-detail-block fm-risk">
              <span class="fm-detail-label">Risks &amp; Limitations</span>
              <p>${UI.escapeHtml(mind.risks)}</p>
            </div>
          </div>
          <div class="fm-card-footer">
            <button type="button" class="fm-explore-btn">Explore ${UI.escapeHtml(cfg.title)} →</button>
            <div class="fm-followup-box" style="display:none">
              <input type="text" class="fm-followup-input" value="${UI.escapeHtml(mind.followUpPrompt || '')}" placeholder="Ask ${UI.escapeHtml(cfg.title)}..." />
              <button type="button" class="fm-followup-send">Ask</button>
            </div>
          </div>
        </div>
      `;

      const trigger = card.querySelector('.fm-card-trigger');
      trigger.addEventListener('click', () => {
        const expanded = card.classList.toggle('expanded');
        trigger.setAttribute('aria-expanded', String(expanded));
      });

      const exploreBtn = card.querySelector('.fm-explore-btn');
      const followBox = card.querySelector('.fm-followup-box');
      const followInput = card.querySelector('.fm-followup-input');
      const followSend = card.querySelector('.fm-followup-send');

      exploreBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const isOpen = followBox.style.display !== 'none';
        followBox.style.display = isOpen ? 'none' : 'flex';
        if (!isOpen) {
          followInput.focus();
          followInput.select();
        }
      });

      const submitFollowUp = () => {
        const q = followInput.value.trim();
        if (!q) return;
        followBox.style.display = 'none';
        if (window.Chat && window.Chat.sendFourMindsFollowUp) {
          window.Chat.sendFourMindsFollowUp(key, q);
        }
      };

      followSend.addEventListener('click', (e) => {
        e.stopPropagation();
        submitFollowUp();
      });

      followInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          e.stopPropagation();
          submitFollowUp();
        }
      });

      grid.appendChild(card);
    });

    wrapper.appendChild(grid);

    if (payload.finalReflection) {
      const reflection = document.createElement('div');
      reflection.className = 'fm-reflection';
      reflection.innerHTML = `
        <span class="fm-detail-label">Final Reflection</span>
        <p>${UI.escapeHtml(payload.finalReflection)}</p>
      `;
      wrapper.appendChild(reflection);
    }

    const actions = document.createElement('div');
    actions.className = 'fm-bottom-actions';
    const anotherBtn = document.createElement('button');
    anotherBtn.type = 'button';
    anotherBtn.className = 'fm-another-btn';
    anotherBtn.textContent = 'Analyze another situation';
    anotherBtn.addEventListener('click', () => {
      setMode(true);
      const input = document.getElementById('messageInput');
      if (input) {
        input.value = '';
        input.focus();
        if (window.DotMorph) {
          window.DotMorph.morph(anotherBtn, document.querySelector('.input-box') || input, {
            duration: 620,
            count: 65,
          });
        }
      }
    });
    actions.appendChild(anotherBtn);
    wrapper.appendChild(actions);

    container.appendChild(wrapper);

    if (opts.animate && window.DotMorph) {
      const brandEl = document.querySelector('.topbar-center .brand-pill') || document.querySelector('.topbar-center');
      const cards = Array.from(wrapper.querySelectorAll('.fm-card, .fm-reflection'));
      if (brandEl && cards.length) {
        window.DotMorph.morph(brandEl, cards, {
          duration: 850,
          count: 160,
          outlineOnly: true,
          noBlur: true,
        });
      }
    }
  }

  return {
    isModeEnabled: () => isModeEnabled,
    setMode,
    toggleMode,
    isPayload,
    parsePayload,
    shouldRunFourMinds,
    stripCommand,
    renderInto,
  };
})();
window.FourMinds = FourMinds;
