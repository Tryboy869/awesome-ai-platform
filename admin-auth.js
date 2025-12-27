// admin-auth.js - Admin Authentication & Unlimited Access System
// Include this file in ALL HTML pages to enable admin access

(function() {
  'use strict';
  
  const ADMIN_STORAGE_KEY = 'awesome_ai_admin_access';
  const ADMIN_SESSION_KEY = 'awesome_ai_admin_session';
  
  // Check if user is admin
  function isAdmin() {
    const adminSession = sessionStorage.getItem(ADMIN_SESSION_KEY);
    const adminAccess = localStorage.getItem(ADMIN_STORAGE_KEY);
    return adminSession === 'true' || adminAccess === 'true';
  }
  
  // Verify admin key
  async function verifyAdminKey(key) {
    try {
      const response = await fetch('/api/admin/verify', {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',
          'X-Admin-Key': key
        },
        body: JSON.stringify({ key })
      });
      
      return response.ok;
    } catch (error) {
      return false;
    }
  }
  
  // Show admin access prompt
  function showAdminPrompt() {
    const existingPrompt = document.getElementById('admin-access-prompt');
    if (existingPrompt) return;
    
    const promptHTML = `
      <div id="admin-access-prompt" style="
        position: fixed;
        top: 0;
        left: 0;
        right: 0;
        bottom: 0;
        background: rgba(0, 0, 0, 0.8);
        display: flex;
        align-items: center;
        justify-content: center;
        z-index: 99999;
        backdrop-filter: blur(5px);
      ">
        <div style="
          background: white;
          padding: 40px;
          border-radius: 20px;
          max-width: 450px;
          width: 90%;
          box-shadow: 0 20px 60px rgba(0, 0, 0, 0.5);
        ">
          <div style="text-align: center; margin-bottom: 30px;">
            <i class="fas fa-shield-halved" style="font-size: 48px; color: #667eea; margin-bottom: 15px;"></i>
            <h2 style="color: #2d3748; font-size: 24px; margin-bottom: 10px;">Admin Access</h2>
            <p style="color: #718096; font-size: 14px;">Enter admin key for unlimited access</p>
          </div>
          
          <input 
            type="password" 
            id="admin-key-input" 
            placeholder="Enter admin key"
            style="
              width: 100%;
              padding: 12px 16px;
              border: 2px solid #e2e8f0;
              border-radius: 10px;
              font-size: 14px;
              margin-bottom: 20px;
            "
          >
          
          <div style="display: flex; gap: 10px;">
            <button 
              onclick="window.verifyAdmin()" 
              style="
                flex: 1;
                padding: 12px;
                background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
                color: white;
                border: none;
                border-radius: 10px;
                font-weight: 600;
                cursor: pointer;
                font-size: 14px;
              "
            >
              Verify
            </button>
            <button 
              onclick="window.closeAdminPrompt()" 
              style="
                flex: 1;
                padding: 12px;
                background: #e2e8f0;
                color: #2d3748;
                border: none;
                border-radius: 10px;
                font-weight: 600;
                cursor: pointer;
                font-size: 14px;
              "
            >
              Cancel
            </button>
          </div>
          
          <div id="admin-error" style="
            display: none;
            margin-top: 15px;
            padding: 12px;
            background: #fed7d7;
            color: #c53030;
            border-radius: 8px;
            font-size: 13px;
          "></div>
          
          <div id="admin-success" style="
            display: none;
            margin-top: 15px;
            padding: 12px;
            background: #c6f6d5;
            color: #276749;
            border-radius: 8px;
            font-size: 13px;
          "></div>
        </div>
      </div>
    `;
    
    document.body.insertAdjacentHTML('beforeend', promptHTML);
    
    document.getElementById('admin-key-input').addEventListener('keypress', (e) => {
      if (e.key === 'Enter') {
        window.verifyAdmin();
      }
    });
  }
  
  // Verify admin key
  window.verifyAdmin = async function() {
    const input = document.getElementById('admin-key-input');
    const errorDiv = document.getElementById('admin-error');
    const successDiv = document.getElementById('admin-success');
    const key = input.value.trim();
    
    if (!key) {
      errorDiv.textContent = 'Please enter admin key';
      errorDiv.style.display = 'block';
      return;
    }
    
    errorDiv.style.display = 'none';
    successDiv.style.display = 'none';
    
    const isValid = await verifyAdminKey(key);
    
    if (isValid) {
      sessionStorage.setItem(ADMIN_SESSION_KEY, 'true');
      localStorage.setItem(ADMIN_STORAGE_KEY, 'true');
      
      successDiv.textContent = 'Admin access granted! Reloading...';
      successDiv.style.display = 'block';
      
      setTimeout(() => {
        window.closeAdminPrompt();
        location.reload();
      }, 1000);
    } else {
      errorDiv.textContent = 'Invalid admin key';
      errorDiv.style.display = 'block';
    }
  };
  
  // Close admin prompt
  window.closeAdminPrompt = function() {
    const prompt = document.getElementById('admin-access-prompt');
    if (prompt) {
      prompt.remove();
    }
  };
  
  // Logout admin
  window.logoutAdmin = function() {
    sessionStorage.removeItem(ADMIN_SESSION_KEY);
    localStorage.removeItem(ADMIN_STORAGE_KEY);
    location.reload();
  };
  
  // Add admin badge to navbar
  function addAdminBadge() {
    if (!isAdmin()) return;
    
    const navbar = document.querySelector('.navbar, nav');
    if (!navbar) return;
    
    const existingBadge = document.getElementById('admin-badge');
    if (existingBadge) return;
    
    const badge = document.createElement('div');
    badge.id = 'admin-badge';
    badge.style.cssText = `
      position: fixed;
      top: 10px;
      right: 10px;
      background: linear-gradient(135deg, #48bb78 0%, #38a169 100%);
      color: white;
      padding: 8px 16px;
      border-radius: 20px;
      font-size: 12px;
      font-weight: 600;
      z-index: 9999;
      box-shadow: 0 4px 12px rgba(72, 187, 120, 0.4);
      display: flex;
      align-items: center;
      gap: 8px;
      cursor: pointer;
    `;
    
    badge.innerHTML = `
      <i class="fas fa-crown"></i>
      ADMIN MODE
      <span style="margin-left: 8px; opacity: 0.8; cursor: pointer;" onclick="window.logoutAdmin()" title="Logout Admin">
        <i class="fas fa-sign-out-alt"></i>
      </span>
    `;
    
    document.body.appendChild(badge);
  }
  
  // Override user credits for admin
  function overrideCreditsForAdmin() {
    if (!isAdmin()) return;
    
    const user = JSON.parse(localStorage.getItem('github_user') || '{}');
    
    if (user && user.id) {
      user.credits_used = 0;
      user.credits_limit = 999999;
      user.is_admin = true;
      
      localStorage.setItem('github_user', JSON.stringify(user));
    }
  }
  
  // Add admin access button (Ctrl+Shift+A shortcut)
  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey && e.shiftKey && e.key === 'A') {
      e.preventDefault();
      
      if (isAdmin()) {
        if (confirm('You are already in admin mode. Logout?')) {
          window.logoutAdmin();
        }
      } else {
        showAdminPrompt();
      }
    }
  });
  
  // Initialize on page load
  window.addEventListener('DOMContentLoaded', () => {
    if (isAdmin()) {
      addAdminBadge();
      overrideCreditsForAdmin();
      
      console.log('%c🔓 ADMIN MODE ACTIVE', 'color: #48bb78; font-size: 16px; font-weight: bold;');
      console.log('%c✅ Unlimited access granted', 'color: #48bb78; font-size: 12px;');
      console.log('%c⏱️  Rate limits: 5min pauses still apply', 'color: #ed8936; font-size: 12px;');
    }
  });
  
  // Expose admin status globally
  window.isAdminMode = isAdmin;
  
})();