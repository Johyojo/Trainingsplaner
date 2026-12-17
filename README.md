# GymFlow

Moderne, mobile-first Gym- und Trainingsplan-PWA mit reinem HTML, CSS und Vanilla JavaScript. Kein Framework, keine Paketinstallation, kein Build-Schritt und kein Server für die Trainingsdaten.

## Funktionen

- Mehrere Trainingspläne anlegen, umbenennen, duplizieren und löschen
- Übungen mit Sätzen, Ziel-Reps, optionalem Gewicht, Notiz und Bild-/GIF-Link
- Übungen bearbeiten, sortieren und löschen; Live-Medienvorschau mit Ladefehler-Hinweis
- Workouts mit Satz-Steppern, Ist-Reps, Gewichten, Fortschritt und abhakbaren Sätzen
- Umschaltbare Detailansicht und kompakter Schnellzähler mit großen Satz-Buttons; die zuletzt gewählte Ansicht bleibt nach dem Neuladen erhalten
- Pausen-Timer mit 60/90/120 Sekunden und +30 Sekunden; direkt an erledigten Sätzen verfügbar
- Automatische Speicherung des laufenden Workouts in `localStorage`
- Abschlussdialog mit optionaler Übernahme der letzten erledigten Werte als neue Standards
- Historie mit Satzdetails und Trainingsvolumen
- TXT-Export einzelner/aller Pläne und JSON-Vollbackup inklusive Verlauf und aktivem Workout
- TXT-/JSON-Import per Datei oder Copy & Paste mit Vorschau und Fehlermeldungen
- Offline-App-Shell, installierbares Manifest und reguläre/maskable PNG-Icons

## Lokal starten

Die Dateien können direkt geöffnet werden. Für Service Worker, Offline-Caching und Installation ist jedoch **HTTPS oder localhost** erforderlich. Zum Beispiel:

```bash
cd gym-pwa
python3 -m http.server 8080
```

Danach `http://localhost:8080` öffnen.

## Auf GitHub Pages veröffentlichen

1. Auf GitHub ein neues Repository erstellen, zum Beispiel `gym-pwa`.
2. **Den Inhalt dieses Ordners** in das Repository hochladen oder per Git committen und pushen. `index.html` muss anschließend im Repository-Stamm liegen:

   ```bash
   git init
   git add .
   git commit -m "GymFlow PWA veröffentlichen"
   git branch -M main
   git remote add origin https://github.com/BENUTZERNAME/gym-pwa.git
   git push -u origin main
   ```

3. Im Repository **Settings → Pages** öffnen.
4. Unter **Build and deployment** die Quelle **Deploy from a branch** wählen.
5. Branch `main`, Ordner **`/ (root)`** auswählen und speichern.
6. Nach der Veröffentlichung die angezeigte HTTPS-Adresse öffnen, üblicherweise `https://BENUTZERNAME.github.io/gym-pwa/`.

Alle App-Pfade sind relativ (`./...`) und funktionieren dadurch auch in diesem Repository-Unterordner. Ein Build oder ein GitHub-Actions-Workflow ist nicht nötig.

## Auf dem Smartphone installieren

### Android / Chrome oder Edge

1. Die veröffentlichte HTTPS-Adresse im Browser öffnen.
2. Browsermenü öffnen.
3. **App installieren** oder **Zum Startbildschirm hinzufügen** wählen und bestätigen.
4. GymFlow anschließend über das eigene App-Symbol starten.

### iPhone / Safari

1. Die veröffentlichte HTTPS-Adresse in **Safari** öffnen.
2. Auf **Teilen** tippen.
3. **Zum Home-Bildschirm** wählen und mit **Hinzufügen** bestätigen.

Nach dem ersten vollständig geladenen Besuch steht die App-Shell offline zur Verfügung. Trainingsdaten liegen lokal im jeweiligen Browserprofil.

## TXT-Format

```txt
Plan: Push

Übung: Bankdrücken
Sätze: 3
Reps: 8-12
Gewicht: 60 kg
Notiz: Langsam ablassen
Bild: https://example.com/bankdruecken.gif

Übung: Schulterdrücken
Sätze: 3
Reps: 10
Gewicht: 40

Plan: Beine
Übung: Kniebeuge
Sätze: 5
Reps: 5
```

- `Gewicht`, `Notiz` und `Bild` sind optional.
- Fehlende `Sätze`/`Reps` werden beim TXT-Import mit `3`/`10` vorbelegt.
- Akzeptiert werden außerdem `Exercise`, `Sets`, `Weight`, `Note`, `Image`/`URL`, `=` statt `:`, Leerzeilen, `#`-Kommentare und Dezimalkommata.
- Reps sind eine positive Zahl oder ein Bereich wie `8-12`.
- Bild-Links müssen vollständige HTTP(S)-Direktlinks sein.
- JSON akzeptiert einen Plan, eine Planliste oder das von GymFlow erzeugte Vollbackup.

## Datenschutz und Offline-Hinweise

- Pläne, laufende Einheiten und Verlauf werden ausschließlich lokal im Browser gespeichert; es gibt keine Cloud-Synchronisation.
- Browserdaten löschen, private/InPrivate-Nutzung oder ein Wechsel von Browser/Gerät kann den lokalen Datenbestand entfernen beziehungsweise trennen. Daher regelmäßig ein **JSON-Vollbackup** herunterladen.
- Externe Bilder/GIFs werden nicht dauerhaft gecacht. Sie können Internetzugriff benötigen und durch Hotlink-Schutz des jeweiligen Anbieters blockiert werden. Der Rest der App funktioniert offline.
- Beim Import werden neue Plan-/Übungs-IDs erzeugt, damit vorhandene Pläne nicht überschrieben werden. Vollbackups ordnen Verlauf und aktives Workout diesen neuen IDs wieder zu.

## Tests

Voraussetzung ist Node.js 18 oder neuer; es gibt keine NPM-Abhängigkeiten.

```bash
node --check app.js
node --check sw.js
node --test tests/app.test.js
```

Die Tests prüfen Validierung, Parser, Import-/Export-Roundtrips, Workout-Snapshots, Volumen, Wertübernahme, Backup-Zuordnungen, relative Pfade, Manifest und PNG-Dimensionen.

### Manuelle PWA-Abnahme

1. App über HTTPS laden und in den Entwicklertools prüfen, ob Manifest und Service Worker fehlerfrei registriert sind.
2. Einmal neu laden, anschließend den Browser/das Gerät offline schalten und die App erneut öffnen.
3. Beispielworkout starten, Werte ändern, Seite neu laden und kontrollieren, ob Satzwerte/Häkchen erhalten bleiben.
4. Zwischen Detailansicht und Schnellzähler wechseln, Sätze mit `+`/`−` ändern und prüfen, ob Häkchen und Fortschritt in beiden Ansichten sowie die gewählte Ansicht nach einem Neuladen erhalten bleiben.
5. Workout abschließen, Historie und optionale Standardwertübernahme prüfen.
6. TXT und JSON exportieren und erneut importieren.
7. Auf iOS und Android Installation sowie Standalone-Darstellung testen.

## Dateien

- `index.html`: semantische Oberfläche und Dialoge
- `styles.css`: responsives Dark-Theme und Bedienkomponenten
- `app.js`: Datenmodell, Parser, Persistenz und UI-Logik
- `manifest.json`: PWA-Metadaten und Icons
- `sw.js`: versioniertes Offline-Caching
- `icons/`: SVG-Quelle und PNG-App-Icons
- `tests/app.test.js`: abhängigkeitsfreie Testsuite
