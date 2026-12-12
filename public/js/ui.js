/**
 * ui.js — DOM rendering helpers
 */
const UI = (() => {
  const msgs    = () => document.getElementById('messages');
  const welcome = () => document.getElementById('welcome');

  function hideWelcome() { const w = welcome(); if (w) w.style.display = 'none'; }
  function showWelcome() { const w = welcome(); if (w) w.style.display = ''; }

  function getWelcomeTargets() {
    const w = welcome();
    if (!w || w.style.display === 'none') return [];
    const items = w.querySelectorAll('.welcome-hero-graphic, .presence-pill, h2, .welcome-subtitle, .starter-card');
    return items.length ? Array.from(items) : [w];
  }

  function createAvatarEl() {
    const avatar = document.createElement('div');
    avatar.className = 'ai-avatar';
    avatar.innerHTML = `
      <svg width="20" height="20" viewBox="0 0 140 140" fill="none" aria-hidden="true">
        <path d="M48 14H92L126 48V92L92 126H48L14 92V48L48 14Z" fill="#09090B" stroke="#FFFFFF" stroke-width="7"/>
        <path d="M43 44L49 38H57V102H43V44Z" fill="#FFFFFF"/>
        <path d="M64 38H78C96 38 106 50 106 70C106 90 96 102 78 102H64V88H76C86 88 92 81 92 70C92 59 86 52 76 52H64V38Z" fill="#E4E4E7"/>
        <path d="M64 66H81L76 74H64V66Z" fill="#FFFFFF"/>
        <path d="M104 27L106.5 34L113.5 36.5L106.5 39L104 46L101.5 39L94.5 36.5L101.5 34L104 27Z" fill="#FFFFFF"/>
      </svg>
    `;
    return avatar;
  }

  function clearMessages(opts = {}) {
    const rows = Array.from(msgs().querySelectorAll('.message-row'));
    const shouldAnimate = opts.animate !== false && rows.length > 0 && window.DotMorph;
    const pts = shouldAnimate ? window.DotMorph.capture(rows, 220) : null;
    rows.forEach(r => r.remove());
    showWelcome();
    if (pts) {
      window.DotMorph.playTo(pts, getWelcomeTargets(), { duration: 920, count: 200 });
    }
  }

  function appendUserMessage(text, attachment, opts = {}) {
    const w = welcome();
    const wasWelcome = Boolean(w && w.style.display !== 'none');
    const shouldAnimate = opts.animate !== false && window.DotMorph;
    let sourcePts = null;
    if (shouldAnimate) {
      if (wasWelcome) {
        sourcePts = window.DotMorph.capture(getWelcomeTargets(), 230);
      } else {
        const inputEl = document.querySelector('.input-box');
        if (inputEl) sourcePts = window.DotMorph.capture(inputEl, 85);
      }
    }

    hideWelcome();
    const row = document.createElement('div');
    row.className = 'message-row user';
    const bubble = document.createElement('div');
    bubble.className = 'bubble';

    if (attachment) {
      if (attachment.type === 'image') {
        const img = document.createElement('img');
        img.src = attachment.content; img.className = 'chat-image'; img.alt = attachment.filename;
        bubble.appendChild(img);
      } else {
        const chip = document.createElement('div');
        chip.className = 'file-chip';
        chip.innerHTML = '📄 ' + escapeHtml(attachment.filename);
        bubble.appendChild(chip);
      }
    }
    if (text) {
      const p = document.createElement('p');
      p.textContent = text;
      bubble.appendChild(p);
    }
    row.appendChild(bubble);
    msgs().appendChild(row);
    scrollToBottom();

    if (sourcePts) {
      window.DotMorph.playTo(sourcePts, [bubble], {
        duration: wasWelcome ? 940 : 680,
        count: wasWelcome ? 210 : 85,
      });
    }
  }

  function appendAIMessage(text, messageId) {
    hideWelcome();
    const row = document.createElement('div');
    row.className = 'message-row ai';
    if (messageId) row.dataset.messageId = messageId;

    const avatar = createAvatarEl();

    const bubble = document.createElement('div');
    bubble.className = 'bubble';

    const content = document.createElement('div');
    content.className = 'ai-content';
    if (text) {
      if (window.FourMinds && window.FourMinds.isPayload(text)) {
        const parsed = window.FourMinds.parsePayload(text);
        if (parsed) window.FourMinds.renderInto(content, parsed);
        else content.innerHTML = enhanceCodeBlocks(marked.parse(text));
      } else {
        content.innerHTML = enhanceCodeBlocks(marked.parse(text));
      }
    }

    // Message actions
    const actions = document.createElement('div');
    actions.className = 'message-actions';
    actions.innerHTML = `
      <button class="action-btn copy-btn-action" title="Copy">
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <rect x="9" y="9" width="13" height="13" rx="2" ry="2"/>
          <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>
        </svg>
        Copy
      </button>
      <button class="action-btn regenerate-btn" title="Regenerate">
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <polyline points="23 4 23 10 17 10"/>
          <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>
        </svg>
        Regenerate
      </button>
    `;

    bubble.appendChild(content);
    bubble.appendChild(actions);
    row.appendChild(avatar);
    row.appendChild(bubble);
    msgs().appendChild(row);

    // Add event listeners
    const copyBtn = actions.querySelector('.copy-btn-action');
    copyBtn.onclick = () => {
      navigator.clipboard.writeText(content.innerText).then(() => {
        copyBtn.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="20 6 9 17 4 12"/></svg> Copied';
        copyBtn.classList.add('active');
        setTimeout(() => {
          copyBtn.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg> Copy';
          copyBtn.classList.remove('active');
        }, 2000);
      });
    };

    const regenerateBtn = actions.querySelector('.regenerate-btn');
    regenerateBtn.onclick = () => {
      if (window.regenerateLastResponse) window.regenerateLastResponse();
    };

    scrollToBottom();
    return { row, content, actions };
  }

  function showTypingIndicator() {
    const row = document.createElement('div');
    row.className = 'message-row ai'; row.id = 'typingRow';
    const avatar = createAvatarEl();
    const bubble = document.createElement('div');
    bubble.className = 'bubble';
    bubble.innerHTML = '<div class="typing-indicator"><span></span><span></span><span></span></div>';
    row.appendChild(avatar); row.appendChild(bubble);
    msgs().appendChild(row);
    scrollToBottom();
  }

  function removeTypingIndicator() {
    const el = document.getElementById('typingRow');
    if (el) el.remove();
  }

  function typewriterEffect(el, fullText, onDone) {
    el.classList.add('typing-cursor');
    let i = 0;
    function type() {
      if (i < fullText.length) {
        el.innerHTML = marked.parse(fullText.slice(0, ++i));
        scrollToBottom();
        setTimeout(type, 10);
      } else {
        el.classList.remove('typing-cursor');
        if (onDone) onDone();
      }
    }
    type();
  }

  function scrollToBottom() {
    const m = msgs();
    m.scrollTop = m.scrollHeight;
  }

  function escapeHtml(str) {
    return String(str).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  }

  function enhanceCodeBlocks(html) {
    // Add syntax highlighting and copy buttons to code blocks
    const temp = document.createElement('div');
    temp.innerHTML = html;
    
    temp.querySelectorAll('pre code').forEach((block) => {
      // Detect language
      const className = block.className;
      const language = className.replace('language-', '') || 'plaintext';
      
      // Apply syntax highlighting
      if (window.hljs) {
        try {
          const highlighted = hljs.highlightAuto(block.textContent, [language]);
          block.innerHTML = highlighted.value;
          block.classList.add('hljs');
        } catch (e) {
          console.error('Highlight error:', e);
        }
      }
      
      // Wrap in code block with header
      const wrapper = document.createElement('div');
      wrapper.className = 'code-block-wrapper';
      
      const header = document.createElement('div');
      header.className = 'code-header';
      header.innerHTML = `
        <span class="code-language">${language}</span>
        <button class="code-copy-btn" onclick="UI.copyCode(this)">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <rect x="9" y="9" width="13" height="13" rx="2" ry="2"/>
            <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>
          </svg>
          Copy
        </button>
      `;
      
      const pre = block.parentElement;
      wrapper.appendChild(header);
      wrapper.appendChild(pre.cloneNode(true));
      pre.replaceWith(wrapper);
    });
    
    return temp.innerHTML;
  }

  function copyCode(btn) {
    const wrapper = btn.closest('.code-block-wrapper');
    const code = wrapper.querySelector('code');
    navigator.clipboard.writeText(code.textContent).then(() => {
      btn.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="20 6 9 17 4 12"/></svg> Copied';
      btn.classList.add('copied');
      setTimeout(() => {
        btn.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg> Copy';
        btn.classList.remove('copied');
      }, 2000);
    });
  }

  return {
    hideWelcome, showWelcome, clearMessages, getWelcomeTargets,
    appendUserMessage, appendAIMessage,
    showTypingIndicator, removeTypingIndicator,
    typewriterEffect, scrollToBottom, escapeHtml,
    enhanceCodeBlocks, copyCode,
  };
})();
