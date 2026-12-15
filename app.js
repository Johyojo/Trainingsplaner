(function gymFlow(global) {
  'use strict';

  const STORAGE_KEY = 'gymflow-state-v1';
  const SCHEMA_VERSION = 1;
  const MAX_IMPORT_SIZE = 5 * 1024 * 1024;

  function makeId(prefix = 'id') {
    const uuid = global.crypto && typeof global.crypto.randomUUID === 'function'
      ? global.crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    return `${prefix}-${uuid}`;
  }

  function cleanString(value, maxLength) {
    return typeof value === 'string' ? value.trim().slice(0, maxLength) : '';
  }

  function toNumber(value) {
    if (value === null || value === undefined || value === '') return null;
    const normalized = String(value).trim().replace(/\s*kg\s*$/i, '').replace(',', '.');
    if (!/^-?\d+(?:\.\d+)?$/.test(normalized)) return null;
    const number = Number(normalized);
    return Number.isFinite(number) ? number : null;
  }

  function validMediaUrl(value) {
    const text = cleanString(value, 2000);
    if (!text) return '';
    try {
      const url = new URL(text);
      return ['http:', 'https:'].includes(url.protocol) ? url.href : '';
    } catch (_error) {
      return '';
    }
  }

  function validReps(value) {
    const reps = cleanString(value, 20).replace(/–/g, '-');
    const match = reps.match(/^(\d{1,4})(?:\s*-\s*(\d{1,4}))?$/);
    if (!match) return false;
    const low = Number(match[1]);
    const high = match[2] === undefined ? low : Number(match[2]);
    return low >= 1 && high >= low && high <= 9999;
  }

  function defaultReps(target) {
    const match = String(target).match(/^\d+/);
    return match ? Number(match[0]) : 1;
  }

  function normalizeExercise(raw, options = {}) {
    const source = raw && typeof raw === 'object' ? raw : {};
    const errors = [];
    const name = cleanString(source.name, 100);
    const sets = toNumber(source.sets);
    const reps = cleanString(source.reps ?? source.targetReps, 20).replace(/–/g, '-');
    const weight = toNumber(source.weight ?? source.startWeight);
    const mediaUrl = validMediaUrl(source.mediaUrl ?? source.image ?? source.url);
    if (!name) errors.push('Übungsname fehlt.');
    if (!Number.isInteger(sets) || sets < 1 || sets > 20) errors.push('Sätze müssen eine ganze Zahl von 1 bis 20 sein.');
    if (!validReps(reps)) errors.push('Ziel-Reps müssen z. B. „10“ oder „8-12“ sein.');
    if ((source.weight !== '' && source.startWeight !== '' && (source.weight != null || source.startWeight != null)) && (weight === null || weight < 0 || weight > 2000)) errors.push('Gewicht muss leer oder zwischen 0 und 2000 kg liegen.');
    if (cleanString(source.mediaUrl ?? source.image ?? source.url, 2000) && !mediaUrl) errors.push('Bild-Link muss eine gültige HTTP(S)-URL sein.');
    if (errors.length && options.strict !== false) throw new Error(errors.join(' '));
    return {
      id: cleanString(source.id, 120) || makeId('exercise'),
      name: name || 'Unbenannte Übung',
      sets: Number.isInteger(sets) && sets >= 1 && sets <= 20 ? sets : 3,
      reps: validReps(reps) ? reps.replace(/\s+/g, '') : '10',
      weight: weight !== null && weight >= 0 && weight <= 2000 ? weight : null,
      note: cleanString(source.note, 500),
      mediaUrl
    };
  }

  function normalizePlan(raw, options = {}) {
    const source = raw && typeof raw === 'object' ? raw : {};
    const errors = [];
    const name = cleanString(source.name, 80);
    if (!name) errors.push('Planname fehlt.');
    if (!Array.isArray(source.exercises)) errors.push('Übungen müssen eine Liste sein.');
    const exercises = [];
    (Array.isArray(source.exercises) ? source.exercises : []).forEach((exercise, index) => {
      try {
        exercises.push(normalizeExercise(exercise, options));
      } catch (error) {
        errors.push(`Übung ${index + 1}${exercise && exercise._line ? ` (Zeile ${exercise._line})` : ''}: ${error.message}`);
      }
    });
    if (errors.length && options.strict !== false) throw new Error(errors.join('\n'));
    return {
      id: cleanString(source.id, 120) || makeId('plan'),
      name: name || 'Importierter Plan',
      exercises,
      createdAt: cleanString(source.createdAt, 40) || new Date().toISOString(),
      updatedAt: cleanString(source.updatedAt, 40) || new Date().toISOString()
    };
  }

  function sampleState() {
    const now = new Date().toISOString();
    return {
      version: SCHEMA_VERSION,
      plans: [{
        id: 'plan-push-beispiel', name: 'Push – Beispiel', createdAt: now, updatedAt: now,
        exercises: [
          { id: 'exercise-bankdruecken', name: 'Bankdrücken', sets: 3, reps: '8-12', weight: 60, note: 'Schulterblätter zusammenziehen, langsam ablassen.', mediaUrl: '' },
          { id: 'exercise-schulterdruecken', name: 'Schulterdrücken', sets: 3, reps: '8-10', weight: 40, note: 'Core anspannen.', mediaUrl: '' },
          { id: 'exercise-seitheben', name: 'Seitheben', sets: 3, reps: '12-15', weight: 8, note: 'Kontrolliert, ohne Schwung.', mediaUrl: '' },
          { id: 'exercise-trizeps', name: 'Trizepsdrücken am Kabel', sets: 3, reps: '10-12', weight: null, note: 'Ellbogen nah am Körper.', mediaUrl: '' }
        ]
      }],
      history: [], activeWorkout: null, settings: { carryForward: true }
    };
  }

  function createWorkout(plan) {
    const normalized = normalizePlan(plan);
    if (!normalized.exercises.length) throw new Error('Dieser Plan enthält noch keine Übungen.');
    return {
      id: makeId('workout'), planId: normalized.id, planName: normalized.name,
      startedAt: new Date().toISOString(), completedAt: null,
      exercises: normalized.exercises.map((exercise) => ({
        id: makeId('workout-exercise'), exerciseId: exercise.id, name: exercise.name,
        targetReps: exercise.reps, targetWeight: exercise.weight,
        note: exercise.note, mediaUrl: exercise.mediaUrl,
        sets: Array.from({ length: exercise.sets }, () => ({
          id: makeId('set'), reps: defaultReps(exercise.reps), weight: exercise.weight,
          targetReps: exercise.reps, targetWeight: exercise.weight, done: false
        }))
      })),
      rest: null
    };
  }

  function normalizeWorkout(raw, regenerateIds = false) {
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.exercises)) throw new Error('Ungültige Workout-Daten.');
    const workout = {
      id: !regenerateIds && cleanString(raw.id, 120) ? cleanString(raw.id, 120) : makeId('workout'),
      planId: cleanString(raw.planId, 120), planName: cleanString(raw.planName, 80) || 'Workout',
      startedAt: cleanString(raw.startedAt, 40) || new Date().toISOString(),
      completedAt: cleanString(raw.completedAt, 40) || null,
      exercises: [], rest: null
    };
    raw.exercises.forEach((exercise) => {
      if (!exercise || !Array.isArray(exercise.sets)) return;
      const targetReps = validReps(exercise.targetReps) ? exercise.targetReps : '10';
      const targetWeight = toNumber(exercise.targetWeight);
      workout.exercises.push({
        id: !regenerateIds && cleanString(exercise.id, 120) ? cleanString(exercise.id, 120) : makeId('workout-exercise'),
        exerciseId: cleanString(exercise.exerciseId, 120),
        name: cleanString(exercise.name, 100) || 'Übung', targetReps,
        targetWeight: targetWeight !== null && targetWeight >= 0 ? targetWeight : null,
        note: cleanString(exercise.note, 500), mediaUrl: validMediaUrl(exercise.mediaUrl),
        sets: exercise.sets.slice(0, 20).map((set) => {
          const reps = toNumber(set && set.reps);
          const weight = toNumber(set && set.weight);
          const setTargetWeight = toNumber(set && set.targetWeight);
          return {
            id: !regenerateIds && cleanString(set && set.id, 120) ? cleanString(set.id, 120) : makeId('set'),
            reps: Number.isInteger(reps) && reps >= 0 && reps <= 9999 ? reps : defaultReps(targetReps),
            weight: weight !== null && weight >= 0 && weight <= 2000 ? weight : null,
            targetReps: validReps(set && set.targetReps) ? set.targetReps : targetReps,
            targetWeight: setTargetWeight !== null && setTargetWeight >= 0 && setTargetWeight <= 2000 ? setTargetWeight : (targetWeight !== null && targetWeight >= 0 && targetWeight <= 2000 ? targetWeight : null),
            done: Boolean(set && set.done)
          };
        })
      });
    });
    if (!workout.exercises.length) throw new Error('Workout enthält keine gültigen Übungen.');
    if (raw.rest && toNumber(raw.rest.endAt) !== null && toNumber(raw.rest.duration) > 0) {
      workout.rest = { endAt: Number(raw.rest.endAt), duration: Math.min(3600, Number(raw.rest.duration)) };
    }
    return workout;
  }

  function workoutStats(workout) {
    let doneSets = 0; let totalSets = 0; let volume = 0;
    (workout.exercises || []).forEach((exercise) => exercise.sets.forEach((set) => {
      totalSets += 1;
      if (set.done) {
        doneSets += 1;
        volume += (set.reps || 0) * (set.weight || 0);
      }
    }));
    return { doneSets, totalSets, volume: Math.round(volume * 100) / 100 };
  }

  function applyCarryForward(plans, workout) {
    const now = new Date().toISOString();
    return plans.map((plan) => {
      if (plan.id !== workout.planId) return plan;
      const exercises = plan.exercises.map((exercise) => {
        const completed = workout.exercises.find((item) => item.exerciseId === exercise.id);
        if (!completed) return exercise;
        const lastDone = [...completed.sets].reverse().find((set) => set.done);
        if (!lastDone) return exercise;
        return {
          ...exercise,
          reps: lastDone.reps >= 1 ? String(lastDone.reps) : exercise.reps,
          weight: lastDone.weight !== null ? lastDone.weight : exercise.weight
        };
      });
      return { ...plan, exercises, updatedAt: now };
    });
  }

  function parseTxt(text) {
    const lines = String(text).replace(/^\uFEFF/, '').split(/\r?\n/);
    const plans = [];
    let plan = null;
    let exercise = null;
    const aliases = {
      plan: 'plan', trainingsplan: 'plan',
      ubung: 'exercise', exercise: 'exercise',
      satze: 'sets', sets: 'sets',
      reps: 'reps', wiederholungen: 'reps', wh: 'reps',
      gewicht: 'weight', weight: 'weight', kg: 'weight',
      notiz: 'note', note: 'note', notes: 'note',
      bild: 'mediaUrl', bildurl: 'mediaUrl', gif: 'mediaUrl', image: 'mediaUrl', media: 'mediaUrl', url: 'mediaUrl'
    };
    const normalizeKey = (key) => key.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\s_-]/g, '');

    lines.forEach((rawLine, index) => {
      const line = rawLine.trim();
      if (!line || line.startsWith('#') || line.startsWith(';') || /^-{3,}$/.test(line)) return;
      const match = line.match(/^([^:=]+)\s*[:=]\s*(.*)$/);
      if (!match) throw new Error(`Zeile ${index + 1}: Erwartet wird „Schlüssel: Wert“.`);
      const key = aliases[normalizeKey(match[1])];
      const value = match[2].trim();
      if (!key) throw new Error(`Zeile ${index + 1}: Unbekanntes Feld „${match[1].trim()}“.`);
      if (key === 'plan') {
        if (!value) throw new Error(`Zeile ${index + 1}: Planname fehlt.`);
        plan = { name: value, exercises: [], _line: index + 1 };
        plans.push(plan); exercise = null; return;
      }
      if (key === 'exercise') {
        if (!plan) { plan = { name: 'Importierter Plan', exercises: [] }; plans.push(plan); }
        if (!value) throw new Error(`Zeile ${index + 1}: Übungsname fehlt.`);
        exercise = { name: value, sets: 3, reps: '10', weight: null, note: '', mediaUrl: '', _line: index + 1 };
        plan.exercises.push(exercise); return;
      }
      if (!exercise) throw new Error(`Zeile ${index + 1}: Erst „Übung: …“ angeben, dann „${match[1].trim()}“.`);
      exercise[key] = value;
    });
    if (!plans.length) throw new Error('Kein Plan gefunden. Beginne mit „Plan: Name“.');
    return plans.map((item) => {
      try {
        return normalizePlan(item);
      } catch (error) {
        throw new Error(`Plan „${item.name}“${item._line ? ` (Zeile ${item._line})` : ''}:\n${error.message}`);
      }
    });
  }

  function planToTxt(rawPlan) {
    const plan = normalizePlan(rawPlan);
    const oneLine = (value) => String(value ?? '').replace(/[\r\n]+/g, ' ');
    const lines = [`Plan: ${oneLine(plan.name)}`];
    plan.exercises.forEach((exercise) => {
      lines.push('', `Übung: ${oneLine(exercise.name)}`, `Sätze: ${exercise.sets}`, `Reps: ${exercise.reps}`);
      if (exercise.weight !== null) lines.push(`Gewicht: ${String(exercise.weight).replace('.', ',')} kg`);
      if (exercise.note) lines.push(`Notiz: ${oneLine(exercise.note)}`);
      if (exercise.mediaUrl) lines.push(`Bild: ${exercise.mediaUrl}`);
    });
    return lines.join('\n');
  }

  function plansToTxt(plans) {
    return ['# GymFlow Trainingspläne – TXT v1', ...plans.map((plan) => planToTxt(plan))].join('\n\n') + '\n';
  }

  function clonePlanForImport(rawPlan) {
    const plan = normalizePlan(rawPlan);
    return { ...plan, id: makeId('plan'), createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), exercises: plan.exercises.map((exercise) => ({ ...exercise, id: makeId('exercise') })) };
  }

  function parseJsonImport(data) {
    const isList = Array.isArray(data);
    const isBackup = !isList && data && Array.isArray(data.plans);
    const isSinglePlan = !isList && !isBackup && data && typeof data.name === 'string' && Array.isArray(data.exercises);
    if (!isList && !isBackup && !isSinglePlan) throw new Error('JSON muss ein Backup, einen Plan oder eine Liste von Plänen enthalten.');
    const rawPlans = isList ? data : isBackup ? data.plans : [data];
    if (!rawPlans.length && !isBackup) throw new Error('Die JSON-Datei enthält keine Pläne.');
    const result = {
      plans: rawPlans.map(clonePlanForImport), history: [], settings: null,
      activeWorkout: null, isBackup, warnings: [], planIdMap: new Map(), exerciseIdMap: new Map()
    };
    rawPlans.forEach((rawPlan, planIndex) => {
      if (rawPlan && rawPlan.id) result.planIdMap.set(rawPlan.id, result.plans[planIndex].id);
      (rawPlan && Array.isArray(rawPlan.exercises) ? rawPlan.exercises : []).forEach((exercise, exerciseIndex) => {
        if (exercise && exercise.id && result.plans[planIndex].exercises[exerciseIndex]) result.exerciseIdMap.set(exercise.id, result.plans[planIndex].exercises[exerciseIndex].id);
      });
    });
    const remapWorkout = (workout) => {
      workout.planId = result.planIdMap.get(workout.planId) || workout.planId;
      workout.exercises.forEach((exercise) => { exercise.exerciseId = result.exerciseIdMap.get(exercise.exerciseId) || exercise.exerciseId; });
      return workout;
    };
    if (!isBackup) return result;
    (Array.isArray(data.history) ? data.history : []).forEach((entry, index) => {
      try {
        const workout = remapWorkout(normalizeWorkout(entry, true));
        workout.completedAt = cleanString(entry.completedAt, 40) || new Date().toISOString();
        result.history.push(workout);
      } catch (_error) { result.warnings.push(`Verlaufseintrag ${index + 1} wurde übersprungen.`); }
    });
    if (data.settings && typeof data.settings === 'object') result.settings = { carryForward: data.settings.carryForward !== false };
    if (data.activeWorkout) {
      try { result.activeWorkout = remapWorkout(normalizeWorkout(data.activeWorkout, true)); }
      catch (_error) { result.warnings.push('Das gespeicherte aktive Workout wurde übersprungen.'); }
    }
    return result;
  }

  function parseImport(text) {
    if (String(text).length > MAX_IMPORT_SIZE) throw new Error('Die Importdatei ist größer als 5 MB.');
    const source = String(text).trim();
    if (!source) throw new Error('Bitte eine Datei auswählen oder Text einfügen.');
    if (source.startsWith('{') || source.startsWith('[')) {
      let data;
      try { data = JSON.parse(source); }
      catch (error) { throw new Error(`Ungültiges JSON: ${error.message}`); }
      return parseJsonImport(data);
    }
    return { plans: parseTxt(source).map(clonePlanForImport), history: [], settings: null, activeWorkout: null, isBackup: false, warnings: [] };
  }

  function createBackup(state) {
    return { version: SCHEMA_VERSION, exportedAt: new Date().toISOString(), plans: state.plans, history: state.history, activeWorkout: state.activeWorkout, settings: state.settings };
  }

  function normalizeState(raw) {
    if (!raw || typeof raw !== 'object') return sampleState();
    const plans = [];
    (Array.isArray(raw.plans) ? raw.plans : []).forEach((plan) => {
      try { plans.push(normalizePlan(plan)); } catch (_error) { /* Ignore one damaged plan, keep the rest. */ }
    });
    const history = [];
    (Array.isArray(raw.history) ? raw.history : []).forEach((entry) => {
      try { history.push(normalizeWorkout(entry)); } catch (_error) { /* Ignore damaged history entries. */ }
    });
    let activeWorkout = null;
    if (raw.activeWorkout) {
      try { activeWorkout = normalizeWorkout(raw.activeWorkout); } catch (_error) { activeWorkout = null; }
    }
    return {
      version: SCHEMA_VERSION, plans, history, activeWorkout,
      settings: { carryForward: !raw.settings || raw.settings.carryForward !== false }
    };
  }

  function detectInstallContext({ userAgent = '', maxTouchPoints = 0, isSecureContext = true, isStandalone = false, protocol = 'https:' } = {}) {
    if (isStandalone) return { mode: 'installed', isIos: false, isInAppBrowser: false };
    const ua = String(userAgent);
    const isIos = /iPad|iPhone|iPod/i.test(ua) || (/Macintosh/i.test(ua) && Number(maxTouchPoints) > 1);
    const isInAppBrowser = /\b(FBAN|FBAV|Instagram|WhatsApp|Line|MicroMessenger|Telegram|Snapchat|LinkedInApp)\b/i.test(ua)
      || (/; wv\)/i.test(ua) && /Android/i.test(ua));
    if (isInAppBrowser) return { mode: 'in-app', isIos, isInAppBrowser: true };
    if (!isSecureContext || protocol === 'file:') return { mode: 'insecure', isIos, isInAppBrowser: false };
    if (isIos) return { mode: 'ios', isIos: true, isInAppBrowser: false };
    return { mode: 'browser', isIos: false, isInAppBrowser: false };
  }

  function initApp(Core) {
    const { makeId, toNumber, normalizeExercise, normalizePlan, createWorkout, workoutStats, applyCarryForward, parseImport, planToTxt, plansToTxt, createBackup, detectInstallContext: resolveInstallContext } = Core;
    const $ = (selector) => document.querySelector(selector);
    const $$ = (selector) => [...document.querySelectorAll(selector)];
    const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
    const numberText = (value) => value === null ? '—' : String(value).replace('.', ',');
    let toastTimeout;
    let importCandidate = null;
    let confirmAction = null;
    let previewSequence = 0;
    let selectedPlanId = null;
    const openExercises = new Set();

    function loadState() {
      try {
        const saved = localStorage.getItem(Core.STORAGE_KEY);
        return saved ? Core.normalizeState(JSON.parse(saved)) : Core.sampleState();
      } catch (_error) { return Core.sampleState(); }
    }
    let state = loadState();
    selectedPlanId = state.plans[0] ? state.plans[0].id : null;
    if (state.activeWorkout && state.activeWorkout.exercises[0]) openExercises.add(state.activeWorkout.exercises[0].id);

    function toast(message, isError = false) {
      const element = $('#toast');
      clearTimeout(toastTimeout);
      element.textContent = message;
      element.classList.toggle('is-error', isError);
      element.classList.add('is-visible');
      toastTimeout = setTimeout(() => element.classList.remove('is-visible'), 3500);
    }
    function saveState() {
      try { localStorage.setItem(Core.STORAGE_KEY, JSON.stringify(state)); }
      catch (_error) { toast('Speichern nicht möglich. Prüfe den verfügbaren Browserspeicher.', true); }
    }
    function findPlan(id) { return state.plans.find((plan) => plan.id === id); }
    function findActiveSet(exerciseId, setId) {
      const exercise = state.activeWorkout && state.activeWorkout.exercises.find((item) => item.id === exerciseId);
      return exercise ? { exercise, set: exercise.sets.find((item) => item.id === setId) } : {};
    }
    function formatDate(value, includeTime = true) {
      const date = new Date(value);
      if (Number.isNaN(date.getTime())) return 'Unbekanntes Datum';
      return new Intl.DateTimeFormat('de-DE', includeTime ? { dateStyle: 'medium', timeStyle: 'short' } : { dateStyle: 'medium' }).format(date);
    }
    function download(filename, content, type) {
      const blob = new Blob([content], { type });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url; link.download = filename; document.body.appendChild(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast('Export wurde erstellt.');
    }
    function safeFilename(name) { return name.toLowerCase().replace(/[^a-z0-9äöü]+/gi, '-').replace(/^-|-$/g, '') || 'trainingsplan'; }
    function switchView(view) {
      $$('.app-view').forEach((section) => { section.hidden = section.id !== `view-${view}`; });
      $$('.nav-item').forEach((button) => {
        const active = button.dataset.view === view;
        button.classList.toggle('is-active', active);
        if (active) button.setAttribute('aria-current', 'page'); else button.removeAttribute('aria-current');
      });
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
    function render() { renderWorkout(); renderPlans(); renderHistory(); }
    function captureOpenExercises() {
      $$('.workout-exercise[open]').forEach((details) => openExercises.add(details.dataset.exerciseCard));
      $$('.workout-exercise:not([open])').forEach((details) => openExercises.delete(details.dataset.exerciseCard));
    }

    function renderSet(exercise, set, index) {
      const targetWeight = set.targetWeight === null ? '—' : `${numberText(set.targetWeight)} kg`;
      return `<div class="set-row${set.done ? ' is-done' : ''}" data-set-row="${escapeHtml(set.id)}">
        <div class="set-top"><span class="set-number">Satz ${index + 1}</span><span class="set-target">Ziel: ${escapeHtml(set.targetReps)} Wdh. · ${targetWeight}</span></div>
        <div class="set-controls">
          <div class="value-control"><span>Wiederholungen</span><div class="stepper">
            <button class="stepper-button" type="button" data-action="step-set" data-field="reps" data-delta="-1" data-exercise="${exercise.id}" data-set="${set.id}" aria-label="Eine Wiederholung weniger">−</button>
            <input class="value-input" type="number" min="0" max="9999" step="1" value="${set.reps}" inputmode="numeric" data-field="reps" data-exercise="${exercise.id}" data-set="${set.id}" aria-label="Geschaffte Wiederholungen in Satz ${index + 1}">
            <button class="stepper-button" type="button" data-action="step-set" data-field="reps" data-delta="1" data-exercise="${exercise.id}" data-set="${set.id}" aria-label="Eine Wiederholung mehr">+</button>
          </div></div>
          <div class="value-control"><span>Gewicht (kg)</span><div class="stepper">
            <button class="stepper-button" type="button" data-action="step-set" data-field="weight" data-delta="-2.5" data-exercise="${exercise.id}" data-set="${set.id}" aria-label="Gewicht um 2,5 Kilogramm verringern">−</button>
            <input class="value-input" type="number" min="0" max="2000" step="0.25" value="${set.weight === null ? '' : set.weight}" inputmode="decimal" data-field="weight" data-exercise="${exercise.id}" data-set="${set.id}" aria-label="Gewicht in Satz ${index + 1}" placeholder="—">
            <button class="stepper-button" type="button" data-action="step-set" data-field="weight" data-delta="2.5" data-exercise="${exercise.id}" data-set="${set.id}" aria-label="Gewicht um 2,5 Kilogramm erhöhen">+</button>
          </div></div>
        </div>
        <button class="set-check" type="button" data-action="toggle-set" data-exercise="${exercise.id}" data-set="${set.id}" aria-pressed="${set.done}">${set.done ? '✓ Satz erledigt' : 'Satz abhaken'}</button>
        ${set.done ? `<div class="rest-quick"><span>Pause starten:</span>${[60, 90, 120].map((seconds) => `<button class="button button-secondary" type="button" data-action="start-timer" data-seconds="${seconds}">${seconds}s</button>`).join('')}</div>` : ''}
      </div>`;
    }

    function renderWorkout() {
      captureOpenExercises();
      const container = $('#workout-content');
      if (!state.activeWorkout) {
        if (!findPlan(selectedPlanId)) selectedPlanId = state.plans[0] ? state.plans[0].id : null;
        if (!state.plans.length) {
          container.innerHTML = '<div class="empty-state"><span class="empty-icon" aria-hidden="true">＋</span><h2>Noch kein Trainingsplan</h2><p>Lege zuerst einen Plan mit Übungen an oder importiere eine TXT-/JSON-Datei.</p><button class="button button-primary" type="button" data-action="go-plans">Ersten Plan erstellen</button></div>';
          return;
        }
        const options = state.plans.map((plan) => `<option value="${escapeHtml(plan.id)}"${plan.id === selectedPlanId ? ' selected' : ''}>${escapeHtml(plan.name)} (${plan.exercises.length} Übungen)</option>`).join('');
        container.innerHTML = `<div class="panel plan-start-card"><label for="workout-plan-select">Welchen Plan möchtest du trainieren?</label><select id="workout-plan-select">${options}</select><button id="start-workout" class="button button-primary button-wide" type="button">Workout starten →</button></div>
          <div class="empty-state" style="margin-top:14px"><span class="empty-icon" aria-hidden="true">◎</span><h2>Bereit für deine Einheit?</h2><p>Deine Eingaben und abgehakten Sätze werden automatisch gespeichert – auch offline und nach einem Neuladen.</p></div>`;
        return;
      }
      const workout = state.activeWorkout;
      const stats = workoutStats(workout);
      const percent = stats.totalSets ? Math.round(stats.doneSets / stats.totalSets * 100) : 0;
      const cards = workout.exercises.map((exercise, exerciseIndex) => {
        const done = exercise.sets.filter((set) => set.done).length;
        const isOpen = openExercises.has(exercise.id) || (!openExercises.size && exerciseIndex === 0);
        return `<details class="workout-exercise" data-exercise-card="${exercise.id}"${isOpen ? ' open' : ''}>
          <summary><span class="exercise-summary-text"><strong>${exerciseIndex + 1}. ${escapeHtml(exercise.name)}</strong><span>Ziel: ${escapeHtml(exercise.targetReps)} Wdh.${exercise.targetWeight !== null ? ` · ${numberText(exercise.targetWeight)} kg` : ''}</span></span><span class="set-count-badge${done === exercise.sets.length ? ' is-complete' : ''}">${done}/${exercise.sets.length}</span></summary>
          <div class="exercise-body">
            ${exercise.note ? `<p class="exercise-note">Hinweis: ${escapeHtml(exercise.note)}</p>` : ''}
            ${exercise.mediaUrl ? `<button class="button button-ghost button-small" type="button" data-action="toggle-media" aria-expanded="false">Ausführung ansehen</button><div class="exercise-media" hidden><img src="${escapeHtml(exercise.mediaUrl)}" alt="Ausführung: ${escapeHtml(exercise.name)}" loading="lazy" data-media-image><div class="media-fallback" data-media-error hidden>Das Medium konnte nicht geladen werden. Prüfe Link und Internetverbindung.</div></div>` : ''}
            <div class="set-list">${exercise.sets.map((set, index) => renderSet(exercise, set, index)).join('')}</div>
          </div>
        </details>`;
      }).join('');
      container.innerHTML = `<section class="panel active-summary"><div class="active-summary-top"><div><h2>${escapeHtml(workout.planName)}</h2><p>Gestartet: ${formatDate(workout.startedAt)}</p></div><button class="button button-ghost button-small" type="button" data-action="discard-workout">Verwerfen</button></div><div class="progress-track" role="progressbar" aria-label="Workout-Fortschritt" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${percent}"><div class="progress-value" style="width:${percent}%"></div></div><p>${stats.doneSets} von ${stats.totalSets} Sätzen erledigt · ${percent}%</p><div class="rest-quick"><span>Satzpause:</span>${[60, 90, 120].map((seconds) => `<button class="button button-secondary" type="button" data-action="start-timer" data-seconds="${seconds}">${seconds}s</button>`).join('')}</div></section>
        <div class="workout-list">${cards}</div><button class="button button-primary button-wide workout-finish" type="button" data-action="finish-workout">Workout abschließen ✓</button>`;
    }

    let timerInterval = null;
    function updateTimer() {
      const rest = state.activeWorkout && state.activeWorkout.rest;
      const panel = $('#rest-timer');
      if (!rest) { panel.hidden = true; clearInterval(timerInterval); timerInterval = null; return; }
      const remaining = Math.max(0, Math.ceil((rest.endAt - Date.now()) / 1000));
      const minutes = Math.floor(remaining / 60);
      const seconds = remaining % 60;
      $('#timer-display').textContent = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
      $('#timer-progress').style.transform = `scaleX(${Math.max(0, Math.min(1, remaining / rest.duration))})`;
      panel.hidden = false;
      if (remaining <= 0) {
        state.activeWorkout.rest = null; saveState(); updateTimer();
        toast('Satzpause vorbei – weiter geht’s!');
        if (navigator.vibrate) navigator.vibrate([180, 80, 180]);
      }
    }
    function startTimer(seconds) {
      if (!state.activeWorkout) return;
      const duration = Math.max(1, Math.min(3600, Number(seconds) || 90));
      state.activeWorkout.rest = { endAt: Date.now() + duration * 1000, duration };
      saveState();
      clearInterval(timerInterval); timerInterval = setInterval(updateTimer, 250); updateTimer();
    }
    function stopTimer() {
      if (state.activeWorkout) { state.activeWorkout.rest = null; saveState(); }
      clearInterval(timerInterval); timerInterval = null; updateTimer();
    }

    function renderPlans() {
      const container = $('#plans-content');
      if (!state.plans.length) {
        container.innerHTML = '<div class="empty-state"><span class="empty-icon" aria-hidden="true">▤</span><h2>Deine Pläne. Dein System.</h2><p>Erstelle einen eigenen Plan oder importiere ihn unter „Verlauf / Export“.</p><button class="button button-primary" type="button" data-action="new-plan">Plan anlegen</button></div>';
        return;
      }
      container.innerHTML = `<div class="plans-grid">${state.plans.map((plan) => {
        const exercises = plan.exercises.map((exercise, index) => `<li class="exercise-edit-item">
          <div class="exercise-edit-top"><strong>${index + 1}. ${escapeHtml(exercise.name)}</strong><span>${exercise.sets} × ${escapeHtml(exercise.reps)}</span></div>
          <p>${exercise.weight !== null ? `${numberText(exercise.weight)} kg` : 'Ohne Startgewicht'}${exercise.note ? ` · ${escapeHtml(exercise.note)}` : ''}</p>
          <div class="exercise-edit-actions">
            <button class="icon-button" type="button" data-action="move-exercise" data-plan="${plan.id}" data-exercise="${exercise.id}" data-direction="-1" ${index === 0 ? 'disabled' : ''} aria-label="${escapeHtml(exercise.name)} nach oben">↑</button>
            <button class="icon-button" type="button" data-action="move-exercise" data-plan="${plan.id}" data-exercise="${exercise.id}" data-direction="1" ${index === plan.exercises.length - 1 ? 'disabled' : ''} aria-label="${escapeHtml(exercise.name)} nach unten">↓</button>
            <button class="icon-button" type="button" data-action="edit-exercise" data-plan="${plan.id}" data-exercise="${exercise.id}">Bearbeiten</button>
            <button class="icon-button" type="button" data-action="delete-exercise" data-plan="${plan.id}" data-exercise="${exercise.id}">Löschen</button>
          </div></li>`).join('');
        return `<article class="plan-card"><div class="plan-card-header"><div><h2>${escapeHtml(plan.name)}</h2><span class="muted">${plan.exercises.length} Übungen · ${plan.exercises.reduce((sum, exercise) => sum + exercise.sets, 0)} Sätze</span></div></div>
          <details class="exercise-manager"${plan.exercises.length ? '' : ' open'}><summary>Übungen verwalten</summary><div class="exercise-edit-list">${exercises || '<p class="muted">Noch keine Übungen. Füge die erste hinzu.</p>'}</div></details>
          <div class="plan-actions">
            <button class="button button-primary" type="button" data-action="start-plan" data-plan="${plan.id}" ${plan.exercises.length ? '' : 'disabled'}>Starten</button>
            <button class="button button-secondary" type="button" data-action="add-exercise" data-plan="${plan.id}">+ Übung</button>
            <button class="button button-secondary" type="button" data-action="rename-plan" data-plan="${plan.id}">Umbenennen</button>
            <button class="button button-secondary" type="button" data-action="duplicate-plan" data-plan="${plan.id}">Duplizieren</button>
            <button class="button button-ghost" type="button" data-action="export-plan-txt" data-plan="${plan.id}">TXT</button>
            <button class="button button-ghost" type="button" data-action="export-plan-json" data-plan="${plan.id}">JSON</button>
            <button class="button button-ghost" type="button" data-action="delete-plan" data-plan="${plan.id}">Plan löschen</button>
          </div></article>`;
      }).join('')}</div>`;
    }

    function openPlanDialog(plan = null) {
      $('#plan-dialog-title').textContent = plan ? 'Plan umbenennen' : 'Neuer Plan';
      $('#plan-id').value = plan ? plan.id : '';
      $('#plan-name').value = plan ? plan.name : '';
      $('#plan-dialog').showModal();
      setTimeout(() => $('#plan-name').focus(), 0);
    }
    function openExerciseDialog(planId, exerciseId = null) {
      const plan = findPlan(planId);
      if (!plan) return;
      const exercise = plan.exercises.find((item) => item.id === exerciseId);
      $('#exercise-dialog-title').textContent = exercise ? 'Übung bearbeiten' : 'Übung hinzufügen';
      $('#exercise-id').value = exercise ? exercise.id : '';
      $('#exercise-plan-id').value = plan.id;
      $('#exercise-name').value = exercise ? exercise.name : '';
      $('#exercise-sets').value = exercise ? exercise.sets : 3;
      $('#exercise-reps').value = exercise ? exercise.reps : '8-12';
      $('#exercise-weight').value = exercise && exercise.weight !== null ? exercise.weight : '';
      $('#exercise-note').value = exercise ? exercise.note : '';
      $('#exercise-media').value = exercise ? exercise.mediaUrl : '';
      $('#exercise-form-error').textContent = '';
      updateMediaPreview();
      $('#exercise-dialog').showModal();
      setTimeout(() => $('#exercise-name').focus(), 0);
    }
    function updateMediaPreview() {
      const sequence = ++previewSequence;
      const raw = $('#exercise-media').value.trim();
      const url = Core.validMediaUrl(raw);
      const box = $('#media-preview');
      const image = $('#media-preview-image');
      const message = $('#media-preview-message');
      box.hidden = !raw;
      image.hidden = true;
      image.removeAttribute('src');
      if (!raw) return;
      if (!url) { message.textContent = 'Ungültiger Link. Bitte eine vollständige HTTP(S)-Bild-URL eingeben.'; return; }
      message.textContent = 'Vorschau wird geladen …';
      image.onload = () => { if (sequence !== previewSequence) return; image.hidden = false; message.textContent = 'Vorschau geladen.'; };
      image.onerror = () => { if (sequence !== previewSequence) return; image.hidden = true; message.textContent = 'Bild/GIF konnte nicht geladen werden. Prüfe Direktlink, Hotlink-Schutz und Internetverbindung.'; };
      image.src = url;
    }
    function askConfirm(title, message, action) {
      $('#confirm-title').textContent = title;
      $('#confirm-message').textContent = message;
      confirmAction = action;
      $('#confirm-dialog').showModal();
    }

    function renderHistory() {
      const container = $('#history-content');
      const history = [...state.history].sort((a, b) => new Date(b.completedAt) - new Date(a.completedAt));
      $('#history-count').textContent = `${history.length} ${history.length === 1 ? 'Einheit' : 'Einheiten'}`;
      $('#export-all-txt').disabled = !state.plans.length;
      if (!history.length) {
        container.innerHTML = '<div class="empty-state"><span class="empty-icon" aria-hidden="true">↗</span><h3>Noch keine abgeschlossenen Workouts</h3><p>Nach deiner ersten Einheit siehst du hier Sätze, Wiederholungen, Gewichte und Trainingsvolumen.</p></div>';
        return;
      }
      container.innerHTML = `<div class="history-list">${history.map((workout) => {
        const stats = workoutStats(workout);
        const details = workout.exercises.map((exercise) => `<div class="history-exercise"><strong>${escapeHtml(exercise.name)}</strong><p>${exercise.sets.map((set, index) => `Satz ${index + 1}: ${set.reps} Wdh.${set.weight !== null ? ` × ${numberText(set.weight)} kg` : ''}${set.done ? ' ✓' : ' (offen)'}`).join('<br>')}</p></div>`).join('');
        return `<article class="history-card"><div class="history-card-header"><div><h3>${escapeHtml(workout.planName)}</h3><p>${formatDate(workout.completedAt)}</p></div><button class="icon-button" type="button" data-action="delete-history" data-workout="${workout.id}" aria-label="Workout vom ${formatDate(workout.completedAt)} löschen">✕</button></div><div class="history-stats"><span>${stats.doneSets}/${stats.totalSets} Sätze</span><span>${new Intl.NumberFormat('de-DE').format(stats.volume)} kg Volumen</span></div><details><summary>Satzdetails anzeigen</summary>${details}</details></article>`;
      }).join('')}</div>`;
    }

    function resetImportPreview() {
      importCandidate = null;
      $('#import-preview').textContent = '';
      $('#import-error').textContent = '';
      $('#import-submit').textContent = 'Import prüfen';
    }
    function previewImport() {
      resetImportPreview();
      try {
        const candidate = parseImport($('#import-text').value);
        const exerciseCount = candidate.plans.reduce((sum, plan) => sum + plan.exercises.length, 0);
        const lines = [`Geprüft: ${candidate.plans.length} Pläne mit ${exerciseCount} Übungen.`];
        if (candidate.isBackup) lines.push(`${candidate.history.length} Verlaufseinträge${candidate.activeWorkout ? ' und ein aktives Workout' : ''} gefunden.`);
        candidate.warnings.forEach((warning) => lines.push(warning));
        importCandidate = candidate;
        $('#import-preview').textContent = lines.join('\n');
        $('#import-submit').textContent = 'Jetzt importieren';
      } catch (error) { $('#import-error').textContent = error.message; }
    }
    function commitImport() {
      if (!importCandidate) return;
      const candidate = importCandidate;
      const existingHistoryIds = new Set(state.history.map((entry) => entry.id));
      candidate.history.forEach((entry) => { if (existingHistoryIds.has(entry.id)) entry.id = makeId('workout'); });
      state.plans.push(...candidate.plans);
      state.history.push(...candidate.history);
      if (candidate.settings) state.settings = candidate.settings;
      if (candidate.activeWorkout && !state.activeWorkout) state.activeWorkout = candidate.activeWorkout;
      else if (candidate.activeWorkout) candidate.warnings.push('Aktives Workout nicht importiert, da bereits eines läuft.');
      selectedPlanId = candidate.plans[0] ? candidate.plans[0].id : selectedPlanId;
      saveState();
      $('#import-dialog').close();
      $('#import-text').value = ''; $('#import-file').value = '';
      resetImportPreview(); render();
      if (state.activeWorkout && state.activeWorkout.rest) timerInterval = setInterval(updateTimer, 250);
      toast(`Import abgeschlossen: ${candidate.plans.length} Pläne${candidate.history.length ? `, ${candidate.history.length} Verlaufseinträge` : ''}.${candidate.warnings.length ? ' Einzelne Hinweise wurden übersprungen.' : ''}`);
    }

    function startPlan(planId) {
      const plan = findPlan(planId);
      if (!plan) return;
      const begin = () => {
        try {
          state.activeWorkout = createWorkout(plan);
          selectedPlanId = plan.id;
          openExercises.clear();
          openExercises.add(state.activeWorkout.exercises[0].id);
          saveState(); render(); switchView('workout');
          toast(`Workout „${plan.name}“ gestartet.`);
        } catch (error) { toast(error.message, true); }
      };
      if (state.activeWorkout) askConfirm('Laufendes Workout ersetzen?', 'Das aktuelle Workout wird ohne Historieneintrag verworfen.', begin);
      else begin();
    }
    function openFinishDialog() {
      if (!state.activeWorkout) return;
      const stats = workoutStats(state.activeWorkout);
      $('#finish-summary').textContent = `${stats.doneSets} von ${stats.totalSets} Sätzen sind abgehakt.${stats.doneSets < stats.totalSets ? ' Offene Sätze bleiben im Verlauf als offen gekennzeichnet.' : ' Starke Einheit!'}`;
      $('#carry-forward').checked = state.settings.carryForward;
      $('#finish-dialog').showModal();
    }

    document.addEventListener('click', (event) => {
      const button = event.target.closest('[data-action]');
      if (!button) return;
      const action = button.dataset.action;
      const plan = findPlan(button.dataset.plan);
      if (action === 'go-plans') { switchView('plans'); openPlanDialog(); return; }
      if (action === 'new-plan') { openPlanDialog(); return; }
      if (action === 'start-plan') { startPlan(button.dataset.plan); return; }
      if (action === 'add-exercise') { openExerciseDialog(button.dataset.plan); return; }
      if (action === 'edit-exercise') { openExerciseDialog(button.dataset.plan, button.dataset.exercise); return; }
      if (action === 'rename-plan') { openPlanDialog(plan); return; }
      if (action === 'move-exercise' && plan) {
        const index = plan.exercises.findIndex((item) => item.id === button.dataset.exercise);
        const target = index + Number(button.dataset.direction);
        if (index >= 0 && target >= 0 && target < plan.exercises.length) {
          [plan.exercises[index], plan.exercises[target]] = [plan.exercises[target], plan.exercises[index]];
          plan.updatedAt = new Date().toISOString(); saveState(); renderPlans();
        }
        return;
      }
      if (action === 'delete-exercise' && plan) {
        const exercise = plan.exercises.find((item) => item.id === button.dataset.exercise);
        askConfirm('Übung löschen?', `„${exercise.name}“ wird aus dem Plan entfernt. Der bestehende Verlauf bleibt erhalten.`, () => {
          plan.exercises = plan.exercises.filter((item) => item.id !== exercise.id);
          plan.updatedAt = new Date().toISOString(); saveState(); renderPlans(); toast('Übung gelöscht.');
        });
        return;
      }
      if (action === 'duplicate-plan' && plan) {
        const copy = normalizePlan({ ...plan, id: null, name: `${plan.name} – Kopie`, exercises: plan.exercises.map((exercise) => ({ ...exercise, id: null })) });
        state.plans.splice(state.plans.indexOf(plan) + 1, 0, copy); selectedPlanId = copy.id;
        saveState(); renderPlans(); toast('Plan dupliziert.'); return;
      }
      if (action === 'delete-plan' && plan) {
        askConfirm('Plan löschen?', `„${plan.name}“ und seine Übungen werden gelöscht. Verlauf und ein laufendes Workout bleiben erhalten.`, () => {
          state.plans = state.plans.filter((item) => item.id !== plan.id);
          if (selectedPlanId === plan.id) selectedPlanId = state.plans[0] ? state.plans[0].id : null;
          saveState(); render(); toast('Plan gelöscht.');
        });
        return;
      }
      if (action === 'export-plan-txt' && plan) { download(`${safeFilename(plan.name)}.txt`, planToTxt(plan), 'text/plain;charset=utf-8'); return; }
      if (action === 'export-plan-json' && plan) { download(`${safeFilename(plan.name)}.json`, JSON.stringify(plan, null, 2), 'application/json'); return; }
      if (action === 'start-timer') { startTimer(button.dataset.seconds); return; }
      if (action === 'discard-workout') {
        askConfirm('Workout verwerfen?', 'Alle aktuellen Häkchen und Satzwerte dieser laufenden Einheit gehen verloren.', () => { stopTimer(); state.activeWorkout = null; saveState(); renderWorkout(); toast('Workout verworfen.'); });
        return;
      }
      if (action === 'finish-workout') { openFinishDialog(); return; }
      if (action === 'delete-history') {
        const entry = state.history.find((item) => item.id === button.dataset.workout);
        if (entry) askConfirm('Verlaufseintrag löschen?', `Die Einheit „${entry.planName}“ vom ${formatDate(entry.completedAt)} wird endgültig entfernt.`, () => {
          state.history = state.history.filter((item) => item.id !== entry.id); saveState(); renderHistory(); toast('Verlaufseintrag gelöscht.');
        });
        return;
      }
      if (action === 'step-set') {
        const { set } = findActiveSet(button.dataset.exercise, button.dataset.set);
        if (!set) return;
        const field = button.dataset.field;
        const delta = Number(button.dataset.delta);
        const current = set[field] === null ? 0 : Number(set[field]);
        if (field === 'reps') set.reps = Math.max(0, Math.min(9999, Math.round(current + delta)));
        else set.weight = Math.max(0, Math.min(2000, Math.round((current + delta) * 4) / 4));
        saveState(); renderWorkout(); return;
      }
      if (action === 'toggle-set') {
        const { set } = findActiveSet(button.dataset.exercise, button.dataset.set);
        if (!set) return;
        set.done = !set.done; saveState(); renderWorkout(); return;
      }
      if (action === 'toggle-media') {
        const media = button.nextElementSibling;
        const willOpen = media.hidden;
        media.hidden = !willOpen;
        button.setAttribute('aria-expanded', String(willOpen));
        button.textContent = willOpen ? 'Ausführung ausblenden' : 'Ausführung ansehen';
      }
    });

    $$('.nav-item').forEach((button) => button.addEventListener('click', () => switchView(button.dataset.view)));
    $('#add-plan').addEventListener('click', () => openPlanDialog());
    $('#open-import').addEventListener('click', () => { resetImportPreview(); $('#import-dialog').showModal(); });
    $('#export-all-txt').addEventListener('click', () => {
      if (state.plans.length) download('gymflow-alle-plaene.txt', plansToTxt(state.plans), 'text/plain;charset=utf-8');
    });
    $('#export-backup').addEventListener('click', () => download(`gymflow-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(createBackup(state), null, 2), 'application/json'));
    $$('.dialog-close').forEach((button) => button.addEventListener('click', () => button.closest('dialog').close()));
    document.addEventListener('click', (event) => {
      if (event.target.closest('#start-workout')) startPlan($('#workout-plan-select').value);
    });
    document.addEventListener('change', (event) => {
      if (event.target.id === 'workout-plan-select') selectedPlanId = event.target.value;
    });
    document.addEventListener('error', (event) => {
      if (event.target.matches('[data-media-image]')) {
        event.target.hidden = true;
        const fallback = event.target.parentElement.querySelector('[data-media-error]');
        if (fallback) fallback.hidden = false;
      }
    }, true);

    function updateSetInput(input, normalize = false) {
      const { set } = findActiveSet(input.dataset.exercise, input.dataset.set);
      if (!set) return;
      const value = toNumber(input.value);
      if (input.dataset.field === 'reps') set.reps = Number.isInteger(value) && value >= 0 ? Math.min(9999, value) : 0;
      else set.weight = value !== null && value >= 0 ? Math.min(2000, value) : null;
      saveState();
      if (normalize) renderWorkout();
    }
    $('#workout-content').addEventListener('input', (event) => {
      if (event.target.matches('.value-input')) updateSetInput(event.target);
    });
    $('#workout-content').addEventListener('change', (event) => {
      if (event.target.matches('.value-input')) updateSetInput(event.target, true);
    });
    let mediaPreviewTimeout;
    $('#exercise-media').addEventListener('input', () => {
      clearTimeout(mediaPreviewTimeout);
      mediaPreviewTimeout = setTimeout(updateMediaPreview, 350);
    });

    $('#plan-form').addEventListener('submit', (event) => {
      event.preventDefault();
      try {
        const id = $('#plan-id').value;
        const existing = findPlan(id);
        if (existing) {
          const updated = normalizePlan({ ...existing, name: $('#plan-name').value });
          updated.updatedAt = new Date().toISOString();
          state.plans[state.plans.indexOf(existing)] = updated;
        } else {
          const plan = normalizePlan({ name: $('#plan-name').value, exercises: [] });
          state.plans.push(plan); selectedPlanId = plan.id;
        }
        saveState(); $('#plan-dialog').close(); render(); toast('Plan gespeichert.');
      } catch (error) { toast(error.message, true); }
    });

    $('#exercise-form').addEventListener('submit', (event) => {
      event.preventDefault();
      const plan = findPlan($('#exercise-plan-id').value);
      if (!plan) return;
      try {
        const id = $('#exercise-id').value;
        const exercise = normalizeExercise({
          id: id || null, name: $('#exercise-name').value, sets: $('#exercise-sets').value,
          reps: $('#exercise-reps').value, weight: $('#exercise-weight').value,
          note: $('#exercise-note').value, mediaUrl: $('#exercise-media').value
        });
        const index = plan.exercises.findIndex((item) => item.id === id);
        if (index >= 0) plan.exercises[index] = exercise; else plan.exercises.push(exercise);
        plan.updatedAt = new Date().toISOString();
        saveState(); $('#exercise-dialog').close(); renderPlans(); toast('Übung gespeichert.');
      } catch (error) { $('#exercise-form-error').textContent = error.message; }
    });

    $('#confirm-form').addEventListener('submit', (event) => {
      event.preventDefault();
      const confirmed = event.submitter && event.submitter.value === 'confirm';
      $('#confirm-dialog').close();
      const action = confirmAction; confirmAction = null;
      if (confirmed && action) action();
    });

    $('#finish-form').addEventListener('submit', (event) => {
      event.preventDefault();
      if (!state.activeWorkout) { $('#finish-dialog').close(); return; }
      const workout = state.activeWorkout;
      const stats = workoutStats(workout);
      stopTimer();
      workout.completedAt = new Date().toISOString(); workout.rest = null;
      state.settings.carryForward = $('#carry-forward').checked;
      if (state.settings.carryForward) state.plans = applyCarryForward(state.plans, workout);
      state.history.push(workout); state.activeWorkout = null;
      saveState(); $('#finish-dialog').close(); render(); switchView('history');
      toast(`Workout gespeichert: ${stats.doneSets}/${stats.totalSets} Sätze.`);
    });

    $('#import-form').addEventListener('submit', (event) => {
      event.preventDefault();
      if (importCandidate) commitImport(); else previewImport();
    });
    $('#import-text').addEventListener('input', resetImportPreview);
    $('#import-file').addEventListener('change', async (event) => {
      const file = event.target.files && event.target.files[0];
      if (!file) return;
      resetImportPreview();
      if (file.size > Core.MAX_IMPORT_SIZE) { $('#import-error').textContent = 'Die Datei ist größer als 5 MB.'; return; }
      try {
        $('#import-text').value = await file.text();
        previewImport();
      } catch (_error) { $('#import-error').textContent = 'Die Datei konnte nicht gelesen werden.'; }
    });

    $('#timer-add').addEventListener('click', () => {
      if (!state.activeWorkout || !state.activeWorkout.rest) return;
      state.activeWorkout.rest.endAt += 30000;
      state.activeWorkout.rest.duration = Math.min(3600, state.activeWorkout.rest.duration + 30);
      saveState(); updateTimer();
    });
    $('#timer-stop').addEventListener('click', stopTimer);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) updateTimer(); });
    function updateConnection() {
      const online = navigator.onLine;
      $('#connection-status').textContent = online ? 'Online' : 'Offline bereit';
      $('#connection-status').classList.toggle('is-offline', !online);
    }
    window.addEventListener('online', updateConnection);
    window.addEventListener('offline', updateConnection);
    let deferredInstallPrompt = null;
    let installBannerDismissed = false;
    let swRegistrationState = 'pending';

    function isStandaloneMode() {
      return Boolean(
        (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches)
        || window.navigator.standalone === true
      );
    }

    function updateInstallUi() {
      const standalone = isStandaloneMode();
      const button = $('#install-app-button');
      const banner = $('#install-banner');
      if (standalone) {
        button.hidden = true;
        banner.hidden = true;
        return;
      }
      button.hidden = false;
      button.classList.toggle('is-ready', Boolean(deferredInstallPrompt));
      banner.hidden = !deferredInstallPrompt || installBannerDismissed;
    }

    function openInstallDialog() {
      const ctx = resolveInstallContext({
        userAgent: navigator.userAgent,
        maxTouchPoints: navigator.maxTouchPoints || 0,
        isSecureContext: typeof window.isSecureContext === 'boolean' ? window.isSecureContext : (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1'),
        isStandalone: isStandaloneMode(),
        protocol: location.protocol
      });
      const body = $('#install-dialog-body');
      if (ctx.mode === 'insecure') {
        body.innerHTML = `<div class="install-status-note">Aktuell über <strong>${escapeHtml(location.protocol)}</strong> geöffnet – Smartphone-Browser erlauben hier nur eine Verknüpfung, keine App-Installation.</div>
          <p>Damit dein Handy-Browser eine echte App installiert (Vollbild, eigenes App-Symbol, Offline-Start), muss die Seite über <strong>HTTPS</strong> laufen:</p>
          <ol class="install-steps">
            <li>Seite kostenlos über <strong>GitHub Pages</strong> (oder Cloudflare / Netlify) per <strong>https://…</strong> öffnen.</li>
            <li>Alternativ beim lokalen Entwickeln über einen HTTPS-Tunnel öffnen (nicht über <code>http://192.168…</code>).</li>
            <li>Danach hier auf <strong>Installieren</strong> tippen.</li>
          </ol>`;
      } else if (ctx.mode === 'in-app') {
        body.innerHTML = `<div class="install-status-note">Du nutzt gerade einen In-App-Browser (z. B. WhatsApp, Instagram oder Telegram).</div>
          <p>Eingebettete Browser können keine App installieren.</p>
          <ol class="install-steps">
            <li>Tippe oben oder unten auf das Menü (<strong>⋮</strong> oder <strong>⋯</strong>).</li>
            <li>Wähle <strong>„Im Browser öffnen“</strong> (${ctx.isIos ? 'Safari' : 'Chrome'}).</li>
            <li>Tippe dort auf <strong>Installieren</strong>.</li>
          </ol>`;
      } else if (ctx.mode === 'ios') {
        body.innerHTML = `<div class="install-status-note is-ok">iPhone / iPad erkannt – bereit für die Installation als App.</div>
          <ol class="install-steps">
            <li>Öffne die Seite in <strong>Safari</strong> (andere iOS-Browser unterstützen oft nur Lesezeichen).</li>
            <li>Tippe auf das <strong>Teilen-Symbol</strong> (Viereck mit Pfeil nach oben).</li>
            <li>Wähle <strong>„Zum Home-Bildschirm“</strong> und tippe auf <strong>„Hinzufügen“</strong>.</li>
          </ol>
          <p>Danach startet GymFlow über das eigene Symbol ohne Adressleiste.</p>`;
      } else {
        const swHint = swRegistrationState === 'ready'
          ? '<div class="install-status-note is-ok">Offline-Service-Worker ist aktiv. Falls dein Browser den Dialog nicht automatisch anzeigt:</div>'
          : '<div class="install-status-note">Browser-Installationsdialog wird noch vorbereitet – du kannst ihn direkt über das Menü starten:</div>';
        body.innerHTML = `${swHint}
          <ol class="install-steps">
            <li>Tippe im Browser-Menü (<strong>⋮</strong>) auf <strong>„App installieren“</strong> bzw. <strong>„Zum Startbildschirm hinzufügen“ → „Installieren“</strong>.</li>
            <li>Wähle dort <strong>„Installieren“</strong> (nicht „Verknüpfung erstellen“).</li>
            <li>Falls nur „Verknüpfung erstellen“ erscheint: Seite einmal neu laden, kurz warten oder prüfen, ob GymFlow bereits installiert ist.</li>
          </ol>`;
      }
      $('#install-dialog').showModal();
    }

    async function triggerInstall() {
      if (deferredInstallPrompt) {
        const promptEvent = deferredInstallPrompt;
        deferredInstallPrompt = null;
        updateInstallUi();
        try {
          await promptEvent.prompt();
          const choice = await promptEvent.userChoice;
          if (choice && choice.outcome === 'accepted') {
            toast('Installation gestartet.');
          }
        } catch (_error) {
          openInstallDialog();
        }
        return;
      }
      openInstallDialog();
    }

    $('#install-app-button').addEventListener('click', triggerInstall);
    $('#install-banner-action').addEventListener('click', triggerInstall);
    $('#install-banner-dismiss').addEventListener('click', () => {
      installBannerDismissed = true;
      updateInstallUi();
    });
    window.addEventListener('beforeinstallprompt', (event) => {
      event.preventDefault();
      deferredInstallPrompt = event;
      updateInstallUi();
    });
    window.addEventListener('appinstalled', () => {
      deferredInstallPrompt = null;
      installBannerDismissed = true;
      updateInstallUi();
      toast('GymFlow wurde als App installiert.');
    });
    if (window.matchMedia) {
      const displayQuery = window.matchMedia('(display-mode: standalone)');
      if (typeof displayQuery.addEventListener === 'function') displayQuery.addEventListener('change', updateInstallUi);
    }

    function registerServiceWorker() {
      if (!('serviceWorker' in navigator)) { swRegistrationState = 'unsupported'; return; }
      if (!(window.isSecureContext || location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
        swRegistrationState = 'insecure';
        return;
      }
      navigator.serviceWorker.register('./sw.js').then((registration) => {
        swRegistrationState = registration.active ? 'ready' : 'registered';
        if (registration.installing || registration.waiting) {
          const worker = registration.installing || registration.waiting;
          worker.addEventListener('statechange', () => {
            if (worker.state === 'activated') { swRegistrationState = 'ready'; updateInstallUi(); }
          });
        }
        updateInstallUi();
      }).catch(() => {
        swRegistrationState = 'failed';
      });
    }
    if (document.readyState === 'complete') registerServiceWorker();
    else window.addEventListener('load', registerServiceWorker);

    render(); saveState(); updateConnection(); updateTimer(); updateInstallUi();
    if (state.activeWorkout && state.activeWorkout.rest) timerInterval = setInterval(updateTimer, 250);
  }

  const Core = {
    STORAGE_KEY, SCHEMA_VERSION, MAX_IMPORT_SIZE, makeId, cleanString, toNumber,
    validMediaUrl, validReps, defaultReps, normalizeExercise, normalizePlan,
    sampleState, createWorkout, normalizeWorkout, workoutStats, applyCarryForward,
    parseTxt, planToTxt, plansToTxt, clonePlanForImport, parseJsonImport,
    parseImport, createBackup, normalizeState, detectInstallContext
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = Core;
  if (typeof document !== 'undefined') initApp(Core);
})(typeof globalThis !== 'undefined' ? globalThis : window);
