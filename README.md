# Reflections

A camera that records movement rather than scenes. Only what changes between
frames is drawn.

Point a camera at something, or upload a video, and each frame is compared to
the one before it. Where the image moved, a small black dot is stippled onto
white; where it didn't, the previous dots fade. A still scene empties the
canvas. Leaves in wind, rain on pavement, a hand turning over become studies
of flicker and drift.

The dots are not laid out on the grid they are measured on: each one is nudged
along the local flow direction — following the image contour, bent by a
drifting noise field — which is what keeps the texture organic rather than
mechanical.

## Running it

```bash
npm install
npm run dev
```

Then open http://localhost:3000.

The camera needs a secure context, so it works on `localhost` and over HTTPS
but not over plain HTTP on a LAN address. `next.config.ts` sends
`Permissions-Policy: camera=(self)`; without that header the browser refuses
the camera before the page can ask for it.

Nothing leaves the device. Frames are processed in the browser, no video is
uploaded, and there is no backend or database.

## Using it

Start from the camera or upload a video file. While it's running you can
record: recording stops to a `.webm` (or `.mp4` where the browser supports it)
that downloads straight to your machine.

Six settings, under Settings, persisted to `localStorage`:

| Setting | From | To |
| --- | --- | --- |
| Trail Duration | Crisp | Ghostly |
| Dot Opacity | Subtle | Bold |
| Motion Sensitivity | Large gestures | Subtle shifts |
| Dot Size | Fine | Heavy |
| Detail Level | Sparse | Dense |
| Flow Turbulence | Smooth | Turbulent |

## Layout

| Path | What it is |
| --- | --- |
| `src/app/page.tsx` | The only route; renders the component |
| `src/app/layout.tsx` | Document shell, font, metadata |
| `src/app/globals.css` | The handful of design tokens the UI reads, plus a reset |
| `src/components/Reflections.tsx` | The whole UI: camera, video, recording, panels |
| `src/components/engine.ts` | Frame differencing, flow displacement, drawing |
| `src/components/settings.ts` | Setting definitions, defaults, `localStorage` |
| `src/components/Slider.tsx` | The slider control the settings panel is built from |

Component styles live in a `STYLES` constant inside `Reflections.tsx` rather
than in `globals.css` — hover, press, and focus states need pseudo-elements
that inline styles cannot express, and keeping them next to the markup is the
convention this was carved out of.

Drawing cost is kept flat by quantizing dots into a few alpha buckets and
accumulating each bucket into one `Path2D`, so a frame costs a handful of fill
calls rather than one per cell.

## Scripts

| Script | Does |
| --- | --- |
| `npm run dev` | Dev server |
| `npm run build` | Production build |
| `npm start` | Serve the build |
| `npm run lint` | ESLint |
| `npm run typecheck` | `tsc --noEmit` |

## Where it came from

Reflections began inside [emehta/personal-hub](https://github.com/emehta/personal-hub)
at `/projects/reflections`. The renderer, the UI, and the settings are carved
out unchanged; two things had to differ:

- The title used `next/link` to reach an in-app route. It is now a plain link
  back to where the project is listed — set `NEXT_PUBLIC_SITE_URL` to change
  where that points.
- `globals.css` carries only the tokens this app reads, instead of the
  parent's full type scale and four colour themes.

`package.json` pins `eslint-plugin-react-hooks` to 7.0.1 via `overrides`,
which is what the parent resolves. A fresh install otherwise picks up 7.1.1,
whose newer rules flag three pre-existing patterns in `Reflections.tsx`: a ref
assigned during render, and `setState` inside a mount effect in two places.
Both effects are deliberate — settings are read from `localStorage` after
mount so the server and client render the same markup, and the renderer
reports failure through state. They are worth revisiting, but not by editing
this copy, which would put it out of step with where it came from.
