'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Core = require('../app.js');

const root = path.resolve(__dirname, '..');

function validExercise(overrides = {}) {
  return { name: 'Bankdrücken', sets: 3, reps: '8-12', weight: 60, note: 'Langsam ablassen', mediaUrl: '', ...overrides };
}

test('Beispielplan ist vollständig und sofort trainierbar', () => {
  const state = Core.sampleState();
  assert.equal(state.version, 1);
  assert.equal(state.plans.length, 1);
  assert.equal(state.plans[0].exercises.length, 4);
  assert.equal(state.history.length, 0);
  assert.equal(state.activeWorkout, null);
  const workout = Core.createWorkout(state.plans[0]);
  assert.equal(Core.workoutStats(workout).totalSets, 12);
});

test('Übungsvalidierung normalisiert Dezimalkomma und URL', () => {
  const exercise = Core.normalizeExercise(validExercise({ weight: '62,5 kg', mediaUrl: 'https://example.com/a b.gif' }));
  assert.equal(exercise.weight, 62.5);
  assert.equal(exercise.mediaUrl, 'https://example.com/a%20b.gif');
  assert.equal(Core.defaultReps(exercise.reps), 8);
  assert.equal(Core.normalizeExercise(validExercise({ weight: '' })).weight, null);
});

test('Übungsvalidierung weist ungültige Pflichtfelder und URLs ab', () => {
  assert.throws(() => Core.normalizeExercise(validExercise({ name: ' ' })), /Übungsname/);
  assert.throws(() => Core.normalizeExercise(validExercise({ sets: 0 })), /Sätze/);
  assert.throws(() => Core.normalizeExercise(validExercise({ sets: 2.5 })), /Sätze/);
  assert.throws(() => Core.normalizeExercise(validExercise({ reps: '12-8' })), /Ziel-Reps/);
  assert.throws(() => Core.normalizeExercise(validExercise({ weight: 'schwer' })), /Gewicht/);
  assert.throws(() => Core.normalizeExercise(validExercise({ mediaUrl: 'javascript:alert(1)' })), /HTTP/);
});

test('TXT-Roundtrip erhält mehrere Pläne und alle Übungsfelder', () => {
  const state = Core.sampleState();
  state.plans.push(Core.normalizePlan({
    name: 'Beine & Core', exercises: [validExercise({ name: 'Kniebeuge', sets: 5, reps: '5', weight: 82.5, note: 'Tief & kontrolliert', mediaUrl: 'https://example.com/squat.gif' })]
  }));
  const text = Core.plansToTxt(state.plans);
  const imported = Core.parseImport(text);
  assert.equal(imported.plans.length, 2);
  assert.equal(imported.plans[0].exercises.length, 4);
  assert.equal(imported.plans[1].name, 'Beine & Core');
  assert.deepEqual(
    imported.plans[1].exercises.map(({ name, sets, reps, weight, note, mediaUrl }) => ({ name, sets, reps, weight, note, mediaUrl })),
    [{ name: 'Kniebeuge', sets: 5, reps: '5', weight: 82.5, note: 'Tief & kontrolliert', mediaUrl: 'https://example.com/squat.gif' }]
  );
  assert.notEqual(imported.plans[0].id, state.plans[0].id);
});

test('TXT-Parser akzeptiert englische Felder, Kommentare und Dezimalkomma', () => {
  const plans = Core.parseTxt(`# Kommentar\nPlan = Pull\n\nExercise: Kreuzheben\nSets = 4\nReps: 6 – 8\nWeight = 80,5 kg\nNote: Aufrecht\nImage: https://example.com/pull.gif`);
  assert.equal(plans[0].name, 'Pull');
  assert.deepEqual(
    plans[0].exercises.map(({ name, sets, reps, weight, note, mediaUrl }) => ({ name, sets, reps, weight, note, mediaUrl })),
    [{ name: 'Kreuzheben', sets: 4, reps: '6-8', weight: 80.5, note: 'Aufrecht', mediaUrl: 'https://example.com/pull.gif' }]
  );
});

test('TXT-Parser liefert verständliche Fehler mit Zeilenangabe', () => {
  assert.throws(() => Core.parseImport('Plan: Push\nÜbung: Bank\nUnsinn: Wert'), /Zeile 3.*Unbekanntes Feld/s);
  assert.throws(() => Core.parseImport('Plan: Push\nÜbung: Bank\nSätze: 99'), /Zeile 2.*Sätze/s);
  assert.throws(() => Core.parseImport('Reps: 10'), /Erst „Übung/);
  assert.throws(() => Core.parseImport(''), /Datei auswählen/);
});

