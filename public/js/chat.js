/**
 * chat.js — Streaming message sending & session loading
 */
const Chat = (() => {
  let pendingAttachment = null;
  let isLoading = false;
  let lastUserMessage = null;
  let currentReader = null;

  async function sendMessage(userText, isRegenerate = false) {
    if (isLoading) return;
    const text = (userText || '').trim();
    const attachment = pendingAttachment;
    if (!text && !attachment && !isRegenerate) return;

    // Close history sidebar when starting to chat
    const historySidebar = document.getElementById('historySidebar');
    const historyOverlay = document.getElementById('historyOverlay');
    if (historySidebar && historySidebar.classList.contains('open')) {
      historySidebar.classList.remove('open');
      if (historyOverlay) historyOverlay.classList.remove('show');
    }

    let sessionId = Sidebar.activeChatId;
    if (!sessionId) sessionId = Sidebar.createNewChat();

    if (!isRegenerate) {
      lastUserMessage = { text, attachment };
      pendingAttachment = null;
      clearFilePreview();
      UI.appendUserMessage(text, attachment);
    }

    if (window.FourMinds && window.FourMinds.shouldRunFourMinds(text)) {
      const cleanSituation = window.FourMinds.stripCommand(text);
      await runFourMindsAnalysis(sessionId, cleanSituation || text, attachment);
      return;
    }

    UI.showTypingIndicator();
    isLoading = true;
    setInputDisabled(true);

    try {
      const res = await fetch('/api/chat/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId,
          message: text || '(see attached file)',
          attachment: (attachment && attachment.type === 'text') ? attachment : null,
        }),
      });

      // Handle non-streaming error responses (rate limit, auth, etc.)
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: 'Unknown error' }));
        UI.removeTypingIndicator();
        if (res.status === 429 || err.error === 'rate_limit') {
          const firstName = (window._userName || 'buddy').split(' ')[0];
          const { content } = UI.appendAIMessage();
          content.innerHTML = `Ohh ${firstName}! Wait for a while, let me drink water 💧`;
        } else {
          showError(err.error || 'AI API error');
        }
        return;
      }

      // Check if response is JSON (profanity blocked)
      const contentType = res.headers.get('content-type');
      if (contentType && contentType.includes('application/json')) {
        const data = await res.json();
        UI.removeTypingIndicator();
        
        if (data.blocked) {
          // Profanity detected - show replacement message
          const { content } = UI.appendAIMessage();
          content.innerHTML = `<p style="color: var(--accent); font-size: 18px; text-align: center; padding: 20px;">
            ${UI.escapeHtml(data.reply)}
          </p>`;
          return;
        }
      }

      // Dots travel smoothly down from the top "DUDE" header pill to form the AI reply box
      const brandEl = document.querySelector('.topbar-center .brand-pill') || document.querySelector('.topbar-center');
      const brandPts = (brandEl && window.DotMorph)
        ? window.DotMorph.capture(brandEl, 95)
        : null;
      UI.removeTypingIndicator();
      const { row: aiRow, content } = UI.appendAIMessage();
      const aiBubble = aiRow ? aiRow.querySelector('.bubble') : null;
      const aiAvatar = aiRow ? aiRow.querySelector('.ai-avatar') : null;
      if (brandPts && aiBubble && window.DotMorph) {
        // Give the empty box a gentle starting size so perimeter dots form a clean reply box
        aiBubble.style.minHeight = '52px';
        aiBubble.style.minWidth = '150px';
        setTimeout(() => {
          aiBubble.style.minHeight = '';
          aiBubble.style.minWidth = '';
        }, 900);
        window.DotMorph.playTo(brandPts, aiAvatar ? [aiAvatar, aiBubble] : [aiBubble], {
          duration: 780,
          count: 95,
          outlineOnly: true,
          noBlur: true,
          revealAt: 0.45,
        });
      }
      content.classList.add('typing-cursor');

      let fullText = '';
      const reader = res.body.getReader();
      currentReader = reader;
      if (window.Features && window.Features.setCurrentStream) {
        window.Features.setCurrentStream(reader);
      }
      
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop(); // keep incomplete line

        for (const line of lines) {
          if (!line.startsWith('data: ')) continue;
          const raw = line.slice(6).trim();
          if (!raw || raw === '[DONE]') continue;
          try {
            const parsed = JSON.parse(raw);

            if (parsed.token) {
              fullText += parsed.token;
              // Render markdown progressively with code highlighting
              content.innerHTML = UI.enhanceCodeBlocks(marked.parse(fullText));
              UI.scrollToBottom();
            }

            if (parsed.done) {
              content.classList.remove('typing-cursor');
              // Offer optional 1-click Four Minds exploration when relevant
              if (parsed.suggestFourMinds && window.FourMinds && aiRow) {
                const suggestBar = document.createElement('div');
                suggestBar.className = 'fm-suggest-bar';
                const suggestBtn = document.createElement('button');
                suggestBtn.type = 'button';
                suggestBtn.className = 'fm-suggest-btn';
                suggestBtn.innerHTML = `✦ Explore this with Four Minds`;
                suggestBtn.addEventListener('click', () => {
                  suggestBar.remove();
                  runFourMindsAnalysis(sessionId, text, null, { skipUserAppend: false });
                });
                suggestBar.appendChild(suggestBtn);
                aiRow.querySelector('.bubble')?.appendChild(suggestBar);
              }
              // Auto-title sidebar and save session
              const title = text.slice(0, 45) + (text.length > 45 ? '…' : '');
              Sidebar.updateTitle(sessionId, title || 'New Chat');
              
              // Reload sidebar to show updated chat in history
              setTimeout(() => {
                Sidebar.render();
              }, 100);
            }
          } catch {}
        }
      }

      content.classList.remove('typing-cursor');
      currentReader = null;
      if (window.Features && window.Features.clearCurrentStream) {
        window.Features.clearCurrentStream();
      }

    } catch (err) {
      UI.removeTypingIndicator();
      if (err.name === 'AbortError') {
        showError('Generation stopped');
      } else {
        showError('Network error — is the server running?');
        console.error(err);
      }
    } finally {
      isLoading = false;
      setInputDisabled(false);
      currentReader = null;
      if (window.Features && window.Features.clearCurrentStream) {
        window.Features.clearCurrentStream();
      }
    }
  }

  function regenerateLastResponse() {
    if (!lastUserMessage) {
      window.showToast('No message to regenerate');
      return;
    }
    
    // Remove last AI message
    const messages = document.querySelectorAll('.message-row.ai');
    if (messages.length > 0) {
      messages[messages.length - 1].remove();
    }
    
    sendMessage(lastUserMessage.text, true);
  }

  // Expose regenerate function globally
  window.regenerateLastResponse = regenerateLastResponse;

  async function loadSession(sessionId) {
    if (!sessionId) return;
    const msgsContainer = document.getElementById('messages');
    const prevRows = msgsContainer ? Array.from(msgsContainer.querySelectorAll('.message-row')) : [];
    const sourceTargets = prevRows.length ? prevRows : (UI.getWelcomeTargets ? UI.getWelcomeTargets() : []);
    const sourcePts = (window.DotMorph && sourceTargets.length)
      ? window.DotMorph.capture(sourceTargets, 210)
      : null;

    UI.clearMessages({ animate: false });
    pendingAttachment = null;
    clearFilePreview();
    try {
      const res = await fetch('/api/chat/sessions/' + sessionId + '/messages');
      if (!res.ok) return;
      const messages = await res.json();
      messages.forEach(msg => {
        if (msg.role === 'user') UI.appendUserMessage(msg.content, null, { animate: false });
        else {
          const { content } = UI.appendAIMessage();
          content.innerHTML = marked.parse(msg.content);
        }
      });

      if (sourcePts && window.DotMorph) {
        const newRows = msgsContainer ? Array.from(msgsContainer.querySelectorAll('.message-row')) : [];
        const dest = newRows.length ? newRows : (UI.getWelcomeTargets ? UI.getWelcomeTargets() : []);
        window.DotMorph.playTo(sourcePts, dest, { duration: 900, count: 200 });
      }
    } catch (e) { console.error('loadSession:', e); }
  }

  async function uploadFile(file) {
    const fd = new FormData();
    fd.append('file', file);
    showFilePreview({ filename: file.name, loading: true });
    try {
      const res = await fetch('/api/chat/upload', { method: 'POST', body: fd });
      if (!res.ok) { const e = await res.json(); alert(e.error || 'Upload failed'); clearFilePreview(); return; }
      const data = await res.json();
      pendingAttachment = data;
      showFilePreview(data);
    } catch { alert('Upload failed'); clearFilePreview(); }
  }

  function showFilePreview(file) {
    document.getElementById('filePreviewBar').style.display = 'flex';
    const item = document.getElementById('filePreviewItem');
    if (file.loading) { item.innerHTML = `⏳ Uploading ${UI.escapeHtml(file.filename)}…`; return; }
    if (file.type === 'image') item.innerHTML = `<img src="${file.content}" alt=""/> <span>${UI.escapeHtml(file.filename)}</span>`;
    else item.innerHTML = `📄 <span>${UI.escapeHtml(file.filename)}</span>`;
  }

  function clearFilePreview() {
    document.getElementById('filePreviewBar').style.display = 'none';
    document.getElementById('filePreviewItem').innerHTML = '';
    const fi = document.getElementById('fileInput');
    if (fi) fi.value = '';
  }

  function showError(msg) {
    const { content } = UI.appendAIMessage();
    content.innerHTML = `<span class="err-msg">⚠ ${UI.escapeHtml(msg)}</span>`;
  }

  async function runFourMindsAnalysis(sessionId, situation, attachment, opts = {}) {
    if (isLoading) return;
    if (!opts.skipUserAppend && opts.appendUser) {
      UI.appendUserMessage(situation, attachment);
    }
    UI.showTypingIndicator();
    isLoading = true;
    setInputDisabled(true);

    try {
      const res = await fetch('/api/four-minds/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId,
          situation,
          attachment: (attachment && attachment.type === 'text') ? attachment : null,
        }),
      });

      const data = await res.json().catch(() => ({ error: 'Unexpected response' }));
      UI.removeTypingIndicator();

      if (!res.ok) {
        if (res.status === 429 || data.error === 'rate_limit') {
          const firstName = (window._userName || 'buddy').split(' ')[0];
          const { content } = UI.appendAIMessage();
          content.innerHTML = `Ohh ${firstName}! Wait for a while, let me drink water 💧`;
        } else {
          showError(data.error || 'Failed to run Four Minds analysis');
        }
        return;
      }

      if (data.blocked) {
        const { content } = UI.appendAIMessage();
        content.innerHTML = `<p style="color: var(--accent); font-size: 18px; text-align: center; padding: 20px;">
          ${UI.escapeHtml(data.reply)}
        </p>`;
        return;
      }

      const { content } = UI.appendAIMessage(null, data.messageId);
      if (window.FourMinds) {
        window.FourMinds.renderInto(content, data, { animate: true });
      }

      const title = situation.slice(0, 45) + (situation.length > 45 ? '…' : '');
      Sidebar.updateTitle(sessionId, title || 'Four Minds');
      setTimeout(() => Sidebar.render(), 100);
      UI.scrollToBottom();
    } catch (err) {
      UI.removeTypingIndicator();
      showError('Network error — is the server running?');
      console.error(err);
    } finally {
      isLoading = false;
      setInputDisabled(false);
    }
  }

  async function sendFourMindsFollowUp(mindKey, question) {
    if (isLoading) return;
    const text = (question || '').trim();
    if (!text) return;

    let sessionId = Sidebar.activeChatId;
    if (!sessionId) sessionId = Sidebar.createNewChat();

    const mindNames = {
      idealist: 'Idealist Mind',
      shadow: 'Shadow Mind',
      rational: 'Rational Mind',
      intuitive: 'Intuitive Mind',
    };
    UI.appendUserMessage(`[${mindNames[mindKey] || 'Four Minds'}] ${text}`);
    UI.showTypingIndicator();
    isLoading = true;
    setInputDisabled(true);

    try {
      const res = await fetch('/api/four-minds/follow-up', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId, mindKey, question: text }),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: 'Follow-up failed' }));
        UI.removeTypingIndicator();
        showError(err.error || 'Failed to explore perspective');
        return;
      }

      const contentType = res.headers.get('content-type');
      if (contentType && contentType.includes('application/json')) {
        const data = await res.json();
        UI.removeTypingIndicator();
        if (data.blocked) {
          const { content } = UI.appendAIMessage();
          content.innerHTML = `<p style="color: var(--accent); font-size: 18px; text-align: center; padding: 20px;">${UI.escapeHtml(data.reply)}</p>`;
          return;
        }
      }

      const brandEl = document.querySelector('.topbar-center .brand-pill') || document.querySelector('.topbar-center');
      const brandPts = (brandEl && window.DotMorph) ? window.DotMorph.capture(brandEl, 95) : null;
      UI.removeTypingIndicator();
      const { row: aiRow, content } = UI.appendAIMessage();
      const aiBubble = aiRow ? aiRow.querySelector('.bubble') : null;
      const aiAvatar = aiRow ? aiRow.querySelector('.ai-avatar') : null;
      if (brandPts && aiBubble && window.DotMorph) {
        aiBubble.style.minHeight = '52px';
        aiBubble.style.minWidth = '150px';
        setTimeout(() => { aiBubble.style.minHeight = ''; aiBubble.style.minWidth = ''; }, 900);
        window.DotMorph.playTo(brandPts, aiAvatar ? [aiAvatar, aiBubble] : [aiBubble], {
          duration: 780,
          count: 95,
          outlineOnly: true,
          noBlur: true,
          revealAt: 0.45,
        });
      }
      content.classList.add('typing-cursor');

      let fullText = '';
      const reader = res.body.getReader();
      currentReader = reader;
      if (window.Features && window.Features.setCurrentStream) {
        window.Features.setCurrentStream(reader);
      }
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop();
        for (const line of lines) {
          if (!line.startsWith('data: ')) continue;
          const raw = line.slice(6).trim();
          if (!raw || raw === '[DONE]') continue;
          try {
            const parsed = JSON.parse(raw);
            if (parsed.token) {
              fullText += parsed.token;
              content.innerHTML = UI.enhanceCodeBlocks(marked.parse(fullText));
              UI.scrollToBottom();
            }
            if (parsed.done) {
              content.classList.remove('typing-cursor');
            }
          } catch {}
        }
      }
      content.classList.remove('typing-cursor');
    } catch (err) {
      UI.removeTypingIndicator();
      showError('Network error — is the server running?');
      console.error(err);
    } finally {
      isLoading = false;
      setInputDisabled(false);
      currentReader = null;
      if (window.Features && window.Features.clearCurrentStream) {
        window.Features.clearCurrentStream();
      }
    }
  }

  function setInputDisabled(v) {
    document.getElementById('messageInput').disabled = v;
    document.getElementById('sendBtn').disabled = v;
  }

  return { sendMessage, uploadFile, loadSession, clearFilePreview, regenerateLastResponse, sendFourMindsFollowUp };
})();
window.Chat = Chat;
