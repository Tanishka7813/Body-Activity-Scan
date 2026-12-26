# Body tracker: live 3D skeleton with joint angles

Status: approved in chat on 2026-12-23. Code: this folder.

## Goal

Stand in front of the laptop webcam. An anatomical 3D skeleton copies the movement live and shows the joint angles.
A video file can be used instead of the webcam, mainly for repeatable tests.

What the angles will be used for is not decided yet. That decides how accurate they must be.

## Not in this version

Several people, finger angles, forearm twist, spine bending, saving data, skin and muscles, the EMG band.

## Approaches considered

| Approach | Trade-off | Result |
| --- | --- | --- |
| Browser app: MediaPipe Pose + Three.js | Live and easy to run. Less accurate at some joints. | Picked |
| Python app: RTMW3D on the RTX 4050 | Better hip and knee bending in one study. Harder to set up, laptop only. | Later, if accuracy needs it |
| Research models: WHAM, GVHMR | Most realistic. For recorded video, and the body models need licence checks. | Not now |

## How it works

1. The newest webcam frame goes to the pose model. Frames that arrive while it is busy are skipped, so the skeleton does not fall behind.
2. The model returns 33 points in 3D, measured from the hips.
3. The body is placed in the room by matching the 3D points to their place in the picture. The picture then decides
   sideways and up-down position, and the model only depth.
4. A 1 euro filter smooths the points: strong when still, light when moving. It also keeps the speed of each point.
5. Joint angles are computed from the smoothed points.
6. For drawing, each bone keeps one length, the median of its first 60 clear frames. Only its direction follows the model.
7. MediaPipe's hand model finds 21 points in a close-up of each hand, cut out around the wrist from step 2.
8. The bones of `models/skeleton.glb` are hung on those points (`skeleton.js`).

Step 3 was measured with a drawn figure of known angles: it lowered the average error for every joint and direction.
Using fixed bone lengths to work out depth was also tried and rejected. It helped a little from the front but raised
side-on knee error from 3 to 11 degrees or more.

## Keeping up with the body

Added on 2026-12-23, because the skeleton visibly lagged. Most of the delay came from the smoothing, then from the 22 ms of
work per picture and the wait for the next screen refresh.

- The skeleton is placed again at every screen refresh, not only when a picture arrives.
- Each point is moved on by its speed, to make up for the smoothing and for the age of the picture, by 0.1 seconds at most.
- Slow movement is mostly noise, so it is hardly moved on. Depth is not moved on at all, because it is too noisy.

Measured in the app with a drawn figure, at the moment of drawing:

| Movement | Before | After |
| --- | --- | --- |
| Raising the arms | 70 ms late, 48 mm off | 10 ms late, 12 mm off |
| Raising them twice as fast | 65 ms late, 90 mm off | 20 ms late, 32 mm off |
| Stepping sideways | 90 ms late, 49 mm off | 15 ms late, 10 mm off |
| Squatting | 120 ms late, 23 mm off | 35 ms late, 9 mm off |

The delay inside the camera is not included.

First test with the user's own webcam, the same evening, one minute of tracking numbers and no pictures:

- The camera sent 10 to 16 pictures a second, not 30. The gaps were mostly 80 to 100 ms, as when a webcam lengthens its exposure in
  a dim room. The models needed only about 25 ms per picture, so the camera was the limit.
- At that rate guessing ahead made the wrist worse: 47 mm off after 90 ms, against 38 mm without it. Only undoing the smoothing gave
  37 mm. So the app guesses ahead fully from 25 pictures a second and not at all below 15.
- A camera slower than 20 pictures a second is asked once for an exposure of 1/32 second. If nobody can be seen after that, or the
  webcam is stopped, the camera gets its own exposure back.
- The hands were found in 97% of the looks. The tightest fists were drawn 91 to 97% closed.

## Every view, and hidden points

Added on 2026-12-24, because the skeleton failed from the side and back and hidden parts shook. Measured with a drawn figure in 7 poses,
each from 8 directions.

- Side-on, the model's guesses for the far side were as good as its readings of the near side, so they are drawn and shown with a `~`.
  From behind, its guesses for covered arms were 35 to 68 degrees off, so those stay faint and `--`.
- A point is smoothed harder the less the camera sees it. Covered arms seen from behind shook 53 mm a picture before and 4 mm after;
  legs below the picture 22 mm before and 2.5 mm after.
- From behind, the model makes the foot far too short. The toe is moved along its line of sight until the foot is 15 cm long.
- Doing the same for arms and legs was tried and rejected: it gained 2 to 5 degrees at some joints and lost as much at others.

## Jumps and symmetry

Added on 2026-12-24 (`moves.js`). Take-off velocity comes from the time in the air, because timing is better than height with one camera.
Both feet must rise 4 cm and the hips must rise too. The moments are worked out between pictures, and the time below 4 cm is added back.

