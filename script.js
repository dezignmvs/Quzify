/**
 * Sibaq '26 Participant Portal Logic
 * Strictly validates Chest Number (e.g. A10) against Admin-entered records (Firebase + IndexedDB)
 * and routes verified candidates to their dashboard with their programs & Start Exam option.
 */

document.addEventListener('DOMContentLoaded', () => {
  // Shared-link isolation guard: if this browser session is locked to a shared Question/Valuation link,
  // block access to the participant portal and redirect back to the shared link.
  try {
    const rawLock = sessionStorage.getItem('sibaq_shared_link_lock') || (!sessionStorage.getItem('sibaq_auth') ? localStorage.getItem('sibaq_shared_link_lock') : null);
    if (rawLock) {
      const parsedLock = JSON.parse(rawLock);
      if (parsedLock && parsedLock.lockedUrl) {
        window.location.replace(parsedLock.lockedUrl);
        return;
      }
    }
  } catch (e) {
    // ignore storage errors
  }

  const chestForm = document.getElementById('chestForm');
  const chestInput = document.getElementById('chestNumber');
  const chestError = document.getElementById('chestError');
  const mobilePasswordInput = document.getElementById('mobilePassword');
  const mobilePasswordError = document.getElementById('mobilePasswordError');
  const toggleMobilePassBtn = document.getElementById('toggleMobilePassBtn');
  const submitBtn = document.getElementById('submitBtn');
  const alertBanner = document.getElementById('alertBanner');
  const quickSample = document.getElementById('quickSample');

  if (toggleMobilePassBtn && mobilePasswordInput) {
    toggleMobilePassBtn.addEventListener('click', () => {
      const isPass = mobilePasswordInput.type === 'password';
      mobilePasswordInput.type = isPass ? 'text' : 'password';
    });
  }

  const DB_NAME = 'SibaqRecordsDB';
  const DB_VERSION = 2;
  const STORE_NAME = 'records';
  const STUDENTS_STORE = 'students';

  async function applyProgramBrandingOnLogin() {
    try {
      const { records } = await fetchAdminData();
      if (!records || records.length === 0) return;

      const params = new URLSearchParams(window.location.search);
      const reqProg = (params.get('program') || params.get('p') || '').trim().toLowerCase();

      let targetRec = null;
      if (reqProg) {
        targetRec = records.find(
          (r) =>
            String(r.slug || '').trim().toLowerCase() === reqProg ||
            String(r.id || '').trim().toLowerCase() === reqProg ||
            String(r.programName || '').trim().toLowerCase() === reqProg
        );
      }
      if (!targetRec) {
        targetRec = records.find((r) => r.programName);
      }
      if (!targetRec || !targetRec.programName) return;

      document.title = `${targetRec.programName} — Online Examination Portal`;
      const brandTitle = document.getElementById('portalBrandTitle');
      const brandLogo = document.getElementById('portalBrandLogo');
      if (brandTitle) brandTitle.textContent = targetRec.programName;
      if (brandLogo && targetRec.titlePngUrl) {
        brandLogo.src = targetRec.titlePngUrl;
        brandLogo.alt = targetRec.programName;
        brandLogo.style.display = 'block';
      }
      if (targetRec.titlePngUrl) {
        let fav = document.querySelector('link[rel="icon"]');
        if (!fav) {
          fav = document.createElement('link');
          fav.rel = 'icon';
          document.head.appendChild(fav);
        }
        fav.href = targetRec.titlePngUrl;
      }
      if (Array.isArray(targetRec.themeColors) && targetRec.themeColors.length > 0) {
        const primary = targetRec.themeColors[0];
        const grad = targetRec.themeColors.length >= 2
          ? `linear-gradient(135deg, ${targetRec.themeColors.join(', ')})`
          : primary;
        const topbar = document.querySelector('.exam-topbar');
        if (topbar) topbar.style.borderBottom = `3px solid ${primary}`;
        if (submitBtn) submitBtn.style.background = grad;
      }
    } catch (e) {}
  }

  // Program logo, name, and theme colors apply after candidate login (on dashboard/exam/result pages)

  if (quickSample && chestInput) {
    quickSample.addEventListener('click', () => {
      chestInput.value = 'A10';
      clearErrors();
      chestInput.focus();
    });
  }

  function clearErrors() {
    if (chestError) {
      chestError.classList.remove('active');
      chestError.textContent = '';
    }
    if (mobilePasswordError) {
      mobilePasswordError.classList.remove('active');
      mobilePasswordError.textContent = '';
    }
    const wrap = chestInput ? chestInput.closest('.input-wrapper') : null;
    if (wrap) wrap.classList.remove('error');
    const mobWrap = mobilePasswordInput ? mobilePasswordInput.closest('.input-wrapper') : null;
    if (mobWrap) mobWrap.classList.remove('error');
    if (alertBanner) {
      alertBanner.style.display = 'none';
      alertBanner.className = 'alert-banner';
    }
  }

  if (mobilePasswordInput) {
    mobilePasswordInput.addEventListener('input', clearErrors);
  }

  function showAlert(msg, type = 'error') {
    if (!alertBanner) return;
    alertBanner.textContent = msg;
    alertBanner.className = `alert-banner ${type}`;
    alertBanner.style.display = 'block';
  }

  if (chestInput) {
    chestInput.addEventListener('input', () => {
      chestInput.value = chestInput.value.replace(/[^0-9a-zA-Z_-]/g, '').toUpperCase();
      clearErrors();
    });
  }

  // Open local IndexedDB (shared with Admin panel on same origin)
  function openIndexedDB() {
    return new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) {
        reject(new Error('IndexedDB not supported'));
        return;
      }
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STUDENTS_STORE)) {
          db.createObjectStore(STUDENTS_STORE, { keyPath: 'chestNo' });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  function getStoreAllFromIndexedDB(storeName) {
    return openIndexedDB()
      .then((db) => {
        return new Promise((resolve) => {
          if (!db.objectStoreNames.contains(storeName)) {
            resolve([]);
            return;
          }
          const tx = db.transaction([storeName], 'readonly');
          const store = tx.objectStore(storeName);
          const req = store.getAll();
          req.onsuccess = () => resolve(req.result || []);
          req.onerror = () => resolve([]);
        });
      })
      .catch(() => []);
  }

  function getSavedExamsMap() {
    try {
      return JSON.parse(localStorage.getItem('sibaq_exams') || '{}');
    } catch (e) {
      return {};
    }
  }

  function makeProgramExamKey(programName, category) {
    return `${(programName || '').trim().toLowerCase()}__${(category || '').trim().toLowerCase()}`;
  }

  // Fetch all admin-registered students & program records (merging Firebase + IndexedDB)
  async function fetchAdminData() {
    const studentsMap = new Map();
    const recordsMap = new Map();

    // 1. Read local IndexedDB first
    const [localStudents, localRecords] = await Promise.all([
      getStoreAllFromIndexedDB(STUDENTS_STORE),
      getStoreAllFromIndexedDB(STORE_NAME)
    ]);

    localStudents.forEach((s) => {
      if (s && s.chestNo) {
        studentsMap.set(String(s.chestNo).trim().toLowerCase(), s);
      }
    });

    localRecords.forEach((r) => {
      if (r && r.id) {
        recordsMap.set(String(r.id), r);
      }
    });

    // 2. Read Firebase Cloud Firestore if available
    if (window.SibaqFirebase?.db && window.SibaqFirebase?.collection && window.SibaqFirebase?.getDocs) {
      try {
        const { db, collection, getDocs } = window.SibaqFirebase;
        const [studSnap, recSnap] = await Promise.all([
          getDocs(collection(db, STUDENTS_STORE)),
          getDocs(collection(db, STORE_NAME))
        ]);

        studSnap.forEach((docSnap) => {
          const data = docSnap.data();
          const cNo = String(data.chestNo || docSnap.id).trim();
          if (cNo) {
            studentsMap.set(cNo.toLowerCase(), { ...data, chestNo: cNo });
          }
        });

        recSnap.forEach((docSnap) => {
          const data = docSnap.data();
          const rId = String(data.id || docSnap.id);
          recordsMap.set(rId, { ...data, id: rId });
        });
      } catch (err) {
        console.warn('Firebase lookup note (using local admin records):', err);
      }
    }

    return {
      students: Array.from(studentsMap.values()),
      records: Array.from(recordsMap.values())
    };
  }

  // Verify chest number + mobile password against Admin-entered candidates/records
  async function verifyAdminCandidate(enteredCode, enteredMobile) {
    const cleanCode = enteredCode.trim();
    const lowerCode = cleanCode.toLowerCase();
    const enteredMobDigits = String(enteredMobile || '').replace(/\D/g, '');
    const { students, records } = await fetchAdminData();
    const savedExams = getSavedExamsMap();

    // Find matching candidate by Candidate ID (chestNo)
    let matchedStudent = students.find((s) => {
      const sChest = String(s.chestNo || '').trim().toLowerCase();
      return sChest === lowerCode;
    });

    // Verify Mobile Number password if student has a registered mobileNo
    if (matchedStudent && matchedStudent.mobileNo) {
      const regDigits = String(matchedStudent.mobileNo).replace(/\D/g, '');
      const isMatch =
        regDigits === enteredMobDigits ||
        (regDigits.length >= 8 && enteredMobDigits.length >= 8 && regDigits.slice(-10) === enteredMobDigits.slice(-10)) ||
        String(matchedStudent.mobileNo).trim().toLowerCase() === String(enteredMobile || '').trim().toLowerCase();
      if (!isMatch) {
        return { error: 'wrong_password' };
      }
    }

    // Also check if chest number was directly assigned in a program record
    const matchingRecordsByChest = records.filter((r) => {
      const rChest = String(r.chestNo || '').trim().toLowerCase();
      const rCand = String(r.candidate || '').trim().toLowerCase();
      return (
        rChest === lowerCode ||
        rCand.includes(`(#${lowerCode})`) ||
        rCand === lowerCode
      );
    });

    if (!matchedStudent && matchingRecordsByChest.length === 0) {
      return null; // Not registered by Admin -> deny access
    }

    const candidateName = matchedStudent
      ? matchedStudent.name
      : (matchingRecordsByChest[0].candidate || '').replace(/\s*\(#.*\)\s*$/, '').trim() || `Candidate #${cleanCode}`;

    const candidateChest = matchedStudent
      ? matchedStudent.chestNo
      : (matchingRecordsByChest[0].chestNo || cleanCode.toUpperCase());

    const candidateCategory = matchedStudent
      ? matchedStudent.category
      : (matchingRecordsByChest[0].category || 'General');

    // Collect all programs assigned to this candidate
    const lowerName = candidateName.toLowerCase();
    const lowerChest = String(candidateChest || '').trim().toLowerCase();
    const assignedRecords = records.filter((r) => {
      const rChest = String(r.chestNo || '').trim().toLowerCase();
      const rCand = String(r.candidate || '').trim().toLowerCase();
      if (rChest && (rChest === lowerCode || (lowerChest && rChest === lowerChest))) return true;
      if (rCand.includes(`(#${lowerCode})`) || (lowerChest && rCand.includes(`(#${lowerChest})`))) return true;
      if (lowerName && rCand === lowerName) return true;
      if (lowerName && rCand.startsWith(`${lowerName} (#`)) return true;
      return false;
    });

    // Deduplicate programs for this candidate
    const uniqueEventsMap = new Map();
    assignedRecords.forEach((r) => {
      if (!r.programName) return;
      const key = makeProgramExamKey(r.programName, r.category || candidateCategory);
      const localExam = savedExams[key] || {};
      if (!uniqueEventsMap.has(key)) {
        uniqueEventsMap.set(key, {
          recordId: r.id,
          name: r.programName,
          slug: r.slug || '',
          themeColors: Array.isArray(r.themeColors) ? r.themeColors : [],
          titlePngUrl: r.titlePngUrl || '',
          resultPublishTime: r.resultPublishTime || '',
          category: r.category || candidateCategory,
          examQuestion: r.examQuestion || localExam.examQuestion || '',
          examDuration: r.examDuration || localExam.examDuration || '',
          examDescription: r.examDescription || localExam.examDescription || '',
          examQuestions: Array.isArray(r.examQuestions) && r.examQuestions.length > 0
            ? r.examQuestions
            : (Array.isArray(localExam.examQuestions) ? localExam.examQuestions : []),
          examLocked: Boolean(r.examLocked),
          examStatus: r.examStatus || '',
          lockReason: r.lockReason || '',
          reopenCount: Number(r.reopenCount || 0),
          savedAnswers: r.savedAnswers || {},
          status: r.examLocked ? 'completed' : 'ready'
        });
      }
    });

    return {
      chestNo: candidateChest,
      name: candidateName,
      regId: `CAND-${candidateChest}`,
      category: candidateCategory,
      institution: 'Candidate Portal',
      events: Array.from(uniqueEventsMap.values())
    };
  }

  if (chestForm) {
    chestForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      clearErrors();

      const rawVal = chestInput ? chestInput.value.trim() : '';
      const cleanVal = rawVal.replace(/^#/, '').trim();
      const mobileVal = mobilePasswordInput ? mobilePasswordInput.value.trim() : '';

      let hasErr = false;
      if (!cleanVal) {
        chestError.textContent = 'Please enter your Chest Number (e.g. aql01).';
        chestError.classList.add('active');
        chestInput.closest('.input-wrapper').classList.add('error');
        hasErr = true;
      }
      if (mobilePasswordInput && !mobileVal) {
        if (mobilePasswordError) {
          mobilePasswordError.textContent = 'Please enter your registered mobile number.';
          mobilePasswordError.classList.add('active');
        }
        mobilePasswordInput.closest('.input-wrapper')?.classList.add('error');
        hasErr = true;
      }
      if (hasErr) return;

      submitBtn.classList.add('loading');
      submitBtn.disabled = true;

      try {
        const participant = await verifyAdminCandidate(cleanVal, mobileVal);

        submitBtn.classList.remove('loading');
        submitBtn.disabled = false;

        if (!participant) {
          chestError.textContent = `Chest Number "${cleanVal.toUpperCase()}" is not registered.`;
          chestError.classList.add('active');
          chestInput.closest('.input-wrapper').classList.add('error');
          showAlert('Access Denied: Chest Number not found.', 'error');
          return;
        }

        if (participant.error === 'wrong_password') {
          if (mobilePasswordError) {
            mobilePasswordError.textContent = 'Mobile number does not match this Chest Number.';
            mobilePasswordError.classList.add('active');
          }
          mobilePasswordInput?.closest('.input-wrapper')?.classList.add('error');
          showAlert('Invalid Chest Number or Mobile Number.', 'error');
          return;
        }

        // Store verified participant session
        sessionStorage.setItem('sibaq_participant', JSON.stringify(participant));
        showAlert(`Verified Chest #${participant.chestNo} (${participant.name})! Redirecting...`, 'success');

        setTimeout(() => {
          window.location.href = 'dashboard.html';
        }, 450);
      } catch (err) {
        console.error('Error verifying chest number:', err);
        submitBtn.classList.remove('loading');
        submitBtn.disabled = false;
        showAlert('Could not verify chest number. Please try again.', 'error');
      }
    });
  }
});
