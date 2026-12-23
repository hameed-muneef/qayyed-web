# The launcher icon

This folder holds the Qayyed launcher icon, taken from the original Kotlin app. It is the icon the app
ships: `scripts/build-icons.mjs` copies it into `android/app/src/main/res/` and `public/`, and
`node scripts/build-icons.mjs --check` fails if either side has drifted from what is here.

The user rejected the earlier mark (the letter «ق» on a flat teal field) and asked for "the one that use
in kotlin", so nothing here is redrawn. The artwork, the background, the safe-zone framing and the
monochrome layer are the Kotlin app's own resources.

## Where it came from

- Repository: `hameed-muneef/Qayyed` (Kotlin, Jetpack Compose)
- Commit: `ed70a27b308a3858566f34f28f49ee0351725d42`
- `res/` is `app/src/main/res` from that commit, for the launcher resources only:

| File                                                             | In the Kotlin app                                                                                 |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `res/drawable/ic_launcher_background.xml`                        | the navy gradient behind the mark (`#0F172A` → `#0D1527` → `#09101F`, 315°)                       |
| `res/drawable/ic_launcher_monochrome.xml`                        | the Android 13 themed-icon layer, traced from the flat glyph                                      |
| `res/mipmap-anydpi-v26/ic_launcher.xml`, `ic_launcher_round.xml` | the adaptive icon: background, raster foreground, monochrome                                      |
| `res/mipmap-{mdpi,hdpi,xhdpi,xxhdpi,xxxhdpi}/ic_launcher.png`    | legacy square, 48/72/96/144/192                                                                   |
| `res/mipmap-…/ic_launcher_round.png`                             | legacy round                                                                                      |
| `res/mipmap-…/ic_launcher_foreground.png`                        | the adaptive foreground, 432×432 at xxxhdpi, transparent, already framed for the 66dp safe circle |

## The web icons

`web/` is the same artwork for the browser tab and the installed PWA. `web/icons/icon-512.png` is the
Kotlin app's 512 master (`app/src/main/res/drawable-nodpi/logo_icon.png` at the same commit,
md5 `af802a65eb05d145f91c0744ac9de186`), which is the highest-resolution copy of the mark. The rest are
derived from it, with ImageMagick, and then checked in:

```
magick logo_icon.png -resize 192x192 -strip web/icons/icon-192.png
magick logo_icon.png -resize 32x32 -strip web/favicon-32.png
magick logo_icon.png -resize 180x180 -alpha off -strip web/apple-touch-icon.png
magick -size 512x512 -define gradient:angle=135 gradient:'#0F172A-#09101F' bg.png
magick bg.png \( ic_launcher_foreground.png -resize 512x512 \) -composite -alpha off -depth 8 web/icons/icon-maskable-512.png
```

The maskable icon is the adaptive pair, not the square master: the gradient the Kotlin app draws plus the
Kotlin foreground, so the mark sits inside the maskable safe circle (61% of the canvas) instead of being
clipped by a round mask. `web/favicon.svg` embeds a 96px copy of the master, because the artwork is
raster in the Kotlin app and there is no outline to trace it to.
