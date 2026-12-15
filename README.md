# PSX ASSET CREATOR

**A browser-based studio for low-poly game models, first-person rigs, animated turntables and pixel effects.** Created by [Gustavo Cobello](https://github.com/gustavoCobello).

[Get started](#get-started) · [Model gallery](#model-gallery) · [3D Editor](#3d-editor) · [Character](#character) · [Spin Studio](#spin-studio) · [VFX](#vfx) · [Exports](#exports) · [Troubleshooting](#troubleshooting)

![Harbor Kiosk with a fishing rod rack, open shop window, striped awning and barrels in the textured editor](docs/screenshots/editor.jpg)

| I want to… | Start here | Take into my game |
|---|---|---|
| Build a textured prop or edit an existing mesh | [3D Editor](#3d-editor) | Textured GLB or OBJ geometry |
| Turn a distant building or tree into a billboard | [Octahedral impostors](#octahedral-impostors) | Two-triangle quad and view atlases |
| Pose and animate first-person hands | [Character](#character) | Rigged GLB and animation clips |
| Give a flat image depth and motion | [Spin Studio](#spin-studio) | Animated media or a 3D model |
| Make a short pixel effect | [VFX](#vfx) | Transparent PNG sheet and JSON frame data |
| Define editable models in a text file | [Model recipes](#model-recipes) | Reusable JSON and a separate texture atlas |

## Get started

Install Node.js 22.12+ or 24 with npm. Use a desktop browser with WebGL 2 and hardware acceleration for the 3D views.

```sh
git clone https://github.com/gustavoCobello/psx-asset-creator.git
cd psx-asset-creator
npm ci
npm run dev
```

Open [127.0.0.1:3010](http://127.0.0.1:3010/). The links below assume the development server is running on that port. The studio works locally without an account or API key.

### Your first textured model

1. Open [Travel Radio](http://127.0.0.1:3010/?mode=editor3d&preset=radio). Orbit with the left mouse button, pan with the right button and zoom with the wheel.
2. Select **Housing** in the parts list. Open **Crop** and choose **Front**. The rectangle on the atlas shows which pixels cover that surface.
3. Drag the crop into a different material. Try the brass in the upper-right corner. Rotate it in 90° steps or flip it horizontally.
4. Open **Lighting**. Move the key light across the housing and compare the highlights with normal mapping on and off.
5. Scroll to **Export from 3D Editor** and download the textured GLB. Reopen that GLB in a separate browser tab or in your game engine to check scale and materials.

> **Save before switching scenes.** The URL restores built-in selections. It does not serialize imported files, edited meshes, custom slides or an entire project. Keep source images and recipe files alongside exports.

## Model gallery

These are viewport captures of the eight included presets. Click a model name to open it locally or use the JSON link to inspect its parts. Triangle counts come from `npm run check:asset`.

| **[Harbor Kiosk](http://127.0.0.1:3010/?mode=editor3d&preset=kiosk)** · Buildings | **[Signal Point](http://127.0.0.1:3010/?mode=editor3d&preset=signal)** · Buildings |
|---|---|
| ![Fish sign, bait tins, fishing rods, barrels and an open service window](docs/screenshots/kiosk.jpg)<br>211 parts · 4,248 triangles · [JSON](src/catalog/kiosk.json) | ![Tapered lighthouse with a circular railing, lantern room and dock](docs/screenshots/signal.jpg)<br>77 parts · 1,620 triangles · [JSON](src/catalog/signal.json) |

| **[Travel Radio](http://127.0.0.1:3010/?mode=editor3d&preset=radio)** · Objects | **[Quay Light](http://127.0.0.1:3010/?mode=editor3d&preset=quay_light)** · Props |
|---|---|
| ![Perforated grille, tuning display, knobs and handle](docs/screenshots/radio.jpg)<br>19 parts · 300 triangles · [JSON](src/catalog/radio.json) | ![Painted metal post, protective cage and amber glass](docs/screenshots/quay_light.jpg)<br>8 parts · 312 triangles · [JSON](src/catalog/quay_light.json) |

| **[Map Desk](http://127.0.0.1:3010/?mode=editor3d&preset=desk)** · Furniture | **[Island Acacia](http://127.0.0.1:3010/?mode=editor3d&preset=acacia)** · Trees |
|---|---|
| ![Timber worktop, drawer, lower shelf and metal legs](docs/screenshots/desk.jpg)<br>11 parts · 132 triangles · [JSON](src/catalog/desk.json) | ![Branching trunk and overlapping leaf clusters](docs/screenshots/acacia.jpg)<br>16 parts · 600 triangles · [JSON](src/catalog/acacia.json) |

| **[Tide Wand](http://127.0.0.1:3010/?mode=editor3d&preset=wand)** · Fantasy | **[Tidal Ink](http://127.0.0.1:3010/?mode=editor3d&preset=ink)** · Items |
|---|---|
| ![Leather grip, brass rings and faceted blue crystal](docs/screenshots/wand.jpg)<br>15 parts · 324 triangles · [JSON](src/catalog/wand.json) | ![Cork stopper, paper label and glass bottle](docs/screenshots/ink.jpg)<br>7 parts · 264 triangles · [JSON](src/catalog/ink.json) |

## 3D Editor

### Build, import and arrange

- **Import 3D model** accepts GLB, GLTF, OBJ, STL, PLY and FBX. Drop files into the editor or use the upload button. A self-contained GLB is the easiest way to carry texture images between applications.
- **Parts** lists each piece with its type and triangle count. Pick from the list or click the mesh. Rename, duplicate or remove a piece. The list keeps small parts accessible behind larger meshes.
- **Primitives** include Block, House, Ramp, Spire, Column and Plane. Use a block for the main volume, a ramp for a sloped canopy and a plane for a cutout sign.
- **3D part** exposes position, scale, rotation and alpha cutout. Change the shape of a primitive or adjust the transform of an imported mesh. Use the triangle counter to check the effect of adding detail.
- **Viewport** offers wireframe inspection and camera reset. Drag the divider beside the left panel to resize it. With the divider focused, use the arrow keys to resize or Home to reset.

![Signal Point in the transform inspector with its parts list and lighthouse geometry](docs/screenshots/transform.jpg)

### Surface mapping

The included [Harbor Surfaces atlas](public/harbor.png) packs sixteen materials into one image. The editor also provides two fabric atlases. Upload a personal image under **Photos & Textures** to add it to the texture library.

<details>
<summary>Inspect the source atlas and tile layout</summary>

<img src="public/harbor.png" alt="Harbor Surfaces texture atlas with four rows of four square material samples" width="540">

| Row | Left | Center left | Center right | Right |
|---|---|---|---|---|
| 1 | Wood boards | Dark iron | Teal paint | Brass |
| 2 | Frosted glass | Ivory plaster | Red paint | Stone |
| 3 | Bark | Sunlit foliage | Dark foliage | Amber glass |
| 4 | Grille | Parchment | Leather | Blue crystal |

</details>

1. Choose a face in **Crop**. A box has six slots. A cylinder uses Front for its wrap, plus Top and Bottom. A plane uses Front.
2. Draw a new rectangle outside the existing crop, move the rectangle or resize it with the handles. Leave a few pixels around the tile boundary to keep neighboring materials out.
3. Use **Rotate 90°** and **Flip X** to align grain, labels and seams. Match the part width to the crop ratio when lettering appears stretched.
4. Copy Front to Back, apply the selection to four sides or apply a texture across all parts. Check the reverse side before copying a readable label.
5. Restore **Full image**, remove the image to use a solid color, or enable alpha cutout for transparent silhouettes.

### Shaders and lighting

| Session shaders | Light and surface relief |
|---|---|
| ![Travel Radio with texture processing presets and the shader stack](docs/screenshots/materials.jpg) | ![Lighthouse with key light, exposure and normal mapping controls](docs/screenshots/lighting.jpg) |

The session shader panel processes the texture library. Enable the stack, reorder passes and compare the result against the originals. Save the preset for the current browser session or reset it. Spin Studio has a separate per-slide stack.

| Pass | Controls to try | What to inspect |
|---|---|---|
| Pixelation | Resolution, solid blocks, beveled LED, Voronoi crystal, CRT subpixels, border and tonal variation | Edges of small labels and thin silhouettes |
| Metallic | Chrome, gold, copper, titanium, iridescence, roughness, reflection and Fresnel | Whether highlights obscure the original texture |
| Posterization | Color levels, edge softness, saturation, duotone and tricolor ramps | Separation between shadows, midtones and highlights |
| Dithering | Bayer 2×2, 4×4 or 8×8, halftone, scanline, bit depth and blend | Shimmer when viewed at gameplay size |

**Lighting** controls key intensity, azimuth, elevation, fill, ambient light, environment light and exposure. Use Reset lighting to return to the starting setup.

**Real-time normal map** estimates surface relief from texture brightness. Adjust default depth and override it for each applied texture. Faces sharing one atlas also share its depth control. Use separate images when two materials need independent relief. The preview runs in the shader. Normal images are generated during textured GLB export when enabled. The mesh silhouette stays the same.

### Octahedral impostors

A distant object can be drawn as a two-triangle quad. The atlas holds views from several directions. The preview chooses the appropriate view as the camera orbits.

![Impostor projection, capture grid and cell resolution settings for the radio](docs/screenshots/impostor.jpg)

1. Finish the mesh and textures. Open **Impostor** and select hemisphere for ground-level scenery or full sphere for views from below.
2. Choose a view grid of 4×4, 6×6, 8×8 or 12×12 and a cell size of 64, 128 or 256 pixels. An 8×8 grid at 128 pixels produces a 1024×1024 atlas with 64 views.
3. Adjust angle blending, normal atlas lighting and alpha cutoff. Generate the preview and orbit around it. Refresh after geometry or texture edits.
4. Open **Atlas** to inspect the cells. Save both PNGs if your runtime needs directional lighting.

| Albedo and transparency | Surface normals |
|---|---|
| ![Color captures of the Travel Radio in the atlas grid](docs/screenshots/atlas.jpg) | ![Normal directions encoded in RGB across the same views](docs/screenshots/normal.jpg) |

**Engine integration.** The GLB contains a quad with atlas data and `octahedralImpostor` metadata including `gridSize`, `tileSize`, `projection` and `radius`. A generic viewer may show the entire atlas. Implement view selection and camera-facing behavior in the target engine. Use [the preview shader and direction decoder](src/utils/octahedralImpostor.ts) as a reference.

### Model recipes

![JSON recipe import panel beside the Travel Radio preset](docs/screenshots/recipe.jpg)

Open **Import model recipe · JSON**. Paste JSON or load a local file, choose the atlas and apply. The included catalog examples use **Harbor Surfaces**. Use colors without an atlas to check proportions first.

```json
{
  "version": 1,
  "name": "Pier marker",
  "parts": [
    {
      "name": "Post",
      "shape": "cylinder",
      "position": [0, 0.5, 0],
      "scale": [0.14, 1, 0.14],
      "sides": 6,
      "color": "#724730"
    },
    {
      "name": "Cap",
      "shape": "box",
      "position": [0, 1.04, 0],
      "scale": [0.2, 0.08, 0.2],
      "color": "#cf9838",
      "uv": { "front": [0.76, 0.01, 0.23, 0.23] }
    }
  ]
}
```

Each static recipe accepts 1–256 uniquely named parts, one optional atlas and up to 512 KiB of UTF-8 input. Coordinates use XYZ order with +Y up and +Z forward. The optional face tuple is `[x, y, width, height, rotation, flipX]` measured from the upper-left corner in normalized image space. The cap above samples brass from row one.

[Full modeling guide](guide/README.md) · [Schema](guide/recipe.schema.json) · [Examples](guide/examples) · [Download guide and atlas](public/model-guide.zip)

## Character

Open [Free Hands](http://127.0.0.1:3010/?mode=editor3d&category=character&character=none) or [Tide Wand](http://127.0.0.1:3010/?mode=editor3d&category=character&character=wand&animation=Inspect) under **3D Editor → Character**.

![First-person wand preview with animation transport and framing controls](docs/screenshots/character.jpg)

### Pose and inspect a rig

1. Use **FPS view** to frame the silhouette at game-camera scale. Switch to **3D orbit** to inspect the shoulders, elbows, wrists and finger joints. Toggle **Skeleton** to reveal the bone hierarchy.
2. In **Pose & rig → Framing**, adjust horizontal position, height, Z distance, pitch, yaw, roll and field of view.
3. Adjust the right and left hands independently. Each side has position, rotation, finger curl and elbow controls. Check the wrist at the extremes of an animation.
4. With Tide Wand active, toggle **Show object** to see the hand underneath. Use **Object** to adjust the prop offset, rotation and scale without changing the arm pose.
5. Open **Debug values** and use **Copy debug data** to record the selected preset, visibility, pose and outfit. The values use millimeters, degrees and percentages. This is a pose report, separate from the static model recipe format.
6. Use **Reset preset pose** to restore the starting pose. Outfit settings have a separate reset control.

| Wizard in FPS view | Skeleton in orbit view |
|---|---|
| ![Purple wizard sleeves with gold stars and a crystal wand](docs/screenshots/wizard.jpg) | ![Wizard sleeves and articulated arms viewed from behind in orbit mode](docs/screenshots/rig.jpg) |
| **Fisherman** | **Custom** |
| ![Yellow fishing jacket with dark storm cuffs and reflective trim](docs/screenshots/fisher.jpg) | ![Custom orange quilted sleeves with the fabric and color selectors](docs/screenshots/custom.jpg) |

**Wardrobe** offers Wizard, Fisherman and Custom. Choose black leather, suede, wool or bare hands. Bare hands expose a skin tone picker. Custom includes puffer, shirt and parka cuts, nylon, plaid, canvas, camouflage and knit fabrics, three cuff finishes and independent sleeve, trim and glove colors.

### Animation and export

| Clip | Duration | Available on | Motion |
|---|---:|---|---|
| Breathing | 3.6 s | Both presets | Vertical movement with subtle pitch and roll |
| Inspect | 2.4 s | Tide Wand | Raises and turns the object, then returns to the saved pose |

Play, pause, scrub, loop or stop to return to the saved pose. Use 0.25×, 0.5×, 1×, 1.5× or 2× to inspect motion. Preview speed is independent of the clip duration. **Export GLB rig** includes the current outfit and all clips available for the preset. Check the clip names and playback in the destination engine.

## Spin Studio

[Open Spin Studio](http://127.0.0.1:3010/?mode=spin&slide=slide_1) to build a sequence from images. The starter project includes Compass Rose, Tide Seal and Harbor Pass.

![Spin Studio with a compass rose turntable, slide list, shader presets and timeline](docs/screenshots/spin.jpg)

### Assemble slides

- Drag in multiple files or use **Add photo / PNG / GIF**. Supported image choices include PNG, JPEG, WebP, GIF and SVG.
- Rename a slide, move it up or down, replace its source, duplicate it or delete it. Duplicate before trying an alternate treatment.
- Choose square 1:1, widescreen 16:9, portrait 9:16 or 4:5. Background choices include transparency, dark studio, infinite white, green, blue, magenta and custom color.
- Use the timeline to seek, jump between slides and loop a single slide or the complete project. Hide the side panels for a larger preview. Reset the camera after inspecting an angle.

### Give an image depth

![Depth inspector with geometry, thickness, bevel and pivot controls](docs/screenshots/depth.jpg)

| Geometry | A good first use | Key adjustments |
|---|---|---|
| 3D cutout | Badge or coin with a transparent silhouette | Thickness, bevel and alpha cutoff |
| Sculpted relief | Embossed medallion | Luminance relief and thickness |
| Card / slab | Poster, trading card or sign | Side finish, back face and scale |
| Alpha cards | Layered foliage or wisps | Card count, spacing, curvature and alpha cutoff |
| Crossed planes | Low-cost vegetation | Plane count, canopy plane, curvature and trunk alignment |

Place the pivot using the thumbnail, align the trunk or use visual center. Fine-tune X and Y if the subject wobbles during a turn. Choose a mirrored image, metal edge or solid side color. Check the aligned and flipped back-face options with an asymmetric image. Adjust brightness and contrast before reducing color depth.

### Animate and shade

![Motion controls for turn count, easing, tilt, duration and slide transitions](docs/screenshots/motion.jpg)

Start with Turntable, Floating coin, Tilted orbit, Three-axis tumble, Vertical flip, Soft pendulum or Elastic spin. Set duration, turns, direction, X and Z tilt, vertical float and easing. Transitions include hard cut, whip spin and scale pop.

Open **Shaders** to reorder passes, enable effects individually, adjust outlines and procedural animation or copy the stack to every slide. See the [shader controls](#shaders-and-lighting) for the four pass families.

**Example loop.** Choose a centered transparent badge, set one turn over four seconds, select linear easing and disable vertical float. Export the current slide at 24 FPS for a 96-frame cycle. Inspect the transition from the last frame back to the first.

## VFX

[Open the sprite workspace](http://127.0.0.1:3010/?mode=vfx&effect=ripple). Each preset starts at 6 FPS on a fresh page with 64-pixel square frames. Keep the default low frame rate for stepped motion or change it independently of the number of drawings.

![Mist preview with frame strip, playback controls, output size and PNG and JSON downloads](docs/screenshots/vfx.jpg)

| [Tide](http://127.0.0.1:3010/?mode=vfx&effect=ripple) · 8 frames | [Aurora](http://127.0.0.1:3010/?mode=vfx&effect=aurora) · 2 frames |
|---|---|
| ![A blue expanding ripple across eight cells](docs/screenshots/ripple.jpg) | ![Two frames of a bright blue burst](docs/screenshots/aurora.jpg) |
| **[Mist](http://127.0.0.1:3010/?mode=vfx&effect=mist) · 6 frames** | **[Pollen](http://127.0.0.1:3010/?mode=vfx&effect=pollen) · 4 frames** |
| ![Six frames of dissipating mist](docs/screenshots/mist.jpg) | ![Four frames of scattered glowing particles](docs/screenshots/pollen.jpg) |

1. Set **Frames per second** from 1 to 30 and **Frame count** from 2 to 16. Select 32, 64, 128 or 256 pixels per frame.
2. Play or loop the effect, select a thumbnail to inspect a frame and toggle the dark or checkerboard background. **New variation** changes the procedural seed.
3. Choose **View sheet** and set the column count. Cells run left to right, then top to bottom. The final row can contain unused cells.
4. Download **both** the transparent PNG and the JSON before changing settings. Keep the filenames together. The preview background is excluded from the PNG.

### Read the sheet in a game

For six 64-pixel frames in four columns at 6 FPS, the PNG is 256 × 128, two cells are unused and playback lasts one second. A preview-only pause between repeats is excluded from the timing data.

The JSON contains `image`, `fps`, `columns`, `rows`, `frameCount`, `width`, `height` and an ordered `frames` array. Each rectangle has `x`, `y`, `w` and `h` in pixels, measured from the top left. The following Canvas 2D example expects an already loaded PNG and its parsed JSON.

```js
function drawEffect(ctx, image, sheet, elapsedSeconds, x, y, scale = 2) {
  const index = Math.floor(elapsedSeconds * sheet.fps) % sheet.frameCount
  const frame = sheet.frames[index]
  ctx.imageSmoothingEnabled = false
  ctx.drawImage(image, frame.x, frame.y, frame.w, frame.h,
    x, y, frame.w * scale, frame.h * scale)
}
```

For a one-shot effect, stop drawing when `elapsedSeconds >= sheet.frameCount / sheet.fps`. In an engine, use point sampling, preserve alpha and advance only through the listed rectangles.

## Exports

| Spin Studio media | Spin Studio models |
|---|---|
| ![GIF and video export with resolution, frame rate and scope](docs/screenshots/export.jpg) | ![Model formats, scale, texture settings and animation controls](docs/screenshots/formats.jpg) |

| Workspace | Output | What to keep |
|---|---|---|
| Spin Studio | Animated GIF | Transparent or keyed loop, 15, 24 or 30 FPS |
| Spin Studio | MP4 | H.264 video up to 60 FPS. Use a chroma background for compositing. Some browsers fall back to WebM. |
| Spin Studio | GLB or GLTF | Textured model with optional spin keyframes |
| Spin Studio | OBJ | Save the OBJ, MTL and PNG together for material lookup |
| Spin Studio | STL | Binary or ASCII mesh. Check thickness and units before slicing. |
| Spin Studio | USDZ | Apple AR preview asset |
| Spin Studio | PLY | Geometry with vertex colors |
| 3D Editor | GLB or OBJ | Textured mesh in GLB, geometry in OBJ |
| 3D Editor → Impostor | GLB and PNGs | Quad, color atlas and normal atlas for a compatible shader |
| Character | GLB | Skinned arms, outfit and available animation clips |
| VFX | PNG and JSON | Transparent sheet, timing and frame rectangles |

Spin media export offers 480, 720 and 1080 pixel size presets for the current slide or the project. For 3D export, choose one slide or the entire scene. Inspect physical scale, shader baking and animation options before rendering. For solid prints, use cutout, relief or slab geometry. Alpha cards and crossed planes have no thickness.

## Navigation and saved settings

The browser address tracks built-in selections. Bookmark a view or use Back and Forward to revisit a preset. Keep the capitalization of clip names.

| Selection | Example query |
|---|---|
| Spin slide | `?mode=spin&slide=slide_2` |
| Catalog entry | `?mode=editor3d&category=buildings&preset=kiosk` |
| Character clip | `?mode=editor3d&category=character&character=wand&animation=Inspect` |
| Sprite effect | `?mode=vfx&effect=pollen` |

Pose and wardrobe preferences are stored locally per character preset. Session shaders use browser session storage. A link opened on another machine uses that browser's own settings. Export anything you need to keep before clearing site data.

## Development

| Command | Purpose |
|---|---|
| `npm run dev` | Serve the local editor on port 3010 |
| `npm run lint` | Type-check the TypeScript project |
| `npm test` | Validate example recipes, limits, face mapping and invalid inputs |
| `npm run check:asset` | Build catalog geometry and report parts, triangles, UV assignments and bounds |
| `npm run check:asset -- guide/examples/signal.json` | Inspect a single recipe |
| `npm run build` | Create the static production files in `dist/` |
| `npm run preview` | Serve a local preview of the production build |

Deploy the contents of `dist/` at the root of an HTTP server. The texture and model guide use root-relative URLs. For a subdirectory deployment, adjust the Vite base and resource paths first.

### Where to make changes

| Area | Source |
|---|---|
| Workspace shell and route state | [App](src/App.tsx) · [Navigation](src/utils/navigation.ts) |
| Presets and geometry | [Catalog](src/catalog) · [Recipe parser](src/utils/recipe.ts) · [Geometry](src/utils/editor3dGeometry.ts) |
| Mapping and lighting | [Editor](src/components/Editor3DMode.tsx) · [Normal relief](src/utils/normalRelief.ts) · [Texture processing](src/utils/texturePostProcessor.ts) |
| Character | [Rig](src/utils/fpsRig.ts) · [Wardrobe](src/utils/fpsOutfit.ts) · [Animation](src/utils/fpsAnimations.ts) |
| Slides and rendering | [Depth geometry](src/utils/depthGeometry.ts) · [Motion](src/utils/motionEngine.ts) · [Spin shader](src/utils/spinShaderMaterial.ts) |
| Sprite effects | [Effect renderer](src/utils/vfx.ts) · [VFX controls](src/components/VfxMode.tsx) |
| Output | [Media encoder](src/utils/exporter.ts) · [Model exporter](src/utils/export3d.ts) · [Impostors and rig export](src/utils/octahedralImpostor.ts) |

To add a built-in model, create `src/catalog/<id>.json`, register the ID in [the model types](src/types/editor3d.ts) and the corresponding preset list in the editor. Copy the recipe to `guide/examples/` and refresh `public/model-guide.zip` with the guide and atlas. Run the geometry check, then inspect the object from several angles and test a GLB round trip.

## Troubleshooting

| Symptom | First checks |
|---|---|
| Blank viewport or paused WebGL | Enable hardware acceleration, close other GPU-heavy tabs and reopen the view after saving work. |
| Model extends outside the viewport | Zoom out, pan to the center and narrow the left panel. Double-click the divider to restore its default width. |
| Recipe shows solid colors | Select **Harbor Surfaces** or upload the intended sheet and reapply the recipe. |
| Texture looks stretched or reversed | Check face orientation, compare crop and physical aspect ratios, then rotate or flip the crop. |
| Imported GLTF has missing materials | Check for external resources. Export a self-contained GLB from the source tool. |
| Surface looks excessively rough | Reduce relief depth, check whether several faces share the same atlas and compare under a moving key light. |
| MP4 has a solid background | Use a chroma key or choose transparent GIF. Use VFX PNG for full sprite alpha. |
| Sprite animation flashes empty frames | Use `frameCount` instead of multiplying the rows and columns. |
| Export consumes too much memory | Start with one slide, a lower output size or a smaller impostor grid. Increase one setting at a time. |

## Credits and license

**PSX ASSET CREATOR** was created by [Gustavo Cobello](https://github.com/gustavoCobello). The application, interface and built-in examples are credited to Gustavo Cobello.

[MIT License](LICENSE) © 2026 Gustavo Cobello. Keep the copyright and permission notice with copies or substantial portions of the software. Third-party packages and imported assets retain their respective licenses.
