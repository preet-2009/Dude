document.addEventListener('DOMContentLoaded', async () => {

  // ── Bind Send & Input Immediately (never wait on network) ──
  const input   = document.getElementById('messageInput');
  const sendBtn = document.getElementById('sendBtn');

  function doSend() {
    if (!input) return;
    const text = input.value.trim();
    if (!text) return;
    Chat.sendMessage(text);
    input.value = '';
    input.style.height = 'auto';
  }

  if (sendBtn) {
    sendBtn.addEventListener('click', (e) => {
      e.preventDefault();
      doSend();
    });
  }

  if (input) {
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        doSend();
      }
    });

    input.addEventListener('input', () => {
      input.style.height = 'auto';
      input.style.height = Math.min(input.scrollHeight, 200) + 'px';
    });
  }

  // ── Auth check & load user ─────────────────
  let isOwner = false;
  try {
    const res = await fetch('/auth/me');
    if (!res.ok) { location.href = '/login'; return; }
    const { user } = await res.json();

    const userNameEl = document.getElementById('userName');
    if (userNameEl) userNameEl.textContent = user.name || 'User';

    const initial = (user.name || 'U')[0].toUpperCase();
    const html = user.avatar ? `<img src="${user.avatar}" alt="avatar"/>` : initial;
    const userAvatarEl = document.getElementById('userAvatar');
    if (userAvatarEl) userAvatarEl.innerHTML = html;

    // Expose name globally for use in chat.js
    window._userName = user.name || 'buddy';

    // Personalize welcome screen with first name
    const firstName = (user.name || 'there').split(' ')[0];
    const welcomeUserName = document.getElementById('welcomeUserName');
    if (welcomeUserName) welcomeUserName.textContent = firstName;

    isOwner = user.isOwner || false;

    if (isOwner && userNameEl) {
      userNameEl.innerHTML = `${user.name || 'Owner'} <span class="owner-badge">👑</span>`;
      
      // Add admin dashboard button for owner
      const topbarLeft = document.querySelector('.topbar-left');
      if (topbarLeft) {
        const adminBtn = document.createElement('button');
        adminBtn.className = 'icon-btn admin-btn';
        adminBtn.title = 'Admin Dashboard';
        adminBtn.innerHTML = `
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M12 2L2 7l10 5 10-5-10-5z"/>
            <path d="M2 17l10 5 10-5"/>
            <path d="M2 12l10 5 10-5"/>
          </svg>
        `;
        adminBtn.onclick = () => window.open('/admin', '_blank');
        topbarLeft.insertBefore(adminBtn, topbarLeft.firstChild);
      }
    }
  } catch (err) {
    console.error('Auth error:', err);
    location.href = '/login';
    return;
  }

  // ── Init sidebar — start fresh new chat if user hasn't started typing/sending yet ──
  try {
    await Sidebar.init();
    if (!document.querySelector('#messages .message-row')) {
      Sidebar.createNewChat();
      UI.clearMessages();
    }
  } catch (err) {
    console.error('Sidebar init error:', err);
  }

  // ── File upload ────────────────────────────
  const fileInput = document.getElementById('fileInput');
  const addBtn = document.querySelector('.add-btn');
  if (addBtn && fileInput) {
    addBtn.addEventListener('click', () => {
      console.log('Add button clicked');
      fileInput.click();
    });
    fileInput.addEventListener('change', (e) => {
      if (e.target.files[0]) Chat.uploadFile(e.target.files[0]);
    });
  }
  
  const removeFileBtn = document.getElementById('removeFileBtn');
  if (removeFileBtn) {
    removeFileBtn.addEventListener('click', () => Chat.clearFilePreview());
  }

  // ── New chat ───────────────────────────────
  const newChatBtn = document.getElementById('newChatBtn');
  if (newChatBtn) {
    newChatBtn.addEventListener('click', () => {
      const hs = document.getElementById('historySidebar');
      const ho = document.getElementById('historyOverlay');
      if (hs) hs.classList.remove('open');
      if (ho) ho.classList.remove('show');

      const ss = document.getElementById('settingsScreen');
      const md = document.getElementById('messages');
      if (ss && ss.style.display !== 'none') {
        ss.style.display = 'none';
        if (md) md.style.display = 'block';
      }

      const hadMessages = md && md.querySelectorAll('.message-row').length > 0;
      const btnPts = (!hadMessages && window.DotMorph) ? window.DotMorph.capture(newChatBtn, 120) : null;

      Sidebar.createNewChat();
      UI.clearMessages();
      if (btnPts && window.DotMorph && UI.getWelcomeTargets) {
        window.DotMorph.playTo(btnPts, UI.getWelcomeTargets(), { duration: 840, count: 120 });
      }
      if (Chat.clearFilePreview) Chat.clearFilePreview();
      input.value = '';
    });
  }

  // ── Sidebar toggle ─────────────────────────
  const sidebarToggle = document.getElementById('sidebarToggle');
  const sidebar = document.getElementById('sidebar');
  const sidebarClose = document.getElementById('sidebarClose');
  
  if (sidebarToggle && sidebar) {
    sidebarToggle.addEventListener('click', () => {
      // On mobile, toggle 'open' class; on desktop, toggle 'collapsed'
      if (window.innerWidth <= 768) {
        sidebar.classList.toggle('open');
      } else {
        sidebar.classList.toggle('collapsed');
      }
    });
  }
  
  if (sidebarClose && sidebar) {
    sidebarClose.addEventListener('click', () => {
      sidebar.classList.remove('open');
    });
  }

  // Close sidebar when clicking outside on mobile
  document.addEventListener('click', (e) => {
    if (window.innerWidth <= 768 && sidebar && sidebar.classList.contains('open')) {
      if (!sidebar.contains(e.target) && !sidebarToggle.contains(e.target)) {
        sidebar.classList.remove('open');
      }
    }
  });

  // ── Settings ───────────────────────────────
  const settingsScreen = document.getElementById('settingsScreen');
  const messagesDiv = document.getElementById('messages');
  const welcomeDiv = document.getElementById('welcome');
  
  function getActiveChatTargets() {
    if (!messagesDiv) return [];
    const rows = Array.from(messagesDiv.querySelectorAll('.message-row'));
    if (rows.length) return rows;
    return UI.getWelcomeTargets ? UI.getWelcomeTargets() : [];
  }

  const settingsBtn = document.getElementById('settingsBtn');
  if (settingsBtn && settingsScreen && messagesDiv) {
    settingsBtn.addEventListener('click', () => {
      const srcPts = window.DotMorph
        ? window.DotMorph.capture(getActiveChatTargets(), 200)
        : null;
      settingsScreen.style.display = 'block';
      messagesDiv.style.display = 'none';
      if (welcomeDiv) welcomeDiv.style.display = 'none';
      if (srcPts && window.DotMorph) {
        const items = Array.from(settingsScreen.querySelectorAll('.setting-item'));
        window.DotMorph.playTo(srcPts, items.length ? items : [settingsScreen], { duration: 820, count: 190 });
      }
    });
  }

  // ── History button ─────────────────────────
  const historyBtn = document.getElementById('historyBtn');
  const historySidebar = document.getElementById('historySidebar');
  const historyOverlay = document.getElementById('historyOverlay');
  const closeHistoryBtn = document.getElementById('closeHistoryBtn');

  function openHistoryWithMorph() {
    const srcPts = window.DotMorph && historyBtn ? window.DotMorph.capture(historyBtn, 110) : null;
    historySidebar.classList.add('open');
    historyOverlay.classList.add('show');
    if (srcPts && window.DotMorph) {
      const dest = Array.from(historySidebar.querySelectorAll('.new-chat-btn-history, .chat-item'));
      window.DotMorph.playTo(srcPts, dest.length ? dest : [historySidebar], { duration: 720, count: 110 });
    }
  }

  function closeHistoryWithMorph() {
    const items = historySidebar
      ? Array.from(historySidebar.querySelectorAll('.new-chat-btn-history, .chat-item'))
      : [];
    const srcPts = window.DotMorph && items.length ? window.DotMorph.capture(items, 100) : null;
    historySidebar.classList.remove('open');
    historyOverlay.classList.remove('show');
    if (srcPts && window.DotMorph && historyBtn) {
      window.DotMorph.playTo(srcPts, [historyBtn], { duration: 640, count: 100 });
    }
  }

  if (historyBtn && historySidebar && historyOverlay) {
    historyBtn.addEventListener('click', () => {
      if (historySidebar.classList.contains('open')) closeHistoryWithMorph();
      else openHistoryWithMorph();
    });
  }

  if (closeHistoryBtn && historySidebar && historyOverlay) {
    closeHistoryBtn.addEventListener('click', closeHistoryWithMorph);
  }

  // Close history sidebar when clicking overlay
  if (historyOverlay && historySidebar) {
    historyOverlay.addEventListener('click', closeHistoryWithMorph);
  }

  const closeSettingsBtn = document.getElementById('closeSettingsBtn');
  if (closeSettingsBtn && settingsScreen && messagesDiv) {
    closeSettingsBtn.addEventListener('click', () => {
      const items = Array.from(settingsScreen.querySelectorAll('.setting-item'));
      const srcPts = window.DotMorph
        ? window.DotMorph.capture(items.length ? items : [settingsScreen], 200)
        : null;
      settingsScreen.style.display = 'none';
      messagesDiv.style.display = 'block';
      if (welcomeDiv && messagesDiv.querySelectorAll('.message-row').length === 0) {
        welcomeDiv.style.display = 'flex';
      }
      if (srcPts && window.DotMorph) {
        window.DotMorph.playTo(srcPts, getActiveChatTargets(), { duration: 820, count: 190 });
      }
    });
  }

  // Settings functionality (theme removed)
  // Font size
  const fontSizeSelect = document.getElementById('fontSizeSelect');
  if (fontSizeSelect) {
    const savedFontSize = localStorage.getItem('fontSize') || 'medium';
    fontSizeSelect.value = savedFontSize;
    document.body.setAttribute('data-font-size', savedFontSize);
    
    fontSizeSelect.addEventListener('change', (e) => {
      const size = e.target.value;
      document.body.setAttribute('data-font-size', size);
      localStorage.setItem('fontSize', size);
    });
  }

  // Chat style
  const chatStyleSelect = document.getElementById('chatStyleSelect');
  if (chatStyleSelect) {
    const savedChatStyle = localStorage.getItem('chatStyle') || 'default';
    chatStyleSelect.value = savedChatStyle;
    document.body.setAttribute('data-chat-style', savedChatStyle);
    
    chatStyleSelect.addEventListener('change', (e) => {
      const style = e.target.value;
      document.body.setAttribute('data-chat-style', style);
      localStorage.setItem('chatStyle', style);
    });
  }

  // Reset chat
  const resetChatBtn = document.getElementById('resetChatBtn');
  if (resetChatBtn) {
    resetChatBtn.addEventListener('click', async () => {
      if (confirm('Are you sure you want to delete all conversations? This cannot be undone.')) {
        try {
          const sessions = await fetch('/api/chat/sessions').then(r => r.json());
          for (const session of sessions) {
            await fetch(`/api/chat/sessions/${session.id}`, { method: 'DELETE' });
          }
          Sidebar.createNewChat();
          UI.clearMessages();
          showToast('✓ All chats deleted');
        } catch (e) {
          showToast('⚠ Failed to reset chats');
        }
      }
    });
  }

  // ── User info click ────────────────────────
  const logoutBtn = document.getElementById('logoutBtn');
  if (logoutBtn) {
    logoutBtn.addEventListener('click', async () => {
      console.log('Logout clicked');
      await fetch('/auth/logout', { method: 'POST' });
      location.href = '/login';
    });
  }

  // ── Help Modal ─────────────────────────────
  const helpModal = document.getElementById('helpModalOverlay');
  const helpIconBtn = document.getElementById('helpIconBtn');
  const helpBtnTop = document.getElementById('helpBtnTop');
  const helpModalClose = document.getElementById('helpModalClose');

  function openHelpModal() {
    if (!helpModal) return;
    const trigger = helpBtnTop || helpIconBtn;
    const srcPts = window.DotMorph && trigger ? window.DotMorph.capture(trigger, 100) : null;
    helpModal.style.display = 'flex';
    const card = helpModal.querySelector('.ad-modal');
    if (srcPts && card && window.DotMorph) {
      window.DotMorph.playTo(srcPts, [card], { duration: 680, count: 100 });
    }
  }

  function closeHelpModal() {
    if (!helpModal) return;
    const card = helpModal.querySelector('.ad-modal');
    const trigger = helpBtnTop || helpIconBtn;
    const srcPts = window.DotMorph && card ? window.DotMorph.capture(card, 90) : null;
    helpModal.style.display = 'none';
    if (srcPts && trigger && window.DotMorph) {
      window.DotMorph.playTo(srcPts, [trigger], { duration: 620, count: 90 });
    }
  }

  if (helpIconBtn) helpIconBtn.addEventListener('click', openHelpModal);
  if (helpBtnTop) helpBtnTop.addEventListener('click', openHelpModal);
  if (helpModalClose) helpModalClose.addEventListener('click', closeHelpModal);

  // ── Toast ──────────────────────────────────
  function showToast(msg) {
    const t = document.createElement('div');
    t.className = 'toast';
    t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(() => t.classList.add('show'), 10);
    setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 300); }, 2500);
  }
  window.showToast = showToast;

  console.log('App initialized successfully');
});

