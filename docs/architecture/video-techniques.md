# Video techniques: what this app can do, and what it cannot

This page answers one question for every technique on the request list: does the renderer do it,
and if not, what is missing?

The renderer writes a vertical 1080x1920 clip from a written script: drawn motion backdrops, an
optional still photo, kinetic captions, and an address end card. It records no sound. That sentence
sets the honest limits below.

## 1. In the app now

Each clip uses these without any setting. The Social tab lists them under the player.

| Technique | How the renderer does it |
| --- | --- |
| Hard cut | A scene seam is one frame wide; the bridges below are 1 to 4 frames. |
| Smash cut | `fadeblack` bridge, 2 frames, then the new scene. |
| Flash cut | `fadewhite` bridge, 4 frames. |
| Soft cut | `fade` bridge, 2 to 3 frames. |
| Cross dissolve | `fade` bridge, 7 frames, on longer clips. |
| Wipe | `smoothup` bridge. |
| Whip cut | Slide left plus a horizontal gaussian blur, so the slide reads as a whip pan. |
| Zoom punch | `zoomin` bridge: push into the frame that leaves. |
| Pixel slice | `pixelize` bridge plus a red and blue channel split. Closest cut to a pixel sort. |
| Glitch transition | The channel split above, held for the length of the bridge. |
| Frame injection | One accent-colour frame at each flash cut. |
| Pattern interrupt | A new scene every 2.2 to 2.7 seconds, with a different cut each time. |
| Slow push-in | Crop window closes 18% over the scene. |
| Punch-in | The crop jumps 14% tighter at 0.55 s and stays there. |
| False pan | The crop window travels across the frame. |
| Digital tilt | The crop window travels up the frame. |
| Camera shake | The crop window wanders on two sine waves, ±18 px. |
| Dolly zoom emulation | A push-in on a scene that also carries the tilt, so scale and position move together. |
| Pan and scan | The false pan crops a wide drawn backdrop into 9:16. |
| Reframing for safe zones | Caption and kicker boxes keep clear of the top and bottom app bars. |
| Duotone overlay | Colour is dropped, then the brand hue is pushed into shadows and highlights. |
| Vignetting | `vignette` filter on photo scenes. |
| Film grain | Light `noise` over the whole clip. |
| Strobe effect | Two 4-frame brightness pops inside the hook. |
| Kinetic micro-captions | One to three words at a time, word by word, with the key word in accent. |
| Motion blur emulation | Horizontal blur on each whip cut. |
| Loop stitching | Not used: the clip ends on an address card, so it is not meant to loop. |
| Safe title and scene counter | `n/total` in the corner, progress bar at the foot. |

## 2. Possible only with a photo

Upload a still (product, team, office) and these become real. Today a photo is opt-in through
`SOCIAL_BROLL=on`, and the research feed rarely returns a usable one.

- Picture-in-picture: nest the photo in a corner over the drawn backdrop.
- Object rotoscoping and text behind the subject: needs a clean cut-out of the subject.
- Chroma keying: needs a green-screen still.
- AI background removal: needs a photo with a person.
- Cinemagraph isolation: needs a photo whose subject can be masked.

## 3. Needs filmed footage

No source video means these have nothing to act on. They are listed so the gap is on record:

Axial cut, cutaway, cutting on action, cross-cutting, invisible cut, jump cut, match cut, morph cut,
page turn, J-cut, L-cut, reverse playback, speed ramping, freeze frame, time-lapse, fast forward,
split screen, multi-cam cut, motion tracking of a real object, pixelation of a real face, and
smooth slow motion.

If a filmed clip is ever added to the pipeline, the renderer can carry the audio with it. Until then
these stay out of the product rather than faked.

## 4. Needs a sound track

The app exports a silent MP4 on purpose: TikTok, Reels and Shorts add licensed music inside the app,
and a baked track gets the post muted or blocked. These need audio, so none are in the clip:

Audio ducking, audio crossfading, reverb tail, vocal levelling, curiosity-gap audio hook, dialogue
interlocking, low-pass environment modelling, muffling, sound-effect accentuation, voice modulation,
AI de-noising.

The hook still exists, but as a written line and a picture change, not as a sound.

## 5. Where each technique is decided

- `src/lib/server/video.ts`: the cut list (`CUTS`, `CUT_SPEC`), camera moves, grades and the final
  filter chain. `VIDEO_TECHNIQUES` exports the same list the panel shows.
