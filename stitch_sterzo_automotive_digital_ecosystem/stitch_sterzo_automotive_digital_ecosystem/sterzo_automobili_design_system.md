---
name: "STERZO AUTOMOBILI — Digital Ownership System"
description: "A luxury automotive digital ownership design system uniting dark obsidian surfaces, champagne gold accents, and pulse teal intelligence across mobile, admin, and partner applications."
---

## Overview

STERZO AUTOMOBILI is a private, high-trust digital automotive ownership ecosystem connecting vehicle owners, Sterzo administrators, and certified service partners in Egypt (supporting Arabic RTL and English LTR, currency EGP).

The visual language is **Premium Automotive × Digital Ownership × Modern Technology**:
- **Dark-first authority with warm light-mode parity:** Deep obsidian-teal surfaces (`#071012`, `#0A1416`, `#0D1719`) evoke a bespoke midnight showroom, paired with warm off-white surfaces (`#F7F5F0`, `#FFFFFF`) in Light Mode.
- **Champagne & Pulse Teal restraint:** Champagne (`#D0AE7E`) signifies ownership, status, and primary action; Pulse Teal (`#6FD7CF`) is reserved strictly for proactive ownership intelligence and live status waveforms.
- **Functional elegance:** Crisp hairline borders, generous breathing room, and high-contrast typography replace decorative gradients, neon glows, or generic SaaS clutter.

## Colors

The palette preserves the exact approved Sterzo brand tokens in Dark Mode and translates them into a warm, high-contrast Light Mode without losing hierarchy.

- **Primary (Champagne / Bronze):** Used for primary actions, active navigation states, and ownership highlights.
- **Pulse (Pulse Teal):** Reserved for Sterzo Pulse waveforms, verified status indicators, and proactive alerts.
- **Surfaces:** Three-tier tonal elevation (`surface` → `surface-secondary` → `surface-card`) with hairline borders instead of heavy shadows.
- **Semantic Status:** Used strictly for verified states (Pending, Confirmed, Verified, Rejected, Emergency Roadside).

```yaml
colors:
  champagne: "#D8B677"
  champagne-light: "#B9A487"
  pulse-teal: "#26E3D1"
  success: "#15803D"
  on-success: "#FFFFFF"
  warning: "#A16207"
  on-warning: "#FFFFFF"
  error: "#DC2626"
  on-error: "#FFFFFF"
  error-text: "#F87171"
  light:
    primary: "#8A6B3F"
    on-primary: "#FFFFFF"
    pulse: "#166E67"
    on-pulse: "#FFFFFF"
    surface: "#F7F5F0"
    on-surface: "#141A1C"
    surface-secondary: "#EFECE4"
    on-surface-secondary: "#4F5451"
    surface-card: "#FFFFFF"
    on-surface-card: "#141A1C"
    outline: "#D4CFC4"
  dark:
    primary: "#D8B677"
    on-primary: "#0A0B0C"
    pulse: "#26E3D1"
    on-pulse: "#0A0B0C"
    surface: "#0A0B0C"
    on-surface: "#F4F5F2"
    surface-secondary: "#0F1A1D"
    on-surface-secondary: "#B9A487"
    surface-card: "#171A1D"
    on-surface-card: "#F4F5F2"
    outline: "#2B3236"
```

## Typography

**Bodoni Moda** anchors the `STERZO AUTOMOBILI` editorial crest and luxury display titles. **Raleway** drives clean geometric headings and legible interface copy across mobile and desktop. **Source Code Pro** formats Sterzo IDs (`STZ-000023`), VINs, mileage figures, and tabular timestamps. For Arabic (`dir="rtl"`), screens load **IBM Plex Sans Arabic** alongside these families.