test('JSON-Einzelplan und Planliste werden als Kopien importiert', () => {
  const plan = Core.normalizePlan({ id: 'original', name: 'Ganzkörper', exercises: [validExercise({ id: 'original-ex' })] });
  const single = Core.parseImport(JSON.stringify(plan));
  const list = Core.parseImport(JSON.stringify([plan]));
  for (const result of [single, list]) {
    assert.equal(result.plans.length, 1);
    assert.notEqual(result.plans[0].id, 'original');
    assert.notEqual(result.plans[0].exercises[0].id, 'original-ex');
    assert.equal(result.plans[0].exercises[0].name, 'Bankdrücken');
  }
  assert.throws(() => Core.parseImport('{kaputt'), /Ungültiges JSON/);
  assert.throws(() => Core.parseImport('{"foo":1}'), /JSON muss/);
});

test('Vollbackup erhält Verlauf, Einstellungen und aktive Zuordnungen', () => {
  const state = Core.sampleState();
  state.settings.carryForward = false;
  const completed = Core.createWorkout(state.plans[0]);
  completed.exercises[0].sets[0].done = true;
  completed.exercises[0].sets[0].reps = 11;
  completed.completedAt = new Date().toISOString();
  state.history.push(completed);
  state.activeWorkout = Core.createWorkout(state.plans[0]);
  const backup = Core.createBackup(state);
  const imported = Core.parseImport(JSON.stringify(backup));
  assert.equal(imported.isBackup, true);
  assert.equal(imported.history.length, 1);
  assert.ok(imported.activeWorkout);
  assert.equal(imported.settings.carryForward, false);
  assert.notEqual(imported.plans[0].id, state.plans[0].id);
  assert.equal(imported.history[0].planId, imported.plans[0].id);
  assert.equal(imported.activeWorkout.planId, imported.plans[0].id);
  assert.equal(imported.history[0].exercises[0].exerciseId, imported.plans[0].exercises[0].id);
  assert.notEqual(imported.history[0].id, completed.id);
});

test('Leeres Vollbackup mit Verlauf bleibt importierbar', () => {
  const state = Core.sampleState();
  const workout = Core.createWorkout(state.plans[0]);
  workout.completedAt = new Date().toISOString();
  const imported = Core.parseImport(JSON.stringify({ version: 1, plans: [], history: [workout], settings: { carryForward: true } }));
  assert.equal(imported.plans.length, 0);
  assert.equal(imported.history.length, 1);
});

test('Workout ist ein unabhängiger Snapshot mit korrekten Standardwerten', () => {
  const plan = Core.sampleState().plans[0];
  const workout = Core.createWorkout(plan);
  assert.equal(workout.exercises[0].sets[0].reps, 8);
  assert.equal(workout.exercises[0].sets[0].weight, 60);
  assert.ok(workout.exercises.every((exercise) => exercise.sets.every((set) => !set.done)));
  plan.exercises[0].name = 'Geändert';
  plan.exercises[0].weight = 100;
  assert.equal(workout.exercises[0].name, 'Bankdrücken');
  assert.equal(workout.exercises[0].targetWeight, 60);
  assert.throws(() => Core.createWorkout({ name: 'Leer', exercises: [] }), /keine Übungen/);
});

test('Statistik und Gewichtsübernahme zählen nur abgehakte Sätze', () => {
  const state = Core.sampleState();
  const workout = Core.createWorkout(state.plans[0]);
  const first = workout.exercises[0];
  first.sets[0] = { ...first.sets[0], reps: 10, weight: 65, done: true };
  first.sets[1] = { ...first.sets[1], reps: 12, weight: 70, done: true };
  first.sets[2] = { ...first.sets[2], reps: 20, weight: 100, done: false };
  const stats = Core.workoutStats(workout);
  assert.deepEqual(stats, { doneSets: 2, totalSets: 12, volume: 1490 });
  const updated = Core.applyCarryForward(state.plans, workout);
  assert.equal(updated[0].exercises[0].reps, '12');
  assert.equal(updated[0].exercises[0].weight, 70);
  assert.equal(updated[0].exercises[1].weight, state.plans[0].exercises[1].weight);
  assert.equal(state.plans[0].exercises[0].weight, 60, 'Ausgangsdaten bleiben unverändert');
});

test('Schnellzähler begrenzt Satzstand und verändert nur Erledigt-Flags', () => {
  const workout = Core.createWorkout(Core.sampleState().plans[0]);
  const exercise = workout.exercises[0];
  const originalValues = exercise.sets.map(({ id, reps, weight, targetReps, targetWeight }) => ({ id, reps, weight, targetReps, targetWeight }));
  assert.equal(Core.adjustExerciseSets(exercise, -1), false);
  assert.equal(Core.adjustExerciseSets(exercise, 0), false);
  assert.equal(Core.adjustExerciseSets(exercise, 2), false);
  assert.equal(Core.adjustExerciseSets(null, 1), false);
  for (let index = 0; index < exercise.sets.length; index += 1) {
    assert.equal(Core.adjustExerciseSets(exercise, 1), true);
  }
  assert.ok(exercise.sets.every((set) => set.done));
  assert.equal(Core.adjustExerciseSets(exercise, 1), false);
  assert.equal(Core.workoutStats(workout).doneSets, exercise.sets.length);
  assert.deepEqual(exercise.sets.map(({ id, reps, weight, targetReps, targetWeight }) => ({ id, reps, weight, targetReps, targetWeight })), originalValues);
  for (let index = 0; index < exercise.sets.length; index += 1) {
    assert.equal(Core.adjustExerciseSets(exercise, -1), true);
  }
  assert.ok(exercise.sets.every((set) => !set.done));
  assert.equal(Core.adjustExerciseSets(exercise, -1), false);
  assert.equal(Core.workoutStats(workout).doneSets, 0);
});

