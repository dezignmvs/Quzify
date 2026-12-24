/**
 * Sibaq '26 Admin Authentication
 * Validates template credentials and redirects to admin dashboard.
 */

document.addEventListener('DOMContentLoaded', () => {
  // Shared-link isolation guard: if this browser session was opened via a shared Question/Valuation link,
  // prevent navigating to Admin Sign In and redirect straight back to the locked shared link.
  try {
    const rawTabLock = sessionStorage.getItem('sibaq_shared_link_lock');
    if (rawTabLock) {
      const parsedLock = JSON.parse(rawTabLock);
      if (parsedLock && parsedLock.lockedUrl) {
        window.location.replace(parsedLock.lockedUrl);
        return;
      }
    }
  } catch (e) {
    // ignore storage errors
  }

  // DOM Elements
  const authForm = document.getElementById('authForm');
  const submitBtn = document.getElementById('submitBtn');
  const alertBanner = document.getElementById('alertBanner');

  // Input Fields
  const emailInput = document.getElementById('email');
  const passwordInput = document.getElementById('password');
  const togglePasswordBtn = document.getElementById('togglePassword');
  const forgotLink = document.getElementById('forgotLink');

  // Error Containers
  const emailError = document.getElementById('emailError');
  const passwordError = document.getElementById('passwordError');

  /* ==========================================================================
     Password Visibility Toggle
     ========================================================================== */
  if (togglePasswordBtn) {
    togglePasswordBtn.addEventListener('click', () => {
      const isPassword = passwordInput.getAttribute('type') === 'password';
      passwordInput.setAttribute('type', isPassword ? 'text' : 'password');
      togglePasswordBtn.classList.toggle('active', isPassword);
    });
  }

  /* ==========================================================================
     Forgot Password Link Handling
     ========================================================================== */
  if (forgotLink) {
    forgotLink.addEventListener('click', (e) => {
      e.preventDefault();
      showAlert('Password reset instructions sent to admin email.', 'success');
    });
  }

  /* ==========================================================================
     Form Validation & Submission
     ========================================================================== */
  function validateEmail(email) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  }

  function clearErrors() {
    if (emailError) {
      emailError.classList.remove('active');
      emailError.textContent = '';
    }
    if (passwordError) {
      passwordError.classList.remove('active');
      passwordError.textContent = '';
    }

    document.querySelectorAll('.input-wrapper').forEach((w) => w.classList.remove('error'));
  }

  function showAlert(message, type = 'error') {
    if (!alertBanner) return;
    alertBanner.textContent = message;
    alertBanner.className = `alert-banner ${type}`;
    alertBanner.style.display = 'block';
  }

  function hideAlert() {
    if (!alertBanner) return;
    alertBanner.style.display = 'none';
    alertBanner.className = 'alert-banner';
  }

  // Clear error highlight on input typing
  [emailInput, passwordInput].forEach((input) => {
    if (!input) return;
    input.addEventListener('input', () => {
      const wrapper = input.closest('.input-wrapper');
      if (wrapper) wrapper.classList.remove('error');
      const errEl = input.closest('.form-group')?.querySelector('.field-error');
      if (errEl) errEl.classList.remove('active');
    });
  });

  if (authForm) {
    authForm.addEventListener('submit', (e) => {
      e.preventDefault();
      clearErrors();
      hideAlert();

      let hasError = false;

      // Validate Email or Registration ID
      const emailVal = emailInput.value.trim();
      if (!emailVal) {
        emailError.textContent = 'Please enter your admin email or ID.';
        emailError.classList.add('active');
        emailInput.closest('.input-wrapper').classList.add('error');
        hasError = true;
      } else if (emailVal.includes('@') && !validateEmail(emailVal)) {
        emailError.textContent = 'Please enter a valid email address.';
        emailError.classList.add('active');
        emailInput.closest('.input-wrapper').classList.add('error');
        hasError = true;
      }

      // Validate Password
      const passwordVal = passwordInput.value;
      if (!passwordVal) {
        passwordError.textContent = 'Password is required.';
        passwordError.classList.add('active');
        passwordInput.closest('.input-wrapper').classList.add('error');
        hasError = true;
      }

      if (hasError) return;

      // Simulated Authentication
      submitBtn.classList.add('loading');
      submitBtn.disabled = true;

      setTimeout(async () => {
        const normalizedEmail = emailVal.toLowerCase();
        // Check saved Judge Role accounts (localStorage + Firebase Cloud Firestore)
        let matchedRole = null;
        const rolesList = [];
        try {
          const savedRoles = JSON.parse(localStorage.getItem('sibaq_roles') || '[]');
          if (Array.isArray(savedRoles)) rolesList.push(...savedRoles);
        } catch (err) {}

        if (window.SibaqFirebase?.db && window.SibaqFirebase?.collection && window.SibaqFirebase?.getDocs) {
          try {
            const { db, collection, getDocs } = window.SibaqFirebase;
            const snap = await getDocs(collection(db, 'roles'));
            snap.forEach((docSnap) => {
              const data = docSnap.data();
              if (data) rolesList.push({ ...data, id: data.id || docSnap.id });
            });
          } catch (err) {}
        }

        matchedRole = rolesList.find(
          (r) =>
            r &&
            String(r.username || '').trim().toLowerCase() === normalizedEmail &&
            String(r.password || '') === passwordVal
        );

        submitBtn.classList.remove('loading');
        submitBtn.disabled = false;

        // Match template Admin credentials or Judge Role credentials
        if (normalizedEmail === 'zuhail@sibaq.com' && passwordVal === '340340') {
          try {
            sessionStorage.removeItem('sibaq_shared_link_lock');
            localStorage.removeItem('sibaq_shared_link_lock');
          } catch (e) {
            // ignore storage errors
          }
          // Save admin session
          sessionStorage.setItem('sibaq_auth', JSON.stringify({
            name: 'Zuhail',
            email: 'zuhail@sibaq.com',
            regId: 'SBQ-340340',
            role: 'Festival Administrator',
            category: 'Senior Arts',
            institution: 'Darul Huda Islamic University',
            loginTime: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
          }));

          showAlert('Admin credentials verified! Loading dashboard...', 'success');
          setTimeout(() => {
            window.location.href = window.location.pathname.includes('/admin/') ? 'dashboard.html' : '/admin/dashboard.html';
          }, 500);
        } else if (matchedRole) {
          try {
            sessionStorage.removeItem('sibaq_shared_link_lock');
            localStorage.removeItem('sibaq_shared_link_lock');
          } catch (e) {}
          sessionStorage.setItem('sibaq_auth', JSON.stringify({
            name: matchedRole.username,
            email: matchedRole.username,
            role: 'judge',
            assignedProgram: matchedRole.programName || '',
            loginTime: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
          }));

          showAlert(`Judge "${matchedRole.username}" verified! Loading assigned panel...`, 'success');
          setTimeout(() => {
            window.location.href = window.location.pathname.includes('/admin/') ? 'dashboard.html' : '/admin/dashboard.html';
          }, 500);
        } else {
          showAlert('Invalid username/email or password. Please try again.', 'error');
        }
      }, 700);
    });
  }
});