function useChip(el) {
  const input = document.getElementById('messageInput');
  if (!input) return;
  const text = (el.dataset && el.dataset.prompt) ? el.dataset.prompt : el.textContent.trim().replace('...', '');
  input.value = text;
  input.style.height = 'auto';
  input.style.height = Math.min(input.scrollHeight, 200) + 'px';
  input.focus();
  if (window.DotMorph) {
    window.DotMorph.morph(el, document.querySelector('.input-box') || input, { duration: 620, count: 70 });
  }
}



  // ── NEW FEATURES INTEGRATION ───────────────

  // Theme toggle
  const themeToggleBtn = document.getElementById('themeToggleBtn');
  if (themeToggleBtn) {
    themeToggleBtn.addEventListener('click', () => {
      Features.toggleTheme();
    });
  }

  // Search button
  const searchBtn = document.getElementById('searchBtn');
  const searchBar = document.getElementById('searchBar');
  const searchInput = document.getElementById('searchInput');
  const closeSearchBtn = document.getElementById('closeSearchBtn');
  const searchResults = document.getElementById('searchResults');

  if (searchBtn && searchBar) {
    searchBtn.addEventListener('click', () => {
      const srcPts = window.DotMorph ? window.DotMorph.capture(searchBtn, 75) : null;
      searchBar.style.display = 'flex';
      searchInput.focus();
      if (srcPts && window.DotMorph) {
        window.DotMorph.playTo(srcPts, [searchBar], { duration: 620, count: 75 });
      }
    });
  }

  if (closeSearchBtn && searchBar && searchResults) {
    closeSearchBtn.addEventListener('click', () => {
      const srcPts = window.DotMorph ? window.DotMorph.capture(searchBar, 65) : null;
      searchBar.style.display = 'none';
      searchResults.style.display = 'none';
      searchInput.value = '';
      if (srcPts && searchBtn && window.DotMorph) {
        window.DotMorph.playTo(srcPts, [searchBtn], { duration: 580, count: 65 });
      }
    });
  }

  if (searchInput) {
    let searchTimeout;
    searchInput.addEventListener('input', (e) => {
      clearTimeout(searchTimeout);
      const query = e.target.value.trim();
      
      if (!query) {
        searchResults.style.display = 'none';
        return;
      }

      searchTimeout = setTimeout(async () => {
        if (!Sidebar.activeChatId) return;
        const results = await Features.searchInChat(Sidebar.activeChatId, query);
        
        if (results.length === 0) {
          searchResults.innerHTML = '<div style="padding:16px;text-align:center;color:var(--text3)">No results found</div>';
          searchResults.style.display = 'block';
          return;
        }

        searchResults.innerHTML = results.map(msg => `
          <div class="search-result-item" onclick="document.getElementById('messages').scrollTo({top:0,behavior:'smooth'})">
            <div class="search-result-role">${msg.role === 'user' ? 'You' : 'DUDE'}</div>
            <div class="search-result-content">${UI.escapeHtml(msg.content)}</div>
          </div>
        `).join('');
        searchResults.style.display = 'block';
      }, 300);
    });
  }

  // Voice input
  const micBtn = document.getElementById('micBtn');
  if (micBtn) {
    micBtn.addEventListener('click', () => {
      if (micBtn.classList.contains('recording')) {
        Features.stopVoiceInput();
      } else {
        Features.startVoiceInput();
      }
    });
  }

  // Multi-file upload
  const multiFileInput = document.getElementById('fileInput');
  if (multiFileInput) {
    multiFileInput.addEventListener('change', (e) => {
      if (e.target.files.length > 0) {
        Features.addFiles(e.target.files);
      }
    });
  }

  // Add keyboard shortcuts info to help modal
  const helpModalBody = document.querySelector('.help-modal-body');
  if (helpModalBody) {
    const shortcutsSection = document.createElement('div');
    shortcutsSection.className = 'help-section';
    shortcutsSection.innerHTML = `
      <h3>Keyboard Shortcuts</h3>
      <div class="shortcuts-list">
        <div class="shortcut-item">
          <span class="shortcut-action">New Chat</span>
          <div class="shortcut-keys">
            <span class="key">Ctrl</span>
            <span class="key">K</span>
          </div>
        </div>
        <div class="shortcut-item">
          <span class="shortcut-action">Search</span>
          <div class="shortcut-keys">
            <span class="key">Ctrl</span>
            <span class="key">/</span>
          </div>
        </div>
        <div class="shortcut-item">
          <span class="shortcut-action">Export Chat</span>
          <div class="shortcut-keys">
            <span class="key">Ctrl</span>
            <span class="key">E</span>
          </div>
        </div>
        <div class="shortcut-item">
          <span class="shortcut-action">Toggle Theme</span>
          <div class="shortcut-keys">
            <span class="key">Ctrl</span>
            <span class="key">Shift</span>
            <span class="key">T</span>
          </div>
        </div>
        <div class="shortcut-item">
          <span class="shortcut-action">Stop Generation</span>
          <div class="shortcut-keys">
            <span class="key">Esc</span>
          </div>
        </div>
      </div>
    `;
    helpModalBody.appendChild(shortcutsSection);
  }

  console.log('All features initialized');


  // ── AVATAR UPLOAD ──────────────────────────
  const uploadAvatarBtn = document.getElementById('uploadAvatarBtn');
  const avatarInput = document.getElementById('avatarInput');

  if (uploadAvatarBtn && avatarInput) {
    uploadAvatarBtn.addEventListener('click', () => {
      avatarInput.click();
    });

    avatarInput.addEventListener('change', async (e) => {
      const file = e.target.files[0];
      if (!file) return;

      const reader = new FileReader();
      reader.onload = async (event) => {
        const base64 = event.target.result;
        
        try {
          const res = await fetch('/api/features/avatar', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ avatar: base64 }),
          });

          if (res.ok) {
            // Update avatar display
            const userAvatarEl = document.getElementById('userAvatar');
            if (userAvatarEl) {
              userAvatarEl.innerHTML = `<img src="${base64}" alt="avatar"/>`;
            }
            showToast('✓ Avatar updated');
          } else {
            showToast('⚠ Failed to update avatar');
          }
        } catch (err) {
          console.error('Avatar upload error:', err);
          showToast('⚠ Upload failed');
        }
      };
      reader.readAsDataURL(file);
    });
  }

  // ── 2FA SETUP ──────────────────────────────
  const setup2faBtn = document.getElementById('setup2faBtn');
  const twoFAModal = document.getElementById('twoFAModalOverlay');
  const twoFAModalClose = document.getElementById('twoFAModalClose');
  const twoFASetup = document.getElementById('twoFASetup');
  const twoFADisable = document.getElementById('twoFADisable');
  const verify2FABtn = document.getElementById('verify2FABtn');
  const disable2FABtn = document.getElementById('disable2FABtn');
  const qrCodeImage = document.getElementById('qrCodeImage');
  const secretCode = document.getElementById('secretCode');
  const verificationCode = document.getElementById('verificationCode');

  if (setup2faBtn && twoFAModal) {
    setup2faBtn.addEventListener('click', async () => {
      const srcPts = window.DotMorph ? window.DotMorph.capture(setup2faBtn, 90) : null;
      twoFAModal.style.display = 'flex';
      const card = twoFAModal.querySelector('.ad-modal');
      if (srcPts && card && window.DotMorph) {
        window.DotMorph.playTo(srcPts, [card], { duration: 680, count: 90 });
      }
      
      // Check if 2FA is already enabled
      try {
        const res = await fetch('/auth/me');
        const { user } = await res.json();
        
        if (user.two_fa_enabled) {
          twoFASetup.style.display = 'none';
          twoFADisable.style.display = 'block';
        } else {
          // Setup new 2FA
          const setupRes = await fetch('/api/features/2fa/setup', { method: 'POST' });
          const data = await setupRes.json();
          
          qrCodeImage.src = data.qrCode;
          secretCode.textContent = data.secret;
          
          twoFASetup.style.display = 'block';
          twoFADisable.style.display = 'none';
        }
      } catch (err) {
        console.error('2FA setup error:', err);
        showToast('⚠ Failed to setup 2FA');
        twoFAModal.style.display = 'none';
      }
    });
  }

  if (twoFAModalClose) {
    twoFAModalClose.addEventListener('click', () => {
      twoFAModal.style.display = 'none';
      verificationCode.value = '';
    });
  }

  if (verify2FABtn && verificationCode) {
    verify2FABtn.addEventListener('click', async () => {
      const code = verificationCode.value.trim();
      if (code.length !== 6) {
        showToast('⚠ Enter 6-digit code');
        return;
      }

      try {
        const res = await fetch('/api/features/2fa/verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: code }),
        });

        if (res.ok) {
          showToast('✓ 2FA enabled successfully');
          twoFAModal.style.display = 'none';
          document.getElementById('2faStatus').textContent = 'Enabled';
          setup2faBtn.textContent = 'Disable';
        } else {
          showToast('⚠ Invalid code');
        }
      } catch (err) {
        console.error('2FA verify error:', err);
        showToast('⚠ Verification failed');
      }
    });
  }

  if (disable2FABtn) {
    disable2FABtn.addEventListener('click', async () => {
      try {
        const res = await fetch('/api/features/2fa/disable', { method: 'POST' });
        if (res.ok) {
          showToast('✓ 2FA disabled');
          twoFAModal.style.display = 'none';
          document.getElementById('2faStatus').textContent = 'Not enabled';
          setup2faBtn.textContent = 'Setup';
        }
      } catch (err) {
        console.error('2FA disable error:', err);
        showToast('⚠ Failed to disable 2FA');
      }
    });
  }

  console.log('All settings features initialized');


  // ── IMAGE GENERATION ───────────────────────
  const imageGenBtn = document.getElementById('imageGenBtn');

  if (imageGenBtn) {
    imageGenBtn.addEventListener('click', () => {
      const input = document.getElementById('messageInput');
      input.value = '/image ';
      input.focus();
      showToast('💡 Type your image prompt after /image');
    });
  }

  console.log('Image generation initialized');
