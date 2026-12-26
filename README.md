# Body tracker

An anatomical 3D skeleton copies your movement live from the webcam, fingers included, and shows your joint angles.
A 3D face beside it copies your expressions and shows their numbers.

## Use

1. Double-click **Body Tracker.cmd** in this folder. It opens in your normal browser. Use Chrome or Edge: Claude's built-in browser blocks cameras.
2. Press **Start webcam** and choose **Allow**.
3. Stand 2 to 3 metres back, in good light, with only one person in view.

**If the skeleton lags, add light.** In a dim room a webcam sends about 12 pictures a second instead of 30, and each one is late.
The app asks a slow camera for a shorter exposure, which makes the picture darker. If that is not possible, it says "Slow camera".

Turn side-on for the truest knee, hip and elbow angles. Drag the skeleton to see it from another side.
**Open a video** does the same with a recorded video.

Close the black window to stop the app.

## Reading the angles

A straight joint is 0 and the number grows as it bends. For the ankle, plus is toes up and minus is toes down.

Some angles also have a direction. Left and right are always your own.

| Shown | 0 | Plus | Minus |
| --- | --- | --- | --- |
| Shoulder, direction | arm out to the side | 90 is forward, more is across the body | -90 is backward |
| Hip | standing straight | leg forward | leg backward |
| Hip, outwards | leg straight down | away from the other leg | towards the other leg |
| Lean forward | upright | forward | backward |
| Lean left | upright | to your left | to your right |

An arm that hangs down, or points straight up, has no direction, so it shows `--`.
`~` marks an estimate: side-on, the camera cannot see the far side of your body, so the model guesses it.
`--` means the joint is hidden. Faint bones are the model's guess at hidden parts.
Faint fingers mean the hand is not found, so they keep their last shape: turn the palm or the back of the hand to the camera, in good light.

The bones run exactly from one tracked joint to the next, so the skeleton always bends by the angles shown.

### Jumps and symmetry

| Shown | What it is |
| --- | --- |
| Take-off velocity | Upward speed when your feet leave the floor, worked out from the time in the air |
| RSI | Jump height divided by time. For a rebound jump that is the time on the floor before it. From standing it is the time from the start of the dip to take-off (often called modified RSI) |
| Jump list | Under take-off velocity and RSI: choose Jump 1, Jump 2 and so on to see that jump's values. A new jump is shown at once |
| Range of motion | The smallest and largest angle of each joint, left (L) and right (R). An angle counts once it lasted 5 pictures |
| Rehab symmetry | The furthest bend of the weaker side as a percentage of the stronger side, since tracking began. It needs at least 30 degrees on both sides |

Stand still for a second before a jump, with your feet in view. Hops under about 7 cm are ignored.
For symmetry, do the same movement with both sides, each from the same view: for example left side to the camera, then right side.
Estimates marked `~` do not count towards symmetry or range of motion. Stop and start the webcam to begin again.
The jump list and range of motion stay after you stop or step out of view. Starting the webcam, opening a video or reloading the page clears them.
If someone else steps in, start again, or their movements are added to yours.

## The face panel

The 3D face copies your blinks, gaze, eyebrows, lips, jaw, tongue and head. Drag it to see it from another side.

- Left and right are your own. Eyebrows, eyes and jaw are measured from your relaxed face, so look at the camera with a calm face first.
- Turned far away or from behind, the face cannot be seen. The head then follows the body model and its angles get a `~`.
- The skin and hair colours are fixed. Long hair beside the jaw gives the female face, otherwise it is the male one. Tied-back hair,
  or long hair tight against the face, counts as short.
- The tongue shows only when it points straight down. Millimetres are approximate.
- Checked only with drawn faces, not measured against a real person.

## How accurate it is

Checked on 2026-12-23 with a computer-drawn figure whose angles were known. It has not been checked against a real person yet.
The table shows the average error in degrees.

| Joint | Facing the camera | Side-on |
| --- | --- | --- |
| Shoulder | 13 | 8 |
| Elbow | 20 | 20 |
| Hip | 13 | 3 |
| Knee | 21 | 3 |
| Ankle | 7 | 11 |