```yaml
typography:
  display-lg:
    fontFamily: "Bodoni Moda"
    fontSize: 40px
    fontWeight: 600
    lineHeight: 48px
    letterSpacing: -0.5px
  display-lg-mobile:
    fontFamily: "Bodoni Moda"
    fontSize: 28px
    fontWeight: 600
    lineHeight: 34px
    letterSpacing: -0.25px
  headline-lg:
    fontFamily: "Raleway"
    fontSize: 28px
    fontWeight: 600
    lineHeight: 36px
    letterSpacing: -0.25px
  headline-md:
    fontFamily: "Raleway"
    fontSize: 22px
    fontWeight: 600
    lineHeight: 28px
    letterSpacing: 0px
  title-lg:
    fontFamily: "Raleway"
    fontSize: 18px
    fontWeight: 600
    lineHeight: 24px
    letterSpacing: 0px
  title-md:
    fontFamily: "Raleway"
    fontSize: 16px
    fontWeight: 600
    lineHeight: 22px
    letterSpacing: 0px
  body-lg:
    fontFamily: "Raleway"
    fontSize: 15px
    fontWeight: 400
    lineHeight: 22px
    letterSpacing: 0.1px
  body-md:
    fontFamily: "Raleway"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0.1px
  label-lg:
    fontFamily: "Raleway"
    fontSize: 13px
    fontWeight: 600
    lineHeight: 18px
    letterSpacing: 0.4px
  label-sm:
    fontFamily: "Raleway"
    fontSize: 11px
    fontWeight: 600
    lineHeight: 16px
    letterSpacing: 0.6px
  mono-md:
    fontFamily: "Source Code Pro"
    fontSize: 13px
    fontWeight: 500
    lineHeight: 18px
    letterSpacing: 0.5px
  mono-sm:
    fontFamily: "Source Code Pro"
    fontSize: 11px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0.5px
```

## Layout & Spacing

Mobile screens use a fluid single-column grid (`390px` viewport, `20px` horizontal padding, `16px` vertical rhythm). Admin and Partner web dashboards use a desktop-first `1280px`+ responsive shell with a `256px` fixed left sidebar, sticky `64px` top utility bar, and a 12-column content grid (`24px` gutters) that collapses cleanly to tablet and mobile cards.

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 16px
  gutter-lg: 24px
  gutter-xl: 32px
  section: 40px
  page-margin: 20px
```

## Elevation & Depth

Hierarchy relies on **tonal surface stepping** (`surface` → `surface-secondary` → `surface-card`) paired with **hairline borders** (`1px` solid `outline`, or subtle champagne borders for featured ownership cards). Heavy drop shadows, neon glows, and excessive glassmorphism are avoided; Light Mode uses ultra-soft ambient shadows only on floating modals and dropdowns.

## Shapes

Precision-cut rounded corners balance technical automotive instruments with approachable luxury.

```yaml
rounded:
  sm: 6px
  DEFAULT: 12px
  md: 14px
  lg: 18px
  xl: 24px
  full: 9999px
```

## Motion & Micro-interaction

Motion is restrained, tactile, and purposeful (200–350ms). Interactive controls respond immediately; drawers and modals decelerate smoothly; the Pulse waveform maintains a calm, subtle cadence. No heavy 3D transitions or decorative looping backgrounds.

```yaml
motion:
  state-change:
    duration: 150ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 280ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
  surface-exit:
    duration: 200ms
    delay: 0ms
    timingFunction: cubic-bezier(0.3, 0, 1, 1)
```

## Voice & Content Strategy

- **Tone:** Calm, authoritative, personal, and transparent. Never gamified, never salesy, never alarmist.
- **Terminology:** Strictly preserve `Garage` (Your vehicle), `Sterzo Logbook` (Your record), `Sterzo Pulse` (What matters next), `Sterzo Access` (Take action), and `Profile`. Never rename Logbook to Passport in the app UI.
- **Truthfulness:** Never invent fake health scores, diagnostic fault percentages, or unverified partner ratings. Use verified states (`EVERYTHING IS IN ORDER`, `Pending Partner Confirmation`, `Price Upon Inspection`, `Quotation Provided`, `Pending Review`).
- **Numbers & Currency:** Always use `tabular-nums`, `km` for mileage, and `EGP` for currency.

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Input Field** → `@components/input-field.html` — `input-field-text`, `input-field-icon`
- **Modal** → `@components/modal.html` — `modal-standard`, `modal-alert`, `modal-drawer`
- **Table** → `@components/table.html` — `table-standard`, `table-interactive`, `table-selectable`
- **Tabs** → `@components/tabs.html` — `tabs-horizontal`, `tabs-with-icon`
