# PSX ASSET CREATOR

Created by [Gustavo Cobello](https://github.com/gustavoCobello). All credit for the application, design and built-in content goes to Gustavo Cobello.

## Run locally

Use Node.js 22.12+ or 24 and npm. Run these commands in the project folder.

```sh
npm ci
npm run dev
```

Open [PSX ASSET CREATOR](http://127.0.0.1:3010/). For a static deployment, run `npm run build` and serve the contents of dist from the root of an HTTP server. Use `npm run preview` to check the build.

## Workspaces

- **Spin Studio** turns photos, PNGs and GIFs into animated slides. Adjust depth, motion and shaders, then use Export for media and mesh formats.
- **3D Editor** lets you combine primitives, import meshes, crop textures, preview lighting and export models. Open Character for FPS arms, clothing, poses and animation clips.
- **VFX** creates animated sprites. Choose an effect, frame count, resolution and frame rate. Download the transparent PNG sheet and matching JSON timing data.

The URL remembers the active workspace and built-in selections. It does not store imported files or unsaved edits. Export important work before switching scenes.

## Model recipes

Open [the model guide](guide/README.md) for the JSON format, texture placement and examples. The same guide is available under **3D Editor → Import model recipe · JSON**.

## Project checks

- `npm test` checks example recipes, input limits and invalid data.
- `npm run lint` checks TypeScript.
- `npm run check:asset` builds catalog geometry and reports bounds and triangle counts. Pass a file with `npm run check:asset -- guide/examples/signal.json` to inspect one recipe.
- Keep guide/examples in sync with src/catalog. Refresh public/model-guide.zip after editing the guide.

## License

[MIT](LICENSE) © 2026 Gustavo Cobello.
