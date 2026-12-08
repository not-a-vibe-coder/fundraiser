# Voices of Hope · Flyer Maker

Static site where members upload a photo, crop it, add their name and position,
and download a personalised fundraiser flyer (PNG / JPG / WebP / PDF, HD 2160×2700
or Standard 1080×1350) or share it straight from their phone.

Everything runs in the browser. No server, and photos never leave the device.

## Develop

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # outputs dist/ — upload that folder to any static host
```

## Template

`assets-src/template-original.png` is the designer's flyer. `npm run assets`
regenerates `public/assets/*` from it: it removes the sample name/position,
builds the HD export base and cuts the logos used on the site.

Photo slot and text positions live at the top of `src/flyer.ts`
(in the template's 1024×1280 coordinates). If you get a higher-resolution or
updated template, replace the original, re-run `npm run assets`, and re-check those numbers.