## The hands

Added on 2026-12-23, because the body model gives only three rough points per hand.

- From 2 to 3 metres away a hand is too small for the hand model, so it gets a close-up 40 cm wide.
- One picture with both hands side by side found 21 to 23 of 30 test hands. A picture per hand found 28 or 29.
- Two visible hands take turns, one per frame. Doing both in every frame cut 27 frames per second to 15.
- A found hand also sets how the palm and the forearm turn. When it is lost for 0.3 seconds, the fingers turn faint and keep
  their last shape. They used to spring open, so a fist that was lost looked like an open hand.
- The hand model accepts a hand at 0.3 confidence instead of 0.5. That found 273 of 300 drawn hands instead of 254.
- In a drawn fist the model bent the middle joints about right (86 of 95 degrees) but the knuckles too little (55 of 80).
  So a finger with a fully bent middle joint gets a knuckle to match. That brought the knuckles to 78.
- Each finger bone keeps the length it has in the skeleton file. Only its direction follows the hand model.

## The face

Added on 2026-12-25 (`face.js`, `face-head.js`, `face-metrics.js`, `face-worker.js`).

- MediaPipe's face model gives 468 points and expression scores from a close-up of the face. The 3D face is built from those points.
- It runs on the processor, in two workers that take turns. On the graphics card it cut the skeleton from 27 to 17 pictures a second.
- `face.js` reads the skeleton's results by wrapping `PoseLandmarker.detectForVideo`, so `app.js` does not depend on the face panel.
  When the face model loses the face, the head follows the ears and nose of the body model.
- The skin colour is fixed. Taking it from the camera, and showing the camera picture on the face, were both tried and turned down by the user.
- Female or male is only a guess from hair length. The buttons to choose it were removed at the user's request.

## The skeleton

The first version drew a stick figure. The user asked for a real skeleton instead. The matching lines over the camera picture went too.

- The joint centres of the model were measured from its bones, the hip and shoulder by fitting a sphere to the ball.
- Each limb bone runs exactly from one tracked joint to the next, so the bones and the numbers always agree. A test checks this in 300 random poses.
- A bent knee or elbow shows which way the bone faces. A straight one does not, so there the bone turns the shortest way from standing.
- The ribcage, pelvis and skull each move as one piece. The neck and lower back bend smoothly between them.
- The forearm bones cross as the palm turns. The shoulder blade turns a third as far as the arm. These are for looks and are not measured.
- Toes do not move, because they are not tracked.

## Angle definitions

A straight joint is 0 degrees and the number grows as it bends.

| Angle | Between | 0 means |
| --- | --- | --- |
| Shoulder | trunk and upper arm | arm hanging down |
| Elbow | upper arm and forearm | straight |
| Shoulder, direction | side of the body and upper arm, seen along the trunk | out to the side; 90 is forward, -90 backward |
| Hip | trunk and thigh, seen from the side of the body | standing straight; plus is forward, minus backward |
| Hip, outwards | thigh and the plane that splits left from right | straight down; plus is away from the other leg |
| Knee | thigh and shin | straight |
| Ankle | shin and foot, minus 90 | foot at a right angle; plus is toes up, minus is toes down |
| Lean forward | trunk and vertical, seen from the side of the body | upright; minus is backward |
| Lean left | trunk and the plane that splits left from right | upright; minus is to the right |

Hip and lean are split in the order of the ISB standard: bending forward first, then sideways. They are not ISB angles in full,
because a camera cannot see the bony landmarks that the standard uses, and the hip is measured from the trunk, not the pelvis.
Turning of the upper arm and thigh about their own length is not measured.

The arm direction is measured from the shoulder line. The hip line was tried too and gave the same errors, so the pose model's depth
is the limit, not the reference line.

Within 20 degrees of straight down or up an arm has no direction, because there it is mostly noise.
`jointAngles` can take a measured "up", but the app does not measure one yet.

An angle shows `--` when any point it needs is hidden or outside the picture.

## Known limits

- One camera guesses depth, so movement towards the camera is the least reliable.
- Room movement assumes a typical camera lens and an average-size person. It is approximate.
- Trunk lean assumes the camera is level. A tilted laptop lid shifts it by the tilt.

## Privacy

Everything runs on the laptop. MediaPipe normally sends usage metrics to Google, so the local server blocks every outside connection.

## Done when

- The points stay on the joints at 20 or more frames per second on this laptop.
- Known test poses give the right angles, and hidden joints show `--`.
- The skeleton copies a squat, an arm raise and a walk without shaking, and the hips rise, drop and travel.
- With a goniometer, elbow and knee are within about 10 degrees, side-on. This check needs the user.