test('Schnellzähler synchronisiert nicht aufeinanderfolgende Detail-Häkchen', () => {
  const workout = Core.createWorkout(Core.sampleState().plans[0]);
  const exercise = workout.exercises[0];
  exercise.sets[0].done = true;
  exercise.sets[2].done = true;
  assert.equal(Core.adjustExerciseSets(exercise, 1), true);
  assert.deepEqual(exercise.sets.map((set) => set.done), [true, true, true]);
  assert.equal(Core.adjustExerciseSets(exercise, -1), true);
  assert.deepEqual(exercise.sets.map((set) => set.done), [true, true, false]);
  assert.equal(Core.adjustExerciseSets(exercise, -1), true);
  assert.deepEqual(exercise.sets.map((set) => set.done), [true, false, false]);
  assert.equal(Core.adjustExerciseSets(exercise, -1), true);
  assert.deepEqual(exercise.sets.map((set) => set.done), [false, false, false]);
});

test('Workout-Ansicht akzeptiert nur Detailansicht oder Schnellzähler', () => {
  assert.equal(Core.normalizeWorkoutView('quick'), 'quick');
  assert.equal(Core.normalizeWorkoutView('detail'), 'detail');
  for (const value of [null, '', 'other', 1, undefined]) assert.equal(Core.normalizeWorkoutView(value), 'detail');
});

test('Lokale Normalisierung isoliert beschädigte Datensätze', () => {
  const valid = Core.sampleState();
  const normalized = Core.normalizeState({ plans: [valid.plans[0], { name: '', exercises: [] }], history: [{ broken: true }], activeWorkout: { broken: true }, settings: { carryForward: false } });
  assert.equal(normalized.plans.length, 1);
  assert.equal(normalized.history.length, 0);
  assert.equal(normalized.activeWorkout, null);
  assert.equal(normalized.settings.carryForward, false);
});

test('HTML verwendet ausschließlich vorhandene relative App-Ressourcen', () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const references = [...html.matchAll(/(?:src|href)="(\.\/[^\"]+)"/g)].map((match) => match[1]);
  assert.ok(references.includes('./styles.css'));
  assert.ok(references.includes('./app.js'));
  assert.ok(references.includes('./manifest.json'));
  references.forEach((reference) => assert.ok(fs.existsSync(path.resolve(root, reference)), `Fehlt: ${reference}`));
  assert.doesNotMatch(html, /(?:src|href)="\/(?!\/)/);
  for (const id of ['workout-content', 'plans-content', 'history-content', 'plan-form', 'exercise-form', 'import-form', 'finish-form', 'rest-timer']) assert.ok(html.includes(`id="${id}"`), `Fehlendes UI-Element: ${id}`);
});

test('Manifest ist installierbar und alle Icon-Dateien haben die deklarierte Größe', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
  assert.equal(manifest.display, 'standalone');
  assert.ok(manifest.start_url.startsWith('./'));
  assert.ok(manifest.scope.startsWith('./'));
  const sizes = new Set();
  for (const icon of manifest.icons) {
    assert.ok(icon.src.startsWith('./'));
    const data = fs.readFileSync(path.resolve(root, icon.src));
    assert.equal(data.subarray(1, 4).toString(), 'PNG');
    const width = data.readUInt32BE(16);
    const height = data.readUInt32BE(20);
    assert.equal(`${width}x${height}`, icon.sizes);
    sizes.add(icon.sizes);
  }
  assert.ok(sizes.has('192x192'));
  assert.ok(sizes.has('512x512'));
  assert.ok(manifest.icons.some((icon) => icon.purpose === 'maskable'));
});

test('Service Worker cached jede lokale App-Shell-Datei relativ', () => {
  const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
  const shellBlock = sw.match(/const APP_SHELL = \[([\s\S]*?)\];/);
  assert.ok(shellBlock);
  const entries = [...shellBlock[1].matchAll(/'([^']+)'/g)].map((match) => match[1]);
  assert.ok(entries.length >= 8);
  entries.forEach((entry) => {
    assert.ok(entry.startsWith('./'));
    assert.ok(fs.existsSync(path.resolve(root, entry)), `Nicht cachebar: ${entry}`);
  });
  assert.match(sw, /caches\.match\('\.\/index\.html'\)/);
  assert.match(fs.readFileSync(path.join(root, 'app.js'), 'utf8'), /serviceWorker\.register\('\.\/sw\.js'\)/);
});

