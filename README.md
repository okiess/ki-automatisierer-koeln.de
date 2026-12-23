# KI Automatisierer Köln - Website

## Inhalt des Ordners

- `index.html` - Landingpage
- `ki-agenten.html` - Unterseite KI-Agenten
- `datenschutz.html` - Datenschutzerklärung
- `impressum.html` - Impressum
- `sitemap.xml` - XML-Sitemap für Suchmaschinen
- `CNAME` - Domain-Konfiguration für GitHub Pages

## Technische Details

### HTML-Dateien
- **index.html**: Vollständig eigenständige Landingpage ohne externe Dependencies
  - SEO-optimiert mit Meta-Tags, Canonical URL und Open Graph
  - Responsive Design für alle Bildschirmgrößen
  - Smooth Scrolling Navigation
  - Kontaktformular mit WhatsApp-Integration
- **datenschutz.html**: GDPR-konforme Datenschutzerklärung
- **impressum.html**: Rechtliches Impressum

### SEO & Compliance
- XML-Sitemap für bessere Suchmaschinenindexierung
- GDPR-konforme Datenschutzerklärung
- Vollständiges Impressum

### Design
- `styles.css` - gesamtes Styling, Design-Tokens als CSS-Variablen in `:root`
- `js/scene.js` - animierte Drahtmodelle auf Canvas, ohne Libraries (`data-scene="robot|hand|crew"`)
- `js/site.js` - Navigation, Animationen im Viewport, Workflow-Verbindungen (`data-wires="fan|chain"`)
- `fonts/` - lokal gehostete Schriften (Bricolage Grotesque, Instrument Sans, JetBrains Mono)
- Farben: Rot `#D13A12`, Tinte `#1C1210`, Papier `#F5F3F1`, Blush `#FFD3C4`
- `prefers-reduced-motion` wird respektiert, alle Inhalte sind ohne JavaScript lesbar

## Deployment

Die Website ist für GitHub Pages konfiguriert:
1. Repository auf GitHub pushen
2. GitHub Pages in den Repository-Einstellungen aktivieren
3. Die `CNAME`-Datei enthält die Custom Domain-Konfiguration

## Anpassungen

- Kontaktdaten in allen HTML-Dateien aktualisieren
- Domain in Canonical URLs anpassen (index.html, datenschutz.html, impressum.html)
- Meta-Beschreibungen bei Bedarf erweitern
- Sitemap.xml bei Hinzufügung neuer Seiten aktualisieren