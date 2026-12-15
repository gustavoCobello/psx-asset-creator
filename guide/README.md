# PSX ASSET CREATOR — Model guide

Created by [Gustavo Cobello](https://github.com/gustavoCobello).

## Harbor Surfaces

The eight catalog models use harbor.png. Choose Harbor Surfaces in the recipe panel to restore their textures. The atlas contains 16 photographic materials with inset UV borders. The standalone beacon example uses solid colors.

## Open a model

1. In 3D Editor, expand **Import model recipe · JSON** and open **examples/beacon.json**. You can also paste a recipe directly into the text field.
2. Choose **Use colors without an atlas** for a first look. To texture the model, upload a sheet under **Photos & Textures** and select it in the recipe panel.
3. Save the current model before clicking **Apply recipe**. A valid recipe replaces the scene. Select individual parts to refine transforms and crops.
4. Check the model from the front, back, top and underneath. Export GLB for a textured mesh or OBJ for geometry.

## Recipe format

Each file describes one static model. Use UTF-8 and keep the file at or below 512 KiB. See recipe.schema.json for the field definitions. Start with this example.

```json
{
  "version": 1,
  "name": "Harbor marker",
  "parts": [
    {
      "name": "Post",
      "shape": "cylinder",
      "position": [0, 0.5, 0],
      "scale": [0.14, 1, 0.14],
      "sides": 6,
      "color": "#48362c"
    },
    {
      "name": "Sign",
      "shape": "box",
      "position": [0, 0.83, 0.09],
      "scale": [0.56, 0.24, 0.04],
      "color": "#ffffff",
      "uv": { "front": [0, 0, 0.5, 0.5] }
    }
  ]
}
```

Use 1–256 parts. Give each part a unique, nonempty name of up to 80 characters. Use six-digit hex colors. Set position and scale in XYZ order. Positive Y is up and the unrotated front faces positive Z. Use positions between −100 and 100 and dimensions above zero up to 100. Optional rotation uses degrees from −360 to 360 per axis. For a box resting on level ground, place its center at half its height.

Supported shapes are box, gable, wedge, spire, cylinder and plane. Cylinders accept 6 or 12 sides and an optional topRatio from 0 to 1. For a tapered tower, match the bottom diameter of each segment to the top diameter of the one below. Give thin trim enough depth to avoid overlapping surfaces that flicker at a distance.

## Texture placement

Use one atlas per recipe. Each UV entry is an array of x, y, width and height with optional rotation and horizontal flip. The crop origin is the top left. Divide horizontal pixel values by image width and vertical values by image height. Keep the entire crop inside the image. Rotation accepts 0, 90, 180 or 270 degrees. Flip is a boolean applied before rotation.

For a 512 × 256 sheet with a 256 × 128 tile at the upper left, inset each edge by 2 pixels. The crop becomes [0.00390625, 0.0078125, 0.4921875, 0.484375]. Use a white tint for unmodified color. Keep lettering away from edges. Match the crop aspect ratio to the physical face, reversing width and height after a quarter turn.

Use front, back, left, right, top and bottom on boxes. A cylinder wraps front around the side and uses top and bottom for its caps. A plane uses front. Check sloping and triangular surfaces with an asymmetric test mark before placing type. Set alpha to true for foliage with transparent cutouts. Inspect edges against light and dark backgrounds.

## Study the examples

- **kiosk.json** and **ink.json** demonstrate face crops. Check the result with and without an atlas.
- **acacia.json**, **desk.json** and **radio.json** illustrate branching, repeated supports and layered silhouettes.
- **quay_light.json**, **wand.json** and **beacon.json** use contrasting bands and a limited palette. Character animation is configured separately in the editor.
- **signal.json** builds a lighthouse from 77 parts and 1,620 triangles. Its circular railing uses 12 posts on a radius of 0.665. For post i, use a = 2πi/12, x = R sin(a) and z = R cos(a). Each rail spans a chord of length 2R sin(π/12). Place its midpoint at angle a + π/12 and radius R cos(π/12). Convert the midpoint angle to degrees for Y rotation. A small overlap hides gaps at the joints.

Review the silhouette at gameplay size, check pivots and contact points, and compare texture density across adjacent parts. Preview relief under moving light. Normal map images are generated during GLB export.