- `src/lib/server/social.ts`: which angle and hook a clip opens with.
- `src/components/hub/Social.tsx`: the panel, the player and the technique chips.

## 6. Fixed after the first audit

- **Frame injection** was four frames of flat accent colour, because it ran for the whole flash
  window. It is now one frame (`-0.086` s off the bridge), so the incoming scene is not hidden.
- **Freeze frame** was claimed but never happened: the source and the output were both trimmed to
  the scene length, so the cloned frame was cut off. The motion now runs for `duration - hold`, the
  clone fills the hold, and the output keeps the full length. Checked on frames at 8.62 s and
  8.90 s: the picture stops, the words finish.
- **Wipe** could not appear, because eight cuts need eight seams and `MAX_SCENES` was 8. It is 9 now.
- **Caption hole** at each cut: captions now start 0.02 s after the bridge and end on it, instead of
  a 0.1 s gap.
- **Panel label** says "Techniques this renderer can use", not "in this clip": a clip uses seven of
  the eight cut types, and the panel should not claim more than it did.

## 7. Real footage and audio

Both come from Wikimedia Commons: no key, no account, no cost. The files carry their licence and
author, and the renderer keeps that line.

- `src/lib/server/footage.ts` finds clips for the story words. A result is used only when its title
  shares a word with the story; otherwise the app falls back to a neutral pool (sunlight, city,
  water, flowers) so a laptop teardown never lands under a grant story.
- Commons originals are often 400 MB and 8K. The app asks for the 480p playback copy instead, cuts
  four seconds, crops it to 1080x1920 and caches it by URL. The original is deleted after the cut.
- Middle scenes use a clip; the hook and the address card stay on the drawn backdrop, because words
  must be readable there. Footage gets a light wash, a still photo gets the heavy one.
- A music bed is mixed at 0.32 level with a fade in, a fade out and loudness normalisation. On the
  test story the finished file measured -27 dB mean and -12 dB peak, an audible bed under the words.
- The credit line is appended to the post copy, because CC BY and CC BY-SA require it, and the
  action message says how many clips and whether a bed was used.
- Turn either off with `SOCIAL_FOOTAGE=off` or `SOCIAL_MUSIC=off`.

Still out of reach, and why: a clip of *your* product or face needs footage of it. Clip cutting,
mixing, collage, chroma key, tracking and morph cuts all need that source. The app can cut and mix
any file it is given; it cannot invent one.

## 8. Picking a clip that looks right

Commons is a public archive, not a stock library. The first version took whatever came back, and a
backlit tree shot looked like mud under the captions. The picker now does four things.

1. **Rejects a bad exposure.** It reads YLOW (10th brightness percentile), YAVG (mean) and YHIGH.
   A backlit silhouette has a bright sky and near-black leaves: YLOW 19 with a spread of 162. That
   clip is deleted. A clean clip measured YLOW 43, YAVG 128.
2. **Prefers short files.** Only clips of four minutes or less are used, so the download stays small
   and the picture is easy to cut.
3. **Ranks what is left.** A title that shares a word with the story scores highest, then a normal
   exposure, then no crushed shadows.
4. **Looks for the right subject.** Story words map to a visual subject: biotech, pharma and research
   point at a laboratory; grant and funding at a signing desk; medical at a hospital corridor. That
   query runs before the story's own words, which almost never name a Commons file.

Two more facts, measured, not guessed:
- The static ffmpeg build segfaults on an HTTPS input, so every clip is fetched to disk first.
- A truncated webm has no seek index and the cut fails, so only whole files are kept.

**Pixabay.** When `PIXABAY_API_KEY` is set, the app asks Pixabay first: real b-roll of offices,
laboratories and cities, under the Pixabay licence, which allows business use. The key is free after
login and needs no card. Commons stays as the fallback, and a drawn backdrop is the last resort.
Without the key, quality stays at the Commons level: correct and readable, but generic.

Pexels is not used: it paused new API keys, so the code would be dead weight. The call shape is one
function (\`stockClips\`), so a working key from another stock library is a small change.

Measured on 13 Dec 2026 with a real key: `q=laboratory` gave 170 hits; the render for the grant story
used three clips of hands over documents, two of them at 148 and 163 mean brightness, and gave a 20 s
vertical video of 2797 KB. Pixabay rejects `per_page` below 3, so the app asks for 6. The credit line
in the post is replaced on each render (`Footage and music:`), because a second render can draw from
another library.