- Facing the camera, a half squat of 55 degrees read about 21. The model barely sees bending towards the camera.
- A straight elbow read about 28.
- Directions were checked the same day with the drawn figure, in 14 arm poses and 12 others. Average error in degrees:

  | Angle | Facing the camera | Turned 45 degrees | Side-on |
  | --- | --- | --- | --- |
  | Shoulder, direction, both arms alike | 12 | 17 | 13 |
  | Shoulder, direction, arms doing different things | 16 | 55 | 23 |
  | Hip, forward or backward | 15 | 7 | 3 |
  | Hip, outwards | 2 | 6 | 5 |
  | Lean forward | 14 | 5 | 1 |
  | Lean left | 1 | 5 | 7 |

  Do not trust the arm direction when you stand at an angle with one arm forward and the other back: it can be completely wrong.
  Face the camera for sideways movement and turn side-on for forward movement. Facing the camera, the figure read about
  16 degrees of forward lean while standing straight. A leg 37 degrees out read 28 facing the camera and 21 when turned 45 degrees.
- Side-on, the far side was estimated about as well as the near side while standing still. In a squat its knee was 9 degrees off, the near one 4.
- Since 2026-12-24 the app also uses how short a leg looks in the picture, so squats and raised knees facing the camera or from behind
  bend the skeleton. This is checked only by `npm test`, so the squat figures for those two views here are older.
- From behind, a standing ankle now reads within about 15 degrees (it was 50 or more). Facing the camera or from behind, a squat still
  reads far too shallow: the hip was 33 degrees off from the front and 44 from behind. One camera cannot see that depth. Turn side-on for it.
- Jumps of a drawn figure from the front, side, back and 45 degrees: take-off velocity read 4 to 10% too high at 30 pictures a second and
  up to 18% at 15. RSI read 13 to 41% too high. Compare your own jumps with each other, not with values from a force plate.
- Fingers move but have no numbers. With a computer-drawn hand each finger joint was off by about 16 degrees on average.
  The hand model bends the knuckles of a fist only half-way, so the app closes them when a finger is clearly clenched.
  A claw, with straight knuckles and bent fingers, therefore looks like a fist.
- The skeleton is drawn where the body should be by now: 10 to 35 milliseconds behind a drawn figure at 30 pictures a second.
  The camera's own delay comes on top. After a very sudden stop it can overshoot by a few centimetres for a moment.
  With a slow camera the app does not guess ahead, because that made it worse.
- Trunk lean assumes the camera is level. A tilted laptop lid shifts it by the tilt.
- Not a medical device.

## Privacy

Video never leaves the laptop. The local server also blocks the usage metrics that MediaPipe tries to send to Google.

## Set up again

Needs Python 3 and Node.js. In this folder:

```
npm install --ignore-scripts
curl -L --create-dirs -o models/pose_landmarker_full.task https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task
curl -L -o models/hand_landmarker.task https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task
curl -L -o models/face_landmarker.task https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task
curl -L -o models/skeleton.glb https://raw.githubusercontent.com/organui/skeleton-3d/120fc17278559057b37aff516eee89d263b604c6/public/models/skeleton.glb
curl -L -o models/manifest.json https://raw.githubusercontent.com/organui/skeleton-3d/120fc17278559057b37aff516eee89d263b604c6/public/models/manifest.json
```

`npm test` checks the angle, jump, symmetry and face maths and that the bones follow it. The design is in `docs/design.md`.

## Skeleton model: credit and licence

> BodyParts3D, © The Database Center for Life Science licensed under CC Attribution-Share Alike 2.1 Japan.

- **Licence:** `models/skeleton.glb` is under [CC BY-SA 2.1 Japan](https://creativecommons.org/licenses/by-sa/2.1/jp/deed.en). It covers the model and pictures of it, not this app's own code.
- **Source:** [BodyParts3D](https://dbarchive.biosciencedbc.jp/en/bodyparts3d/download.html) release 3.0, by way of the [Kevin-Mattheus-Moerman/BodyParts3D](https://github.com/Kevin-Mattheus-Moerman/BodyParts3D) copy and [organui/skeleton-3d](https://github.com/organui/skeleton-3d), which made the file. `models/manifest.json` lists every source bone.
- **Changes by OrganUI:** selected 242 bones, cartilages and discs, welded and simplified the meshes, recentred and scaled them, changed the axes, recomputed normals, added colours and converted them to GLB.
- **Changes in this app:** both files are kept exactly as downloaded. While it runs, the app groups the bones, moves, turns and scales them to fit the tracked joints, and shows the cartilage in a paler colour.
- **Paper:** Mitsuhashi et al., "BodyParts3D: 3D structure database for anatomical concepts", Nucleic Acids Research 37 (2009), D782–D785, [doi:10.1093/nar/gkn613](https://doi.org/10.1093/nar/gkn613).

If you share the model, a changed version of it, or pictures of it, keep this credit and the list of changes, and use the same licence.
The Database Center for Life Science does not endorse this app.
